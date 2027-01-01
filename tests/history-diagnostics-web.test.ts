/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { boot } from "../core/index.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const search = "/api/memory/messages/search";
const context = "/api/memory/messages/context";
const failures = "/api/session/tool-failures";

async function fixture(t: TestContext) {
  const root = await temporaryDirectory("whale-history-diagnostics-web-");
  await mkdir(join(root, "config"));
  await writeFile(join(root, "config/config.json"), JSON.stringify({
    log: { level: "error" },
    web: { host: "127.0.0.1", port: 0, password: "test", open_browser_on_start: false },
    providers: [{ id: "mock", base_url: "https://unused.invalid/v1" }],
    models: [{ id: "chat", provider: "mock", model: "mock", type: "chat", enabled: true, context_window: 32000 }],
    model_bindings: { chat: "chat" },
    personas: { p: { name: "甲", file: "memory/personas/p.md", permission: "full" } },
    channels: { web: { persona: "p", permission: "full" } },
    memory: { root: "memory", budget_tokens: 6000 },
  }));
  const app = await boot(root);
  t.after(() => app.close());
  const address = app.web.server.address();
  assert.ok(address && typeof address === "object");
  assert.notEqual(address.port, 9270);
  const url = "http://127.0.0.1:" + address.port;
  const login = await fetch(url + "/api/login", { method: "POST", body: JSON.stringify({ password: "test" }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const post = (path: string, body: unknown, token = cookie) => fetch(url + path, {
    method: "POST", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json", Cookie: token, Origin: url, Referer: url + "/" },
    body: JSON.stringify(body),
  });
  async function read(path: string, body: unknown) {
    const result = await post(path, body);
    const data = await result.json();
    assert.equal(result.status, 200, JSON.stringify(data));
    return data;
  }
  const message = (session: string, text: string, fields: Record<string, unknown> = {}) =>
    app.memory.appendEvent({ session, text, type: "message", role: "user", channel: "web",
      persona_id: "p", persona_name: "甲", ts: "2026-04-30T18:00:00.000Z", timezone: "Asia/Shanghai", ...fields });
  return { app, message, post, read };
}

test("history and diagnostic reads require login and reject malformed filters", async t => {
  const { message, post } = await fixture(t);
  await message("room", "春雨");
  for (const [route, body] of [
    [search, { query: "春雨" }], [context, { id: "room", anchor: "example" }], [failures, { id: "room" }],
  ] as const) assert.equal((await post(route, body, "")).status, 401);
  for (const [route, body] of [
    [search, { query: "", from: "2026-02-30" }], [search, { query: "春雨", offset: -1 }],
    [failures, { id: "room", limit: -1 }], [failures, {}],
  ] as const) assert.equal((await post(route, body)).status, 400, route);
  assert.equal((await post(context, { id: "room" })).status, 409);
});

test("a memory restore starting while diagnostics are pending withholds the old result", async t => {
  const { app, message, post } = await fixture(t);
  await message("room", "旧档案");
  t.mock.method(app.executionArchive, "toolFailures", async () => {
    app.sessions.memoryMaintenance = true;
    return { items: [{ tool: "stale_entry" }], scanned: 1, next_before: null };
  });
  try {
    const result = await post(failures, { id: "room" });
    assert.equal(result.status, 409);
    assert.doesNotMatch(await result.text(), /stale_entry/);
    assert.equal((await post(search, { id: "room", query: "旧档案" })).status, 409);
  } finally {
    app.sessions.memoryMaintenance = false;
  }
});

test("history paging, local dates and exact context stay in the requested conversation", async t => {
  const { app, message, post, read } = await fixture(t);
  await message("room", "春雨", { ts: "2026-04-30T15:00:00.000Z" });
  await message("room", "春雨", { ts: "2026-04-30T17:00:00.000Z" });
  await message("room", "春雨 PRIVATE_TEMP", { transient: true });
  await message("room", "前一句", { role: "assistant", reasoning_content: "PRIVATE_REASONING" });
  await message("room", "春雨 PRIVATE_TOOL", { type: "tool", name: "echo" });
  await message("room", "春雨", { tool_protocol_original: "PRIVATE_PROTOCOL" });
  await message("room", "后一句", { role: "assistant", ts: "2026-04-30T18:01:00.000Z" });
  await message("other", "春雨 PRIVATE_OTHER");
  const filter = { id: "room", query: "春雨", from: "2026-05-01", to: "2026-05-01", limit: 1 };
  const first = await read(search, filter);
  const older = await read(search, { ...filter, offset: 1 });
  assert.equal(first.total, 2);
  assert.equal(first.items.length, 1);
  const hit = first.items[0];
  assert.equal(hit.session, "room");
  assert.equal(hit.persona, "甲");
  assert.ok(hit.anchor && older.items[0].anchor && hit.anchor !== older.items[0].anchor);
  await message("room", "新增消息", { ts: "2026-04-30T18:02:00.000Z" });
  // Newly appended matching rows cannot shift the next page or revive a stale anchor.
  const pageBoundary = { anchor: hit.anchor, ts: hit.ts, direction: "older" };
  await message("room", "春雨", { ts: "2026-04-30T18:03:00.000Z" });
  const continued = await read(search, { ...filter, pageBoundary });
  assert.deepEqual(continued.items, older.items);
  assert.equal(continued.offset, 2);
  const conflict = await post(search, { ...filter, id: "other", pageBoundary });
  assert.equal(conflict.status, 409);
  assert.doesNotMatch(await conflict.text(), /PRIVATE_OTHER|春雨/);
  const around = await read(context, { id: "room", anchor: hit.anchor });
  const index = around.items.findIndex((item: any) => item.anchor === hit.anchor);
  assert.ok(index > 0);
  assert.deepEqual(around.items.slice(index - 1, index + 2).map((row: any) => row.text), ["前一句", "春雨", "后一句"]);
  assert.doesNotMatch(JSON.stringify({ first, older, around }), /PRIVATE_/);
  assert.equal((await read(search, { query: "PRIVATE_TEMP" })).total, 0);
  const wrong = await post(context, { id: "other", anchor: hit.anchor });
  assert.equal(wrong.status, 409);
  assert.doesNotMatch(await wrong.text(), /PRIVATE_OTHER/);
  assert.equal((await read(search, { query: "春雨" })).total, 5);
  const snapshot = await app.memory.readSession("other");
  await read("/api/memory/session/delete", { id: "room" });
  assert.equal((await read(search, { query: "春雨" })).total, 1);
  const removed = await post(context, { id: "room", anchor: hit.anchor });
  assert.equal(removed.status, 404);
  assert.deepEqual(await app.memory.readSession("other"), snapshot);
});

test("reviewing a failed tool is read-only, never replays it or adds archive data to a chat", async t => {
  const { app, message, post, read } = await fixture(t);
  const id = await app.sessions.current();
  await message("other", "另一个会话");
  let calls = 0;
  app.tools.register({ name: "lookup", schema: {}, danger: "safe", description: "查询",
    run() { calls++; throw Error("PRIVATE_ERROR"); } });
  const result = await app.tools.call("lookup", { path: "PRIVATE_ARGUMENT" }, { id, permission: "full" });
  assert.equal(result.ok, false);
  const requests: any[] = [];
  app.llm.chat = async (input: any) => {
    requests.push(structuredClone(input.messages));
    return { text: "合成回答", toolCalls: [] };
  };
  await app.channels.web(id, "正常聊天", () => {});
  const before = await app.memory.readSession(id);
  const [details, other, hits] = await Promise.all([
    read(failures, { id }), read(failures, { id: "other" }), read(search, { id, query: "正常聊天" }),
  ]);
  assert.equal(details.items.length, 1);
  const failure = details.items[0];
  assert.equal(failure.tool, "lookup");
  assert.equal(failure.code, "tool_failed");
  assert.ok(failure.reason && failure.advice);
  assert.deepEqual(other.items, []);
  assert.doesNotMatch(JSON.stringify(details), /PRIVATE_|正常聊天|合成回答/);
  assert.equal(hits.total, 1);
  await read(context, { id, anchor: hits.items[0].anchor });
  assert.deepEqual(await app.memory.readSession(id), before);
  assert.equal(await app.sessions.current(), id);
  assert.equal(requests.length, 1);
  // The second chat has entered generation. Neither lookup can wait on the chat queue.
  let resume!: () => void, entered!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  const ready = new Promise<void>(resolve => { entered = resolve; });
  const reply = app.llm.chat;
  app.llm.chat = async (input: any) => {
    entered();
    await waiting;
    return reply(input);
  };
  const chatting = app.channels.web(id, "再聊一句", () => {});
  try {
    await Promise.race([ready, chatting]);
    const active = await read(search, { id, query: "正常聊天" });
    assert.equal(active.total, 1);
    assert.equal((await read(failures, { id })).items.length, 1);
  } finally {
    resume();
    await chatting;
  }
  assert.equal(requests.length, 2);
  const prompt = JSON.stringify(requests[1]);
  assert.match(prompt, /正常聊天/);
  assert.ok(!prompt.includes(failure.advice));
  assert.doesNotMatch(prompt, /PRIVATE_ERROR|PRIVATE_ARGUMENT/);
  assert.equal(calls, 1);
  await read("/api/memory/session/delete", { id });
  const after = await post(failures, { id });
  assert.equal(after.status, 404);
  assert.doesNotMatch(await after.text(), /PRIVATE_|lookup/);
});
