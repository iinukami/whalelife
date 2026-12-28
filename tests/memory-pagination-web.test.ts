/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { boot } from "../core/index.ts";
import type { DeliveryReference } from "../core/plugin-api.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

async function knowledgeHost(t: TestContext) {
  const root = await temporaryDirectory("whale-knowledge-http-");
  let app: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => { await app?.close(); });
  await mkdir(join(root, "config"));
  await writeFile(join(root, "config/config.json"), JSON.stringify({
    web: { host: "127.0.0.1", port: 0, open_browser_on_start: false }, providers: [],
    personas: { none: { name: "隔离测试", file: "persona.md" } },
    channels: { web: { persona: "none" } }, memory: { root: "memory" }, log: { level: "error" },
  }));
  app = await boot(root);
  return app;
}

test("knowledge actions bind the displayed source and text even when plugin event IDs collide", async t => {
  const app = await knowledgeHost(t), engine = app.memoryEngine;
  const notes = engine.plugin("daily-note", () => {});
  const event = { event_id: "summary-20261227", outcome: "succeeded" };
  const bird = await notes.recordExperience("one", { ...event, text: "河湾观察到一只白鹭。" });
  const music = await notes.recordExperience("two", { ...event, text: "明天去学吉他。" });
  assert.equal(bird.id, music.id);
  const river = await engine.createSpace("自然观察"), book = await engine.createSpace("读书交流");
  await engine.settings("one", (await engine.state("one")).settings, [river.id]);
  await engine.settings("two", (await engine.state("two")).settings, [river.id, book.id]);
  await engine.settings("three", (await engine.state("three")).settings, [book.id]);
  await engine.change("one", bird.id, "share", river.id);

  const base = "http://127.0.0.1:" + (app.web.server.address() as any).port;
  const login = await fetch(base + "/api/login", { method: "POST", body: "{}" });
  const headers = { Cookie: login.headers.get("set-cookie")!.split(";")[0], "Content-Type": "application/json" };
  const path = base + "/api/memory/knowledge";
  const list = async (id: string) => (await (await fetch(path + "?id=" + id, { headers })).json()).items;
  const post = async (action: string, target: object) => (await fetch(path, { method: "POST", headers,
    body: JSON.stringify({ id: "two", record_id: bird.id, space_id: book.id, action, ...target }) })).status;
  const both = await list("two");
  const foreign = both.find((row: any) => row.session === "one");
  const own = both.find((row: any) => row.session === "two");
  assert.equal(foreign.shared_space, river.name);
  assert.notEqual(foreign.record_revision, own.record_revision);
  const original = await engine.state("two");
  for (const action of ["pin", "unpin", "archive", "restore", "share", "undo"]) {
    assert.equal(await post(action, { source_session: "one", record_revision: foreign.record_revision }), 400);
    assert.equal(await post(action, {}), 400);
  }
  assert.equal(await post("share", { source_session: "two", record_revision: foreign.record_revision }), 400);
  assert.equal(await post("share", { source_session: "two" }), 400);
  assert.deepEqual(await engine.state("two"), original);
  // The old tab can outlive both its host version and its membership in the source space.
  await engine.settings("two", original.settings, [book.id]);
  assert.equal(await post("share", {}), 400);
  assert.equal(await post("archive", {}), 400);
  assert.deepEqual((await engine.state("two")).records, original.records);
  assert.deepEqual(await list("three"), []);
  await engine.settings("two", original.settings, []);
  assert.equal(await post("pin", {}), 400);
  await engine.settings("two", original.settings, [book.id]);
  const selected = { source_session: "two", record_revision: own.record_revision };
  assert.equal(await post("pin", selected), 200);
  assert.equal((await engine.state("two")).records[0].pinned, true);
  assert.equal((await engine.state("one")).records[0].pinned, false);
  assert.equal(await post("share", selected), 200);
  assert.equal(await post("share", selected), 200);
  assert.deepEqual((await list("three")).map((row: any) => row.text), [music.text]);
});

test("restoring a pre-share backup cannot redirect an old tab's actions to a local same-ID record", async t => {
  const app = await knowledgeHost(t), engine = app.memoryEngine;
  const base = "http://127.0.0.1:" + (app.web.server.address() as any).port;
  const login = await fetch(base + "/api/login", { method: "POST", body: "{}" });
  const headers = { Cookie: login.headers.get("set-cookie")!.split(";")[0], "Content-Type": "application/json" };
  const post = (path: string, input: object) => fetch(base + "/api/memory/" + path, {
    method: "POST", headers, body: JSON.stringify(input),
  });
  const first = await engine.createSpace("自然观察"), second = await engine.createSpace("读书交流");
  const rooms = { a: [first.id], b: [first.id, second.id], c: [second.id] };
  for (const [id, spaces] of Object.entries(rooms))
    await engine.settings(id, (await engine.state(id)).settings, spaces);
  const notes = engine.plugin("daily-note", () => {});
  const event = { event_id: "summary-20261227", outcome: "succeeded" };
  const bird = await notes.recordExperience("a", { ...event, text: "河岸飞来一只白鹭。" });
  const music = await notes.recordExperience("b", { ...event, text: "周五的私人安排是弹吉他。" });
  assert.equal(bird.id, music.id);
  const backup = await post("backup", {});
  assert.equal(backup.status, 200);
  await engine.change("a", bird.id, "share", first.id);
  const [selected] = (await engine.inspect("b", "白鹭", false, { limit: 25 })).items;
  assert.equal(selected.session, "a");
  assert.equal((await post("restore", { id: (await backup.json()).id })).status, 200);
  const local = (await engine.inspect("b", "", false, { limit: 25 })).items;
  assert.deepEqual(local.map((row: { text: string }) => row.text), [music.text]);
  const old = { id: "b", record_id: selected.id, action: "share", space_id: second.id };
  const before = await Promise.all([engine.state("a"), engine.state("b")]);
  for (const action of ["share", "archive", "pin", "restore", "unpin", "undo"]) {
    const stale = await post("knowledge", { ...old, action });
    assert.equal(stale.status, 400, action);
    assert.match((await stale.json()).error, /刷新/);
    for (const fields of [
      { source_session: "b" }, { record_revision: local[0].record_revision },
      { source_session: "a", record_revision: selected.record_revision },
      { source_session: "b", record_revision: selected.record_revision },
    ]) assert.equal((await post("knowledge", { ...old, action, ...fields })).status, 400, action);
  }
  assert.deepEqual(await Promise.all([engine.state("a"), engine.state("b")]), before);
  const recall = async () => (await engine.search("b", "吉他", { persistTrace: false })).items;
  assert.equal((await recall())[0].text, music.text);
  assert.deepEqual((await engine.inspect("c")).items, []);
  assert.deepEqual((await engine.search("c", "吉他", { persistTrace: false })).items, []);
  const own = { ...old, source_session: "b", record_revision: local[0].record_revision };
  for (const action of ["pin", "unpin", "archive", "restore", "share"]) {
    assert.equal((await post("knowledge", { ...own, action })).status, 200, action);
    const record = (await engine.state("b")).records.find((row: { id: string }) => row.id === music.id)!;
    assert.equal(record.pinned, action === "pin");
    assert.equal(record.status, action === "archive" ? "archived" : "active");
    if (action === "archive") assert.deepEqual(await recall(), []);
    if (action === "restore") assert.equal((await recall())[0].text, music.text);
  }
  assert.deepEqual((await engine.inspect("c")).items.map((row: { text: string }) => row.text), [music.text]);
});

test("long knowledge previews locate tail hits and only return complete visible records at the requested revision", async t => {
  const app = await knowledgeHost(t), engine = app.memoryEngine;
  const shared = await engine.createSpace("观鸟");
  for (const id of ["one", "two"]) await engine.settings(id, (await engine.state(id)).settings, [shared.id]);
  const text = "🐋".repeat(1500) + " 隔开的文字。".repeat(35) + " 紫藤花园的小岛蓝灯 BirdNotes";
  await app.memory.appendEvent({ session: "one", type: "message", role: "user", id: "long",
    text, ts: "2026-12-27T03:00:00Z" });
  const original = await app.memory.readSession("one");
  const base = "http://127.0.0.1:" + (app.web.server.address() as any).port;
  const login = await fetch(base + "/api/login", { method: "POST", body: "{}" });
  const headers = { Cookie: login.headers.get("set-cookie")!.split(";")[0] };
  const path = base + "/api/memory/knowledge";
  const find = async (query: string) => (await (await fetch(path + "?id=one&query=" + encodeURIComponent(query),
    { headers })).json()).items[0];
  const item = await find("紫藤花园");
  assert.equal(item.text, "🐋".repeat(1500));
  assert.equal(item.truncated, true);
  assert.match(item.match_excerpt, /紫藤花园/);
  assert.match((await find("birdnotes")).match_excerpt, /BirdNotes/);
  const target = { record_id: "long", source_session: "one", record_revision: item.record_revision };
  const url = (id: string, revision = item.record_revision) =>
    path + "/record?" + new URLSearchParams({ ...target, id, record_revision: revision });
  assert.equal((await fetch(url("one"))).status, 401);
  assert.equal((await fetch(url("one", "outdated"), { headers })).status, 400);
  assert.equal((await fetch(url("two"), { headers })).status, 400);
  assert.deepEqual(await (await fetch(url("one"), { headers })).json(), { text });
  await engine.change("one", item.id, "share", shared.id, target);
  assert.deepEqual(await (await fetch(url("two"), { headers })).json(), { text });
  await engine.settings("two", (await engine.state("two")).settings, []);
  assert.equal((await fetch(url("two"), { headers })).status, 400);
  assert.deepEqual(await app.memory.readSession("one"), original);
});

test("knowledge HTTP returns only requested pages, filters on the server and rejects invalid bounds", async t => {
  const app = await knowledgeHost(t);
  app.llm.chat = async () => { throw Error("Pagination must never call a model"); };
  for (let i = 0; i < 63; i++) await app.memory.appendEvent({
    session: "one", type: "message", role: "user", id: `page_${i}`,
    text: `SYNTHETIC_PAGE_ONLY_${i} 海盐冰淇淋`, ts: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
  });
  await app.memory.appendEvent({ session: "two", type: "message", role: "user", text: "PRIVATE_OTHER_SESSION 海盐冰淇淋" });
  const original = await app.memory.readSession("one"), trace = (await app.memoryEngine.state("one")).trace;
  const base = "http://127.0.0.1:" + (app.web.server.address() as any).port;
  assert.equal((await fetch(base + "/api/memory/knowledge?id=one&offset=25&limit=25")).status, 401);
  const login = await fetch(base + "/api/login", { method: "POST", body: "{}" });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const get = (params = "") => fetch(base + "/api/memory/knowledge?id=one" + params, { headers: { Cookie: cookie } });
  const first = await (await get()).json();
  assert.deepEqual([first.total, first.offset, first.limit, first.items.length], [63, 0, 25, 25]);
  assert.deepEqual(first.items.map((x: any) => x.id), Array.from({ length: 25 }, (_, i) => `page_${62 - i}`));
  const secondResponse = await get("&offset=25&limit=25");
  assert.equal(secondResponse.status, 200);
  const serialized = await secondResponse.text(), second = JSON.parse(serialized);
  assert.deepEqual([second.total, second.offset, second.limit, second.items.length], [63, 25, 25, 25]);
  assert.equal(second.items[0].id, "page_37");
  assert.doesNotMatch(serialized, /SYNTHETIC_PAGE_ONLY_62|PRIVATE_OTHER_SESSION/);
  const last = await (await get("&offset=999&limit=25")).json();
  assert.deepEqual([last.offset, last.items.length], [50, 13]);
  const matches = await (await get("&query=" + encodeURIComponent("海盐冰淇淋") + "&offset=25&limit=25")).json();
  assert.deepEqual([matches.total, matches.offset, matches.items.length], [63, 25, 25]);
  const absent = await (await get("&query=unmatched_unique_word&offset=25&limit=25")).json();
  assert.deepEqual([absent.total, absent.offset, absent.items.length], [0, 0, 0]);
  for (const params of ["&offset=-1", "&offset=1.5", "&offset=NaN", "&offset=9007199254740992", "&limit=0", "&limit=101", "&limit=Infinity"]) {
    const bad = await get(params);
    assert.equal(bad.status, 400, params);
  }
  assert.deepEqual((await app.memoryEngine.state("one")).trace, trace);
  assert.deepEqual(await app.memory.readSession("one"), original);
});

test("knowledge HTTP resolves only this page's confirmed local receipts, keeping original history and shared routes private", async t => {
  const app = await knowledgeHost(t);
  const lookup: DeliveryReference[][] = [];
  const send = t.mock.fn(async () => { throw Error("Inspection must not send messages"); });
  const model = t.mock.method(app.llm, "chat", async () => { throw Error("Inspection must not use a model"); });
  app.channels.register({ id: "example", account: "PRIVATE_ACCOUNT", persona: "none", send,
    async describeDeliveries(entries: DeliveryReference[], options: { signal: AbortSignal }) {
      assert.ok(options.signal instanceof AbortSignal);
      lookup.push(entries);
      return entries.map(({ deliveryId }) => ({ deliveryId, action: "接话", sentParts: 2 }));
    },
  }, "transport");
  const marker = "[示例 临时私聊；正文不留存；指纹 " + "ab".repeat(32) + "]";
  const receipt = {
    type: "channel_receipt", session: "one", channel: "example", account: "PRIVATE_ACCOUNT", peer: "PRIVATE_PEER",
    origin: { plugin: "transport", channel: "example", platform: "示例私聊" }, direction: "out",
    status: "sent", external_message_id: "PRIVATE_MESSAGE", delivery_id: "delivery-one", text: marker,
    ts: "2026-01-01T01:00:00Z",
  };
  await app.memory.appendEvent(receipt);
  await app.memory.appendEvent({ ...receipt, delivery_id: "ordinary", text: "ordinaryword", ts: "2026-01-01T02:00:00Z" });
  await app.memory.appendEvent({ ...receipt, delivery_id: "quoted", text: "示例\n" + marker, ts: "2026-01-01T03:00:00Z" });
  await app.memory.appendEvent({ session: "one", type: "message", role: "user", text: marker, ts: "2026-01-01T04:00:00Z" });
  await app.memory.appendEvent({ ...receipt, session: "two", peer: "PRIVATE_SHARED_PEER", delivery_id: "shared" });
  const shared = await app.memoryEngine.createSpace("测试共享");
  for (const session of ["one", "two"]) {
    const state = await app.memoryEngine.state(session);
    await app.memoryEngine.settings(session, state.settings, [shared.id]);
  }
  const sharedRecord = (await app.memoryEngine.inspect("two")).items[0];
  await app.memoryEngine.change("two", sharedRecord.id, "share", shared.id);
  const originals = await Promise.all(["one", "two"].map(id => app.memory.readSession(id)));
  const base = "http://127.0.0.1:" + app.web.server.address().port;
  const login = await fetch(base + "/api/login", { method: "POST", body: "{}" });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const get = async (params: string) => {
    const response = await fetch(base + "/api/memory/knowledge?id=one&" + params, { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    const raw = await response.text();
    assert.doesNotMatch(raw, /PRIVATE_(?:ACCOUNT|PEER|MESSAGE|SHARED_PEER)/);
    return JSON.parse(raw);
  };
  const first = await get("limit=3");
  assert.equal(first.total, 5);
  assert.deepEqual(first.items.map((item: any) => item.text), [marker, "示例\n" + marker, "ordinaryword"]);
  assert.ok(first.items.every((item: any) => !("delivery_display" in item)));
  assert.equal((await get("query=ordinaryword")).total, 1);
  assert.deepEqual(lookup, []);
  const last = await get("offset=3&limit=3");
  assert.equal(last.items.length, 2);
  assert.deepEqual(last.items.find((item: any) => item.delivery_id === "delivery-one").delivery_display,
    { action: "接话", sentParts: 2 });
  assert.deepEqual(last.items.find((item: any) => item.shared_space)?.delivery_display, {});
  assert.deepEqual(lookup, [[{ sessionId: "one", peer: "PRIVATE_PEER", messageId: "PRIVATE_MESSAGE", deliveryId: "delivery-one" }]]);
  assert.deepEqual(await Promise.all(["one", "two"].map(id => app.memory.readSession(id))), originals);
  assert.equal(send.mock.callCount(), 0);
  assert.equal(model.mock.callCount(), 0);
});
