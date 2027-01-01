/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { link, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Channels } from "../core/channels.ts";
import { ExecutionArchive } from "../core/execution-archive.ts";
import { Logger } from "../core/logger.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { Sessions } from "../core/session.ts";
import { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

async function fixture() {
  const root = await temporaryDirectory("whale-tool-diagnostics-");
  const logger = new Logger(join(root, "logs"), { level: "error" }, ["SECRET"]);
  const archive = new ExecutionArchive(join(root, "executions"), logger);
  const tools = new Tools(logger);
  tools.executionArchive = archive;
  return { root, archive, tools, logger };
}

test("failure cards report host decisions, never infer business outcomes or replay calls", async () => {
  const { tools, archive } = await fixture();
  let calls = 0;
  const add = (name: string, run: () => unknown) => tools.register({
    name, schema: {}, owner: "app/sub", description: name, danger: "ask", run,
  });
  add("task", () => { calls++; throw Error("PRIVATE_ERROR"); });
  add("business", () => { calls++; return { status: "failed", detail: "PRIVATE_RESULT" }; });
  add("deadline", () => { throw Object.assign(Error("PRIVATE_HOST"), { code: "ETIMEDOUT" }); });
  const stop = add("removing", () => { stop(); throw Error("PRIVATE_STOP"); });
  const user = new AbortController();
  add("cancel", () => { user.abort(); throw Error("PRIVATE_CANCEL"); });
  const invoke = (name: string, permission = "full") =>
    tools.call(name, { message: "PRIVATE_ARGUMENT" }, { id: "a", permission, signal: user.signal });
  for (const permission of ["off", "ask", "full"]) assert.equal((await invoke("task", permission)).ok, false);
  assert.equal((await invoke("business")).ok, true);
  for (const name of ["deadline", "removing", "PRIVATE_UNKNOWN", "cancel"]) assert.equal((await invoke(name)).ok, false);
  await tools.call("task", {}, { id: "b", permission: "full" });
  assert.equal(calls, 3);
  const a = await archive.toolFailures("a");
  assert.equal(a.scanned, 8);
  assert.equal(a.next_before, null);
  assert.deepEqual(a.items.map(item => item.code).sort(),
    ["cancelled", "permission_ask", "permission_deny", "timeout", "tool_failed", "tool_stopped", "tool_unavailable"]);
  assert.ok(a.items.every(item => item.ts && item.reason && item.advice));
  assert.equal(a.items.find(item => item.code === "tool_unavailable")?.tool, "未知工具");
  assert.ok(a.items.filter(item => item.code !== "tool_unavailable").every(item => item.plugin === "app/sub"));
  assert.doesNotMatch(JSON.stringify(a), /PRIVATE|business|arguments|\.jsonl/);
  assert.equal((await archive.toolFailures("b")).items.length, 1);
  assert.deepEqual(await archive.toolFailures("unused"), { items: [], scanned: 0, next_before: null });
  assert.deepEqual(await archive.toolFailures("a"), a);
  assert.equal(calls, 3);
});

test("channel denial, changed registration and transient errors stay scoped and out of chat", async t => {
  const { tools, archive, root, logger } = await fixture();
  const memory = new Memory(join(root, "memory"), logger);
  const config = {
    providers: [{ id: "model", model: "mock", base_url: "https://unused.invalid/v1", context_window: 64000 }],
    personas: { p: { name: "甲", file: "p.md", provider: "model" } },
    channels: { web: { persona: "p", permission: "full" } }, memory: { budget_tokens: 6000 },
  };
  let calls = 0;
  const tool = (name: string) => tools.register({ name, description: name, schema: {}, danger: "safe", owner: "demo",
    run() { calls++; return "ok"; } });
  tool("outside");
  const remove = tool("changing");
  tools.registerTransient({ name: "temporary", description: "temp", schema: {}, danger: "safe", owner: "demo",
    run() { calls++; throw Error("PRIVATE_TRANSIENT_BODY"); } });
  let round = 0;
  const requests: string[] = [];
  const llm = { async chat(request: any) {
    requests.push(JSON.stringify(request.messages));
    round++;
    if (round === 1) { remove(); tool("changing"); }
    const names = round === 1 ? ["outside", "changing"] : round === 3 ? ["temporary", "PRIVATE_TEMP_NAME"] : [];
    return { text: names.length ? "" : "已回复", toolCalls: names.map((name, i) =>
      ({ id: "item-" + i, name, arguments: JSON.stringify({ detail: "PRIVATE_ARG" }) })) };
  } };
  const sessions = new Sessions(root, config, { logger, tools, executionArchive: archive, memory, memoryEngine: new MemoryEngine(memory), llm });
  const channels = new Channels(memory, sessions, config);
  t.after(async () => { await channels.close(); await sessions.close(); });
  await memory.init();
  await writeFile(join(root, "p.md"), "测试人格");
  const sends: string[] = [];
  const handle = channels.register({ id: "sample", account: "bot", persona: "p", permission: "full",
    async send(message) { sends.push(message.text); } }, "adapter");
  const receive = (messageId: string) => handle.receive({ messageId, peer: "friend", sender: "friend", text: "来信" },
    { allowedTools: ["changing", "temporary"] });
  const first = await receive("one");
  assert.equal(first.status, "sent", first.error);
  const second = await receive("two");
  assert.equal(second.status, "sent", second.error);
  const page = await archive.toolFailures(first.sessionId);
  assert.deepEqual(page.items.map(item => item.code).sort(), ["channel_scope", "channel_scope", "tool_changed", "tool_failed"]);
  assert.equal(page.items.find(item => item.tool === "outside")?.plugin, "demo");
  assert.ok(page.items.some(item => item.tool === "未知工具"));
  assert.doesNotMatch(JSON.stringify(page), /PRIVATE|来信|已回复/);
  assert.equal((await receive("three")).status, "sent");
  assert.deepEqual(sends, ["已回复", "已回复", "已回复"]);
  assert.equal(calls, 1);
  assert.doesNotMatch(requests.at(-1)!, /PRIVATE_TRANSIENT_BODY|PRIVATE_TEMP_NAME|channel_scope|tool_changed/);
  assert.doesNotMatch(JSON.stringify(await memory.readSession(first.sessionId)), /PRIVATE_TRANSIENT_BODY|PRIVATE_TEMP_NAME|channel_scope|tool_changed/);
});

const filename = (n: number) => "20261231110000000_" + n.toString(16).padStart(32, "0") + ".jsonl";
const line = (data: any, kind = "tool_result") => JSON.stringify({ kind, ts: new Date(0).toISOString(), data }) + "\n";
test("old, unclosed and damaged archives only disclose allowlisted failure metadata", async () => {
  const { archive } = await fixture();
  const dir = join(archive.root, "a");
  await mkdir(dir, { recursive: true });
  const file = join(dir, filename(1));
  const raw = line({ tool: "known", permission: "ask", failure: "permission_ask", ok: false, result: "PRIVATE" }) +
    line({ tool: "ASSUMED", error: "PRIVATE" }, "tool_rejected") +
    line({ tool: "<PRIVATE>", plugin: "../PRIVATE", failure: "constructor", ok: false }) +
    line({ tool: "SECRET", plugin: "SECRET/key", ok: false, permission: "allow", error: "PRIVATE" }) +
    line({ tool: "PRIVATE_SKIP", ok: false }, "tool_skipped") +
    line({ tool: "PRIVATE_PENDING" }, "tool_start") + line({ result: "PRIVATE" }) + "{broken}\n{\"ts\":";
  await writeFile(file, raw);
  const result = await archive.toolFailures("a");
  assert.equal(result.incomplete, true);
  assert.deepEqual(result.items.map(item => item.tool), ["未知工具", "未知工具", "未知工具", "known"]);
  assert.deepEqual(result.items.map(item => item.code), ["tool_failed", "tool_failed", "tool_rejected", "permission_ask"]);
  assert.doesNotMatch(JSON.stringify(result), /ASSUMED|PRIVATE|SECRET|constructor|error|pending/);
  assert.equal(await readFile(file, "utf8"), raw);
  await assert.rejects(archive.toolFailures("../b"));
  for (const opts of [{ limit: 0 }, { limit: 51 }, { limit: 1.5 }, { before: "" }, { before: "../b" },
    { before: filename(1) }, { before: filename(1).slice(0, -6) + ".-1" }, { path: file }])
    await assert.rejects(archive.toolFailures("a", opts as any), { status: 400 });
  await assert.rejects(archive.toolFailures("a", {}, AbortSignal.abort(Error("stop"))), /stop/);
  const other = join(archive.root, "b");
  await mkdir(other);
  await link(file, join(other, filename(2)));
  assert.equal((await archive.toolFailures("b")).items.length, 0);
});

test("failure pagination inside a long run stays ordered across byte boundaries and appended rows", async () => {
  const { archive } = await fixture();
  const dir = join(archive.root, "a");
  await mkdir(dir, { recursive: true });
  const failure = (n: number) => line({ ok: false, permission: "allow", tool: "step" + n, error: "合成".repeat(5000) });
  await writeFile(join(dir, filename(2)), Array.from({ length: 16 }, (_, i) => failure(i + 1)).join(""));
  await writeFile(join(dir, filename(1)), failure(0));
  const found: string[] = [];
  let before: string | undefined;
  do {
    const page = await archive.toolFailures("a", { before, limit: 6 });
    assert.ok(!page.incomplete);
    found.push(...page.items.map(item => item.tool));
    if (!before) await writeFile(join(dir, filename(3)), failure(17));
    before = page.next_before ?? undefined;
  } while (before);
  assert.deepEqual(found, Array.from({ length: 17 }, (_, i) => "step" + (16 - i)));
});

test("a page bounds runs and bytes even when the most recent archives have no failures", async () => {
  const { archive } = await fixture();
  const dir = join(archive.root, "a");
  await mkdir(dir, { recursive: true });
  const success = line({ ok: true, tool: "ok" });
  for (let i = 1; i <= 50; i++) await writeFile(join(dir, filename(i)), success);
  await writeFile(join(dir, filename(0)), line({ ok: false, permission: "allow", tool: "old" }) +
    line({ ok: true, result: "x".repeat(4000) }).repeat(1100));
  const first = await archive.toolFailures("a");
  assert.equal(first.scanned, 50);
  assert.equal(first.items.length, 0);
  assert.ok(first.next_before);
  const second = await archive.toolFailures("a", { before: first.next_before });
  assert.equal(second.items.length, 0);
  assert.ok(second.next_before);
  assert.deepEqual((await archive.toolFailures("a", { before: second.next_before })).items.map(item => item.tool), ["old"]);
});
