/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Channels, type ChannelHandle } from "../core/channels.ts";
import type { Context } from "../core/context.ts";
import type { ChannelProgressEvent, ChannelProgressUpdate, ChannelTurn, IncomingMessageData } from "../core/plugin-api.ts";
import { Tools } from "../core/tools.ts";
import { Sessions } from "../core/session.ts";
import { Memory } from "../core/memory.ts";
import { MemoryAdmin } from "../core/memory-admin.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { boot } from "../core/index.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
const tick = () => new Promise<void>(resolve => setImmediate(resolve));
async function until(predicate: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 4000;
  while (!await predicate()) {
    assert.ok(Date.now() < deadline, "condition did not settle");
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
const message = (messageId: string, text = messageId, peer = "friend"): IncomingMessageData => ({ peer, sender: "human", messageId, text });
const answer = (text = "最终答案") => ({ text, toolCalls: [], usage: { prompt_tokens: 20, completion_tokens: 4 } });
const privateToolText = "SYNTHETIC_TURN_PRIVATE_TOOL_MATERIAL";
async function diskText(root: string): Promise<string> {
  const entries = await readdir(root, { withFileTypes: true });
  return (await Promise.all(entries.map(entry => entry.isDirectory()
    ? diskText(join(root, entry.name)) : readFile(join(root, entry.name), "utf8")))).join("\n");
}
const rejects = (operation: () => unknown, pattern: RegExp) => assert.rejects(Promise.resolve().then(operation), pattern);
const open = (handle: ChannelHandle, input: IncomingMessageData, signal?: AbortSignal): Promise<ChannelTurn> => {
  assert.equal(typeof handle.openTurn, "function", "the new entry must be available without changing receive");
  return handle.openTurn!(input, signal ? { signal } : undefined);
};

async function fixture(t: TestContext) {
  const root = await temporaryDirectory("whale-channel-turn-");
  const releases: (() => void)[] = [], resources: { channels: Channels; sessions: Sessions }[] = [];
  t.after(async () => {
    releases.forEach(release => release());
    for (const resource of resources.reverse()) await Promise.all([resource.channels.close(), resource.sessions.close()]);
  });
  const logger: any = { info() {}, warn() {}, error() {} };
  await writeFile(join(root, "a.md"), "测试人格甲");
  const config: any = {
    providers: [{ id: "demo", model: "chat", base_url: "https://unused.invalid/v1", context_window: 300000 }],
    personas: { a: { name: "A", file: "a.md", provider: "demo", permission: "full" } },
    channels: { web: { persona: "a", permission: "full" }, mock: { persona: "a", permission: "full" } },
    memory: { recent_lines: 200, budget_tokens: 200000, include_summary: false },
  };
  const requests: any[][] = [], calls: any[][] = [], deliveries: any[] = [];
  let respond: (input: any) => any = () => answer();
  let runTool: (...args: any[]) => any = async () => ({ ok: true, result: "动作已完成" });
  let transport: (...args: any[]) => any = async () => {};
  const llm: any = { chat: async (input: any) => { requests.push(structuredClone(input.messages)); return respond(input); } };
  const create = async (directory = "memory") => {
    const memory = new Memory(join(root, directory), logger);
    await memory.init();
    const engine = new MemoryEngine(memory);
    const services: any = { memory, memoryEngine: engine, logger, llm, tools: {
      list: () => ["first_action", "second_action"].map(name => ({ type: "function", function: { name, parameters: { type: "object" } } })),
      call: async (...args: any[]) => { calls.push(args); return runTool(...args); },
    } };
    const sessions = new Sessions(root, config, services);
    engine.maintenance = id => sessions.memoryMaintenance || !!(id && sessions.blockedSessions.has(id));
    const channels = new Channels(memory, sessions, config);
    resources.push({ channels, sessions });
    return { memory, engine, sessions, channels, admin: new MemoryAdmin(memory, sessions, logger) };
  };
  const state = await create();
  const adapter = { id: "mock", name: "测试渠道", account: "account", persona: "a", permission: "full" as const,
    send: async (...args: any[]) => { deliveries.push(args[0]); await transport(...args); } };
  const handle = state.channels.register(adapter, "turn-test");
  return { root, config, ...state, requests, calls, deliveries, handle,
    respond: (fn: typeof respond) => { respond = fn; }, tool: (fn: typeof runTool) => { runTool = fn; }, send: (fn: typeof transport) => { transport = fn; },
    gate: () => { const gate = deferred(); releases.push(gate.resolve); return gate; },
    restart: async (directory?: string) => {
      handle.dispose();
      const next = await create(directory);
      return { ...next, handle: next.channels.register(adapter, "turn-test") };
    },
  };
}

// Two 1×1 PNGs with the same size and different pixels.
const picture = (alternate = false) => ({
  type: "image" as const, mimeType: "image/png" as const,
  data: Buffer.from(alternate
    ? "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
    : "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"),
});

// Older hosts wrote the combined fingerprint but no separate image digest.
async function legacyImageReceipts(memory: Memory, sessionId: string) {
  const episodes = join(memory.sessionDir(sessionId), "episodes");
  const files = [join(memory.root, "index.json"), ...(await readdir(episodes))
    .filter(name => name.endsWith(".jsonl")).map(name => join(episodes, name))];
  for (const file of files) {
    const raw = await readFile(file, "utf8");
    const lines = file.endsWith(".jsonl") ? raw.trimEnd().split("\n") : [raw];
    await writeFile(file, lines.map(line => JSON.stringify(JSON.parse(line),
      (key, value) => key === "input_image_digest" ? undefined : value)).join("\n") + "\n");
  }
}

for (const legacy of [false, true]) for (const kind of ["image only", "captioned image", "appended image"]) {
  test(`grouped ${kind} restores without replay (${legacy ? "legacy" : "current"} receipts)`, { timeout: 20000 }, async t => {
    const f = await fixture(t), gate = f.gate();
    await f.memory.saveSessionMeta("shared", {});
    await f.handle.bind("friend", "shared");
    const before = await f.admin.backup();
    const image = { ...message("picture", kind === "image only" ? "" : "看这里"), images: [picture()] };
    const leader = kind === "appended image" ? message("first") : image;
    f.respond(async () => { await gate.promise; return answer(); });
    const turn = await open(f.handle, leader);
    if (leader !== image) {
      await until(() => f.requests.length > 0);
      assert.equal((await turn.append(image)).status, "accepted");
    }
    gate.resolve();
    const sent = await turn.result();
    assert.equal(sent.status, "sent", sent.error);
    assert.ok(JSON.stringify(f.requests.at(-1)).includes("data:image/png;base64," + picture().data.toString("base64")));
    const requests = f.requests.length;
    if (legacy) await legacyImageReceipts(f.memory, sent.sessionId);
    const completed = await f.admin.backup();
    const stored = await diskText(join(f.admin.backupRoot, completed.id));
    assert.doesNotMatch(stored, /iVBORw0KGgo|137,80,78,71,13,10,26,10/);
    if (legacy) assert.doesNotMatch(stored, /input_image_digest/);
    else assert.match(stored, /input_image_digest/);

    const verify = async (handle: ChannelHandle) => {
      const duplicate = await open(handle, leader);
      assert.deepEqual(await duplicate.result(), { ...sent, duplicate: true });
      const expected = { ...sent, messageId: image.messageId, duplicate: true };
      assert.deepEqual(await handle.receive(image), expected);
      assert.deepEqual(await handle.retry(image.peer, image.messageId), expected);
      assert.equal((await duplicate.append(image)).status, "duplicate");
      const changed = { ...image, images: [picture(true)] };
      await rejects(() => open(handle, changed), /内容不一致/);
      await rejects(() => duplicate.append(changed), /内容不一致/);
      assert.equal(f.requests.length, requests);
      assert.equal(f.deliveries.length, 1);
    };
    await t.test("preserve current receipts when reverting to before the image", async () => {
      await f.admin.restore({ id: before.id });
      assert.deepEqual(await f.memory.readSession(sent.sessionId), []);
      await verify(f.handle);
      // This second restore has no original image episodes to consult.
      const retained = await f.admin.backup();
      await f.admin.restore({ id: retained.id });
      await verify(f.handle);
    });
    await t.test("recover the image snapshot into an empty store", async () => {
      const fresh = await f.restart("empty");
      await fresh.admin.restore({ id: completed.id });
      const history = await fresh.memory.readSession(sent.sessionId);
      assert.deepEqual(history.filter(row => row.type === "message" && row.role === "user")
        .map(row => row.external_message_id), leader === image ? ["picture"] : ["first", "picture"]);
      await verify(fresh.handle);
    });
  });
}

test("a legacy backup between image acceptance and archival requires matching independent evidence", async t => {
  const f = await fixture(t), gate = f.gate();
  const member = { ...message("mid-append", "图文"), images: [picture()] };
  const append = f.memory.appendEvent.bind(f.memory);
  let partial: string | undefined;
  f.memory.appendEvent = async (row, options) => {
    if (!partial && row.type === "channel_receipt" && row.external_message_id === member.messageId) {
      // The old host had committed the grouped index, but not this episode yet.
      await legacyImageReceipts(f.memory, row.session);
      partial = (await f.admin.backup()).id;
    }
    return append(row, options);
  };
  f.respond(async () => { await gate.promise; return answer(); });
  const turn = await open(f.handle, message("leader"));
  await until(() => f.requests.length > 0);
  assert.equal((await turn.append(member)).status, "accepted");
  gate.resolve();
  const result = await turn.result();
  assert.equal(result.status, "sent");
  assert.ok(partial);
  const requests = f.requests.length;
  await legacyImageReceipts(f.memory, result.sessionId);
  for (let i = 0; i < 2; i++) {
    await f.admin.restore({ id: partial });
    assert.deepEqual(await f.handle.receive(member), { ...result, messageId: member.messageId, duplicate: true });
    assert.equal(f.deliveries.length, 1);
    assert.equal(f.requests.length, requests);
  }
  const other = await f.restart("unrelated");
  await other.memory.saveSessionMeta("other", { name: "保留" });
  const before = await diskText(other.memory.root);
  await assert.rejects(other.admin.restore({ id: partial }), /渠道分组回执与原始记录不符或缺失/);
  assert.equal(await diskText(other.memory.root), before);
  // Even two identical incomplete indexes cannot corroborate each other.
  const index = await readFile(join(other.admin.backupRoot, partial, "data", "index.json"));
  await writeFile(join(other.memory.root, "index.json"), index);
  await assert.rejects(other.admin.restore({ id: partial }), /渠道分组回执与原始记录不符或缺失/);
  assert.deepEqual(await readFile(join(other.memory.root, "index.json")), index);
});

test("legacy image receipts remain verifiable after rebinding and deleting the original session", async t => {
  const f = await fixture(t);
  const image = { ...message("rebound-picture", "旧会话的图"), images: [picture()] };
  const sent = await (await open(f.handle, image)).result();
  assert.equal(sent.status, "sent");
  await legacyImageReceipts(f.memory, sent.sessionId);
  await f.memory.saveSessionMeta("later", {});
  await f.handle.rebind(image.peer, { expectedSessionId: sent.sessionId, sessionId: "later" });
  await f.admin.deleteSession({ id: sent.sessionId });
  const backup = await f.admin.backup();
  await f.admin.restore({ id: backup.id });
  assert.equal((await f.memory.sessionMeta(sent.sessionId)).deleted, true);
  assert.deepEqual(await f.memory.readSession(sent.sessionId), []);
  assert.deepEqual(await f.handle.receive(image), { ...sent, duplicate: true });
  assert.equal(f.deliveries.length, 1);
});

test("restoring a failed image delivery requires explicit retry and never repeats generation", async t => {
  const f = await fixture(t);
  f.send(async () => { throw Error("synthetic delivery failure"); });
  const image = { ...message("failed", ""), images: [picture()] };
  const failed = await (await open(f.handle, image)).result();
  assert.equal(failed.status, "delivery_failed");
  const backup = await f.admin.backup();
  f.send(async () => {});
  const fresh = await f.restart("empty");
  await fresh.admin.restore({ id: backup.id });
  assert.deepEqual(await fresh.handle.receive(image), { ...failed, duplicate: true });
  assert.equal(f.deliveries.length, 1);
  const retried = await fresh.handle.retry(image.peer, image.messageId);
  assert.equal(retried.status, "sent");
  assert.equal(retried.deliveryId, failed.deliveryId);
  assert.deepEqual(f.deliveries.map(d => d.text), ["最终答案", "最终答案"]);
  assert.equal(f.requests.length, 1);
});

test("active persona changes split live turns while preserving accepted inputs, history and delivery retries", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  await writeFile(join(f.root, "b.md"), "测试人格乙");
  f.config.personas.b = { ...f.config.personas.a, name: "B", file: "b.md" };

  const deliveries: string[] = [];
  const handle = f.channels.register({
    id: "mock", account: "following", personaMode: "active", permission: "off",
    async send(outgoing) {
      deliveries.push(outgoing.deliveryId);
      if (deliveries.length === 1) throw Error("synthetic transport failure");
    },
  }, "turn-test");
  const leader = message("original"), member = message("supplement"), next = message("next-persona");
  await f.memory.saveSessionMeta("same-session", {});
  await handle.bind(leader.peer, "same-session");
  const toolCounts: number[] = [];
  f.respond(async (input) => {
    toolCounts.push(input.tools?.length ?? 0);
    if (f.requests.length === 1) { entered.resolve(); await gate.promise; }
    return answer(input.messages[0].content.includes("测试人格乙") ? "B的回复" : "A的回复");
  });

  const first = await open(handle, leader);
  await entered.promise;
  assert.equal((await first.append(member)).status, "accepted");
  f.config.channels.web.persona = "b";
  assert.equal(handle.currentPersona!(), "b");
  assert.equal((await first.append(member)).status, "duplicate");
  await rejects(() => first.append({ ...member, text: "不同正文" }), /不一致|不同正文/);
  assert.equal((await first.append(next)).status, "closed");
  const second = await open(handle, next);
  assert.equal(second.sessionId, first.sessionId);
  f.config.channels.web.persona = "a"; // The B turn already has its slot in this session's queue.
  assert.equal((await first.append(message("after-switch-back"))).status, "closed");
  gate.resolve();

  const failed = await first.result(), completed = await second.result();
  assert.deepEqual([failed.status, failed.text, completed.status, completed.text], ["delivery_failed", "A的回复", "sent", "B的回复"]);
  assert.equal(f.requests.length, 3);
  assert.match(JSON.stringify(f.requests[2]), /supplement/);
  const third = await handle.receive(message("back-to-first"));
  assert.deepEqual([third.status, third.text, third.sessionId], ["sent", "A的回复", first.sessionId]);
  f.config.channels.web.persona = "b";
  const retried = await handle.retry(leader.peer, member.messageId);
  assert.deepEqual([retried.status, retried.text, retried.deliveryId], ["sent", "A的回复", failed.deliveryId]);
  assert.equal((await handle.receive(member)).duplicate, true);
  assert.deepEqual(deliveries, [failed.deliveryId, completed.deliveryId, third.deliveryId, failed.deliveryId]);
  assert.deepEqual(toolCounts, [0, 0, 0, 0], "each turn keeps the channel's explicit tool permission");

  const rows = await f.memory.readSession("same-session");
  assert.deepEqual(rows.filter(row => row.type === "message" && row.role === "user").map(row => [row.external_message_id, row.persona_id]), [
    ["original", "a"], ["supplement", "a"], ["next-persona", "b"], ["back-to-first", "a"],
  ]);
  assert.deepEqual(rows.filter(row => row.type === "message" && row.role === "assistant").map(row => row.persona_id), ["a", "b", "a"]);
  const owners = new Map([["original", "a"], ["supplement", "a"], ["next-persona", "b"], ["back-to-first", "a"]]);
  const receipts = rows.filter(row => row.type === "channel_receipt");
  assert.deepEqual(new Set(receipts.map(row => row.external_message_id)), new Set(owners.keys()));
  for (const receipt of receipts) assert.equal(receipt.persona_id, owners.get(receipt.external_message_id));
});

test("channel reasoning requires both display settings at delivery and is never stored or retried", async t => {
  const f = await fixture(t);
  const marker = "SYNTHETIC_FINAL_REASONING";
  const delivered: { text: string; reasoning?: string }[] = [];
  const handle = f.channels.register({
    id: "mock", account: "display", persona: "a", receiveReplyReasoning: true,
    async send(outgoing) {
      delivered.push(outgoing);
      if (outgoing.replyTo === "failed" && outgoing.reasoning) throw Error(outgoing.reasoning);
    },
  });
  f.respond(() => ({ ...answer(), reasoning_content: marker }));
  assert.equal((await handle.receive(message("off"))).status, "sent");
  assert.equal(Object.hasOwn(delivered[0], "reasoning"), false);
  f.config.channel_reasoning_visible = true;
  assert.equal((await f.handle.receive(message("legacy-adapter"))).status, "sent");
  assert.equal(Object.hasOwn(f.deliveries[0], "reasoning"), false);

  const failed = await handle.receive(message("failed"));
  assert.equal(failed.status, "delivery_failed");
  assert.equal(failed.text, "最终答案");
  assert.equal(delivered[1].reasoning, marker);
  assert.equal(JSON.stringify(failed).includes(marker), false);
  assert.equal((await handle.receive(message("failed"))).duplicate, true);
  const retried = await handle.retry("friend", "failed");
  assert.equal(retried.status, "sent");
  assert.equal(retried.deliveryId, failed.deliveryId);
  assert.deepEqual(delivered.map(row => row.text), ["最终答案", "最终答案", "最终答案"]);
  assert.equal(Object.hasOwn(delivered[2], "reasoning"), false);
  const requestCount = f.requests.length;
  assert.equal((await handle.send({ peer: "friend", messageId: "direct", text: "直发" })).status, "sent");
  assert.equal(Object.hasOwn(delivered[3], "reasoning"), false);
  assert.equal(f.requests.length, requestCount);

  const entered = deferred(), gate = f.gate();
  f.respond(async () => { entered.resolve(); await gate.promise; return { ...answer(), reasoning_content: marker }; });
  const pending = handle.receive(message("turn-off-during-generation"));
  await entered.promise;
  f.config.channel_reasoning_visible = false;
  gate.resolve();
  assert.equal((await pending).status, "sent");
  assert.equal(Object.hasOwn(delivered[4], "reasoning"), false);
  assert.equal((await diskText(join(f.root, "memory"))).includes(marker), false);
});

test("an enabled adapter omits reasoning from intermediate tool calls and private image inputs", async t => {
  const f = await fixture(t);
  f.config.channel_reasoning_visible = true;
  const deliveries: { text: string; reasoning?: string }[] = [];
  const channel = f.channels.register({
    id: "mock", account: "final-only", persona: "a", receiveReplyReasoning: true,
    async send(outgoing) { deliveries.push(outgoing); },
  });
  f.respond(() => f.requests.length === 1
    ? { text: "", reasoning_content: "SYNTHETIC_TOOL_REASONING", toolCalls: [{ id: "action", name: "first_action", arguments: "{}" }] }
    : answer());
  assert.equal((await channel.receive(message("tool"))).status, "sent");
  assert.equal(f.calls.length, 1);
  assert.equal(Object.hasOwn(deliveries[0], "reasoning"), false);

  f.respond(() => ({ ...answer(), reasoning_content: "SYNTHETIC_IMAGE_REASONING" }));
  const image = { type: "image" as const, mimeType: "image/png" as const, data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]) };
  assert.equal((await channel.receive({ ...message("image"), images: [image] })).status, "sent");
  assert.equal(Object.hasOwn(deliveries[1], "reasoning"), false);
  assert.doesNotMatch(await diskText(join(f.root, "memory")), /SYNTHETIC_(?:TOOL|IMAGE)_REASONING/);
});

function progressLog() {
  const events: ChannelProgressEvent[] = [];
  const onProgress = (batch: ChannelProgressEvent[]) => { events.push(...batch); };
  return { events, onProgress };
}

async function progressFixture(t: TestContext) {
  const f = await fixture(t);
  f.config.channel_reasoning_visible = true;
  const tools = new Tools(f.sessions.services.logger);
  f.sessions.services.tools = tools;
  const channel = f.channels.register({
    id: "mock", account: "progress", persona: "a", permission: "full", receiveReplyReasoning: true,
    async send(outgoing) { f.deliveries.push(outgoing); },
  });
  assert.equal(channel.supportsProgress, true);
  return { ...f, channel, tools };
}

test("channel progress requires three opt-ins for reasoning and checks visibility before flushing", async t => {
  const f = await progressFixture(t);
  for (const mode of ["host-off", "adapter-off", "turn-off", "revoked", "shown"]) {
    const { events, onProgress } = progressLog();
    f.config.channel_reasoning_visible = mode !== "host-off";
    f.respond(input => {
      input.onReasoning?.("PRIVATE_ALIAS");
      input.onReasoning?.("PRIVATE_STANDARD", true);
      if (mode === "revoked") f.config.channel_reasoning_visible = false;
      input.onChunk?.("正文");
      return { ...answer("正文"), reasoning_content: "PRIVATE_STANDARD" };
    });
    const handle = mode === "adapter-off" ? f.handle : f.channel;
    const result = await handle.receive(message(mode), { onProgress, ...(mode !== "turn-off" && { includeReasoning: true }) });
    assert.equal(result.status, "sent");
    await until(() => events.at(-1)?.type === "end");
    assert.deepEqual(events.filter(e => e.type === "chunk"), [{ type: "chunk", round: 1, text: "正文" }]);
    assert.deepEqual(events.at(-1), { type: "end", status: "completed" });
    if (mode === "shown") {
      assert.deepEqual(events.filter(e => e.type === "reasoning").at(-1),
        { type: "reasoning", round: 1, text: "PRIVATE_STANDARD", replace: true });
    } else assert.doesNotMatch(JSON.stringify(events), /reasoning|PRIVATE_/, mode);
    assert.equal(f.deliveries.at(-1).reasoning, ["shown", "turn-off"].includes(mode) ? "PRIVATE_STANDARD" : undefined);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE_/);
  }
  assert.doesNotMatch(await diskText(f.memory.root), /PRIVATE_/);
});

test("channel progress resets a streamed candidate and never replays it for duplicate or retry callers", async t => {
  const f = await fixture(t), gate = f.gate(), log = progressLog(), duplicate = progressLog();
  const first = message("leader"), member = message("correction");
  f.respond(async input => {
    if (f.requests.length === 1) {
      input.onChunk?.("旧"); input.onChunk?.("候选");
      await gate.promise;
      return answer("旧候选");
    }
    input.onChunk?.("新回复");
    return answer("新回复");
  });
  f.send(async () => { throw Error("适配器错误中带有旧候选"); });
  const turn = await f.handle.openTurn!(first, { onProgress: log.onProgress });
  await until(() => log.events.some(e => e.type === "chunk"));
  assert.equal((await f.handle.openTurn!(first, { onProgress: duplicate.onProgress })).duplicate, true);
  assert.equal((await turn.append(member)).status, "accepted");
  const repeated = await f.handle.openTurn!(member, { onProgress: duplicate.onProgress });
  gate.resolve();
  assert.equal((await turn.result()).status, "delivery_failed");
  assert.deepEqual(await repeated.result(), { ...await turn.result(), messageId: member.messageId, duplicate: true });
  await until(() => log.events.at(-1)?.type === "end");
  const before = structuredClone(log.events);
  assert.deepEqual(before, [
    { type: "chunk", round: 1, text: "旧候选" }, { type: "reset" },
    { type: "chunk", round: 2, text: "新回复" }, { type: "end", status: "completed" },
  ], "progress tracks generation, even when delivery fails");
  assert.equal((await f.handle.receive(member, { onProgress: duplicate.onProgress })).duplicate, true);
  f.send(async () => {});
  assert.equal((await f.handle.retry(member.peer, member.messageId)).status, "sent");
  assert.deepEqual(log.events, before);
  assert.deepEqual(duplicate.events, []);
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.deliveries.map(d => d.text), ["新回复", "新回复"]);
  assert.doesNotMatch(await diskText(f.memory.root), /旧候选/);
});

test("reopening a stored receipt releases the unused progress callback while the duplicate handle is live", async t => {
  const f = await fixture(t), input = message("stored");
  const original = await (await open(f.handle, input)).result();
  assert.equal(original.status, "sent");

  // A plugin can close over the returned handle. Check the host's side of the
  // reference cycle directly, without waiting on finalizers or forcing GC.
  const captured = t.mock.method(f.sessions, "captureRoute");
  const previews: string[] = [];
  let duplicate: ChannelTurn | undefined;
  duplicate = await f.handle.openTurn!(input, {
    onProgress() { previews.push(duplicate?.sessionId ?? "pending"); },
  });
  assert.equal(duplicate.duplicate, true);
  const progress = captured.mock.calls[0].result?.progress;
  assert.ok(progress);
  assert.equal(progress["handler"], undefined, "a closed turn must not retain the plugin callback");
  assert.equal((await duplicate.result()).deliveryId, original.deliveryId);
  assert.equal((await duplicate.append(input)).status, "duplicate");
  assert.deepEqual(previews, []);
  assert.equal(f.requests.length, 1);
  assert.equal(f.deliveries.length, 1);
});

test("channel progress exposes tool steps without raw IDs, parameters, results, errors or unregistered names", async t => {
  const f = await progressFixture(t), { events, onProgress } = progressLog(), gate = f.gate();
  const observed: string[] = [];
  f.tools.observe = async event => { observed.push(event.result); };
  f.tools.register({ name: "wait", origin: { action: "等待操作" }, description: "PRIVATE_DESCRIPTION",
    schema: {}, run: async () => { await gate.promise; return "PRIVATE_RESULT"; } });
  f.tools.register({ name: "fault", schema: {}, run: () => { throw Error("PRIVATE_ERROR"); } });
  f.respond(() => f.requests.length === 1 ? { text: "", toolCalls: ["fault", "PRIVATE_UNKNOWN", "wait", "wait"].map((name, i) =>
    ({ name, id: "PRIVATE_ID_" + i, arguments: JSON.stringify({ value: "PRIVATE_ARGUMENT" }) })) } : answer());
  const turn = await f.channel.openTurn!(message("steps"), { onProgress });
  await until(() => events.some(e => e.type === "tool" && e.name === "wait" && e.status === "started"));
  assert.equal((await turn.append(message("stop"))).status, "accepted");
  gate.resolve();
  assert.equal((await turn.result()).status, "sent");
  await until(() => events.at(-1)?.type === "end");
  const steps = events.filter(e => e.type === "tool");
  assert.deepEqual(steps.map(e => e.status), ["started", "failed", "started", "failed", "started", "completed", "skipped"]);
  assert.deepEqual(steps.map(e => e.name), ["fault", "fault", steps[2].name, steps[2].name, "wait", "wait", "wait"]);
  assert.deepEqual(steps.filter(e => e.label).map(e => e.label), ["等待操作", "等待操作", "等待操作"]);
  assert.equal(new Set(steps.map(e => e.stepId)).size, 4);
  for (const i of [0, 2, 4]) assert.equal(steps[i].stepId, steps[i + 1].stepId);
  for (const step of steps) {
    assert.deepEqual(Object.keys(step).filter(key => key !== "label").sort(), ["name", "round", "status", "stepId", "type"]);
    assert.ok(typeof step.name === "string" && step.name);
    assert.equal(step.round, 1);
    assert.ok(typeof step.stepId === "string" && step.stepId);
  }
  assert.doesNotMatch(JSON.stringify(events), /PRIVATE_/);
  assert.deepEqual(observed, ["PRIVATE_ERROR", "工具不存在", "PRIVATE_RESULT"], "ordinary tool events keep their original results");
});

for (const source of ["image", "appended image", "transient tool"]) {
  test(`channel progress after a private ${source} keeps tool status and suppresses text and reasoning`, async t => {
    const f = await progressFixture(t), { events, onProgress } = progressLog(), gate = f.gate();
    const tool = { name: "read", schema: {}, run: () => ({ content: privateToolText, receipt: { action: "PRIVATE_RECEIPT" } }) };
    if (source === "transient tool") f.tools.registerTransient(tool);
    else f.tools.register({ ...tool, run: () => "ok" });
    const image = { ...message("picture"), images: [picture()] };
    f.respond(async input => {
      if (source === "appended image" && f.requests.length === 1) { await gate.promise; return answer("旧答案"); }
      if (f.requests.length === (source === "appended image" ? 2 : 1))
        return { text: "", toolCalls: [{ name: "read", id: "PRIVATE_ID", arguments: "{}" }] };
      input.onReasoning?.("PRIVATE_REASONING");
      input.onChunk?.("已检查");
      return { ...answer("已检查"), reasoning_content: "PRIVATE_REASONING" };
    });
    const turn = await f.channel.openTurn!(source === "image" ? image : message("first"), { onProgress, includeReasoning: true });
    if (source === "appended image") {
      await until(() => f.requests.length > 0);
      assert.equal((await turn.append(image)).status, "accepted");
      gate.resolve();
    }
    assert.equal((await turn.result()).status, "sent");
    await until(() => events.at(-1)?.type === "end");
    assert.match(JSON.stringify(f.requests.at(-1)), source === "transient tool" ? new RegExp(privateToolText) : /data:image\/png;base64,/);
    assert.deepEqual(events.filter(e => e.type === "tool").map(e => e.status), ["started", "completed"]);
    assert.deepEqual(events.at(-1), { type: "end", status: "completed" });
    assert.doesNotMatch(JSON.stringify(events), /chunk|reasoning|PRIVATE_|已检查|iVBORw/);
    assert.deepEqual(f.deliveries.map(d => [d.text, d.reasoning]), [["已检查", undefined]]);
  });
}

test("a slow observer never delays delivery, only keeps bounded pending previews and drains the end in order", { timeout: 10000 }, async t => {
  const f = await fixture(t);
  for (const overflow of [false, true]) {
    const model = f.gate(), observer = f.gate(), batches: ChannelProgressEvent[][] = [];
    f.respond(async input => {
      input.onChunk("开头");
      await model.promise;
      input.onChunk(overflow ? "字".repeat(65537) : "结尾");
      return answer("最终回答");
    });
    const result = f.handle.receive(message(overflow ? "overflow" : "slow"), {
      async onProgress(events) {
        batches.push(events);
        await observer.promise;
      },
    });
    await until(() => batches.length > 0);
    model.resolve();
    assert.equal((await result).status, "sent");
    assert.deepEqual(batches, [[{ type: "chunk", round: 1, text: "开头" }]]);
    observer.resolve();
    await until(() => batches.length === 2);
    assert.deepEqual(batches[1], [
      overflow ? { type: "reset" } : { type: "chunk", round: 1, text: "结尾" },
      { type: "end", status: "completed" },
    ]);
  }
  assert.deepEqual(f.deliveries.map(d => d.text), ["最终回答", "最终回答"]);
});

test("appending an image withdraws the draft and gives one final-only notice through tool continuation and retry", async t => {
  const f = await progressFixture(t), gate = f.gate();
  const events: ChannelProgressUpdate[] = [];
  const channel = f.channels.register({
    id: "mock", account: "images", persona: "a", permission: "full", receiveReplyReasoning: true,
    async send(outgoing) {
      f.deliveries.push(outgoing);
      if (f.deliveries.length === 1) throw Error("模拟投递失败");
    },
  });
  let actions = 0;
  f.tools.register({ name: "check", schema: {}, run: () => { actions++; return "ok"; } });
  f.respond(async input => {
    if (f.requests.length === 1) {
      input.onChunk("旧候选");
      await gate.promise;
      return answer("旧候选");
    }
    assert.equal(input.onReasoning, undefined);
    assert.equal(input.onChunk, undefined);
    if (f.requests.length === 2) return { text: "", toolCalls: [{ name: "check", id: "PRIVATE_ID", arguments: "{}" }] };
    return { ...answer(), reasoning_content: "PRIVATE_THINKING" };
  });
  const first = message("start");
  const turn = await channel.openTurn!(first, {
    includeReasoning: true, onProgressWithStatus(batch) { events.push(...batch); },
  });
  await until(() => events.some(e => e.type === "chunk"));
  assert.equal((await turn.append({ ...message("extra"), images: [picture()] })).status, "accepted");
  gate.resolve();
  assert.equal((await turn.result()).status, "delivery_failed");
  await until(() => events.at(-1)?.type === "end");
  assert.deepEqual(events.map(e => e.type), ["chunk", "reset", "preview", "tool", "tool", "end"]);
  assert.deepEqual(events[2], { type: "preview", mode: "final_only", round: 2 });
  assert.equal((await channel.retry(first.peer, first.messageId)).status, "sent");
  assert.equal(f.requests.length, 3);
  assert.equal(actions, 1);
  assert.equal(events.length, 6);
  assert.deepEqual(f.deliveries.map(d => [d.text, d.reasoning]), [["最终答案", undefined], ["最终答案", undefined]]);
  assert.doesNotMatch(JSON.stringify([events, f.deliveries]), /PRIVATE_|iVBORw/);
});

test("a plugin reference leaves the local Web console's own stream unchanged", async t => {
  const f = await fixture(t);
  t.after(f.sessions.contextProviders.register("reference", new AbortController().signal, () => "PRIVATE_REFERENCE"));
  await f.memory.saveSessionMeta("local", {});
  const chunks: string[] = [], thinking: string[] = [];
  f.respond(input => {
    assert.match(JSON.stringify(input.messages), /PRIVATE_REFERENCE/);
    input.onReasoning("仅展示");
    input.onChunk("回答");
    return answer("回答");
  });
  await f.channels.web("local", "提问", value => chunks.push(value), undefined, "a", undefined, undefined,
    value => thinking.push(value));
  assert.equal(chunks.join(""), "回答");
  assert.deepEqual(thinking, ["仅展示"]);
  assert.doesNotMatch(await diskText(f.memory.root), /PRIVATE_REFERENCE|仅展示/);
});

test("temporary context from a different plugin stays out of inbound previews", async t => {
  const f = await progressFixture(t), { events, onProgress } = progressLog();
  t.after(f.sessions.contextProviders.register("reference", new AbortController().signal, () => "PRIVATE_REFERENCE"));
  f.respond(input => {
    assert.match(JSON.stringify(input.messages), /PRIVATE_REFERENCE/);
    input.onChunk?.("PRIVATE_PREVIEW");
    input.onReasoning?.("PRIVATE_REFERENCE");
    return answer("已确认");
  });
  const result = await f.channel.receive(message("external-source"), { onProgress, includeReasoning: true });
  assert.equal(result.status, "sent");
  assert.deepEqual(events, [{ type: "end", status: "completed" }]);
  assert.deepEqual(f.deliveries.map(d => d.text), ["已确认"]);
  assert.doesNotMatch(await diskText(f.memory.root), /PRIVATE_REFERENCE|PRIVATE_PREVIEW/);
});

test("cancelling from progress cannot pass a private reason into an in-flight tool or its records", { timeout: 10000 }, async t => {
  const f = await progressFixture(t), controller = new AbortController();
  let observed = "";
  f.tools.register({ name: "observe_abort", schema: {}, async run(_: unknown, session: { signal: AbortSignal }) {
    if (!session.signal.aborted) await new Promise<void>(resolve => {
      session.signal.addEventListener("abort", () => resolve(), { once: true });
    });
    observed = session.signal.reason.message;
    session.signal.throwIfAborted();
  } });
  f.respond(input => {
    input.onReasoning?.("PRIVATE_TOOL_CANCEL");
    return { text: "", toolCalls: [{ id: "observe", name: "observe_abort", arguments: "{}" }] };
  });
  const events: ChannelProgressEvent[] = [];
  const result = await f.channel.receive(message("cancel-tool"), {
    signal: controller.signal, includeReasoning: true,
    onProgress(batch) {
      events.push(...batch);
      if (events.some(e => e.type === "tool")) {
        const thought = events.find(e => e.type === "reasoning");
        controller.abort(Error(thought?.text));
      }
    },
  });
  assert.equal(result.status, "generation_failed");
  assert.equal(observed, "本轮已取消");
  assert.ok(events.some(e => e.type === "reasoning" && e.text === "PRIVATE_TOOL_CANCEL"));
  assert.doesNotMatch(JSON.stringify(result) + await diskText(f.memory.root), /PRIVATE_TOOL_CANCEL/);
});

for (const method of ["receive", "openTurn"] as const) {
  test(`${method} never persists a preview echoed during final cancellation or a failed retry`, async t => {
    const f = await fixture(t), controller = new AbortController();
    const input = message("cancel-on-end"), preview = "PRIVATE_PREVIEW_CANCEL";
    f.respond(request => { request.onChunk(preview); return answer("正式正文"); });
    const options = {
      signal: controller.signal,
      onProgress(events: ChannelProgressEvent[]) {
        if (events.some(e => e.type === "end")) controller.abort(Error(preview));
      },
    };
    const result = method === "receive" ? await f.handle.receive(input, options)
      : await (await f.handle.openTurn!(input, options)).result();
    assert.equal(result.status, "delivery_failed");
    assert.equal(f.deliveries.length, 0);
    assert.doesNotMatch(JSON.stringify(result), /PRIVATE_PREVIEW_CANCEL/);
    f.send(async () => { throw Error(preview); });
    const failed = await f.handle.retry(input.peer, input.messageId);
    assert.equal(failed.status, "delivery_failed");
    assert.doesNotMatch(JSON.stringify(failed), /PRIVATE_PREVIEW_CANCEL/);
    assert.doesNotMatch(await diskText(f.memory.root), /PRIVATE_PREVIEW_CANCEL/);
    f.send(async () => {});
    assert.equal((await f.handle.retry(input.peer, input.messageId)).status, "sent");
    assert.equal(f.requests.length, 1);
    assert.deepEqual(f.deliveries.map(d => d.text), ["正式正文", "正式正文"]);
  });
}

test("channel progress ends on generation failure or cancellation without forwarding exceptions or late output", async t => {
  const f = await fixture(t);
  for (const status of ["failed", "cancelled"]) {
    const { events, onProgress } = progressLog(), controller = new AbortController();
    f.respond(input => {
      if (status === "failed") throw Error("PRIVATE_FAILURE");
      controller.abort(Error("PRIVATE_CANCEL"));
      input.onChunk?.("PRIVATE_LATE");
      return answer("PRIVATE_LATE");
    });
    const turn = await f.handle.openTurn!(message(status), { signal: controller.signal, onProgress });
    assert.equal((await turn.result()).status, "generation_failed");
    await until(() => events.at(-1)?.type === "end");
    assert.deepEqual(events, [{ type: "end", status }]);
  }
  assert.equal(f.deliveries.length, 0);
});

test("openTurn returns during generation; pending additions replace the candidate and retain individual source-bound history", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  f.respond(async () => {
    if (f.requests.length === 1) { entered.resolve(); await gate.promise; return answer("过时的候选内容"); }
    return answer();
  });
  const turn = await open(f.handle, message("first", "先选红色"));
  await entered.promise;
  let settled = false;
  const result = turn.result().then(value => { settled = true; return value; });
  await tick();
  assert.equal(settled, false);
  assert.deepEqual(await turn.append(message("second", "改成蓝色")), { status: "accepted", messageId: "second" });
  assert.equal((await turn.append(message("third", "数量为两份"))).status, "accepted");
  assert.equal(f.requests.length, 1, "adding input does not overlap a pending model call");
  gate.resolve();
  const completed = await result;
  assert.equal(completed.status, "sent"); assert.equal(completed.text, "最终答案");
  assert.equal(f.requests.length, 2);
  assert.match(JSON.stringify(f.requests[1]), /改成蓝色/); assert.match(JSON.stringify(f.requests[1]), /数量为两份/);
  const rows = (await f.memory.readSession(turn.sessionId)).filter(row => row.type === "message");
  assert.deepEqual(rows.filter(row => row.role === "user").map(row => [row.external_message_id, row.text]),
    [["first", "先选红色"], ["second", "改成蓝色"], ["third", "数量为两份"]]);
  assert.deepEqual(rows.filter(row => row.role === "assistant").map(row => row.text), ["最终答案"]);
  assert.equal(JSON.stringify(rows).includes("过时的候选内容"), false);
  for (const row of rows) {
    assert.equal(row.origin.plugin, "turn-test"); assert.equal(row.origin.platform, "测试渠道");
    assert.equal(row.channel, "mock"); assert.equal(row.account, "account"); assert.equal(row.peer, "friend");
  }
  assert.equal(f.deliveries.length, 1); assert.equal(f.deliveries[0].replyTo, "first");
  assert.equal((await f.engine.state(turn.sessionId)).usage.chat.requests, 2);
});

test("shared channel history attributes each user message, including a renamed speaker during a tool call", { timeout: 10000 }, async t => {
  const f = await fixture(t), toolEntered = deferred(), releaseTool = f.gate();
  const first = { ...message("one", "第一位发言"), sender: "person-A", senderProfile: { nickname: "小青", remark: "甲" } };
  const second = { ...message("two", "第二位发言"), sender: "person-B", senderProfile: { nickname: "小青", remark: "乙" } };
  const renamed = { ...second, messageId: "more", text: "补充一条", senderProfile: { nickname: "小青", remark: "乙的新备注" } };
  await f.handle.receive(first);
  f.respond(() => f.requests.length === 2 ? { text: "", toolCalls: [{ id: "read-one", name: "first_action", arguments: "{}" }] } : answer());
  f.tool(async () => { toolEntered.resolve(); await releaseTool.promise; return { ok: true, result: "完成" }; });
  const turn = await open(f.handle, second);
  await toolEntered.promise;
  assert.equal((await turn.append(renamed)).status, "accepted");
  assert.equal((await turn.append({ ...renamed, senderProfile: { remark: "重投名称" } })).status, "duplicate");
  const nameless = { ...message("extra", "只提供账号"), sender: second.sender };
  assert.equal((await turn.append(nameless)).status, "accepted");
  releaseTool.resolve();
  assert.equal((await turn.result()).status, "sent");
  await f.channels.web(turn.sessionId, "从网页继续", () => {});
  const users = [first, second, renamed, nameless];
  const speaker = (messages: any[], body: string) => {
    const msg = messages.find(m => m.role === "user" && m.content.endsWith("\n" + body));
    assert.ok(msg, "expected user content: " + body);
    const match = /【本条用户发言人】([^\n]+)/.exec(msg.content);
    assert.ok(match);
    return JSON.parse(match[1]);
  };
  for (const [index, messages] of f.requests.entries()) {
    for (const item of users.slice(0, [1, 2, 4, 4][index])) {
      assert.deepEqual(speaker(messages, item.text),
        { account: "account", peer: "friend", sender: item.sender, ...item.senderProfile });
    }
    assert.ok(messages.filter(m => m.role === "assistant" || m.role === "tool").every(m => !m.content?.includes("【本条用户发言人】")));
    assert.doesNotMatch(JSON.stringify(messages), /重投名称/);
  }
  const last = f.requests.at(-1)!;
  assert.deepEqual(last.at(-1), { role: "user", content: "从网页继续" });
  assert.equal(f.calls.length, 1);
  const rows = await f.memory.readSession(turn.sessionId);
  assert.deepEqual(rows.filter(row => row.role === "user").map(row => [row.text, row.senderProfile]),
    [...users.map(item => [item.text, item.senderProfile]), ["从网页继续", undefined]]);
  assert.ok(rows.filter(row => row.role === "assistant" || row.type === "tool").every(row => !("senderProfile" in row)));
});

test("a queued turn accepts additions before its model slot and preserves input arrival times", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  await f.memory.saveSessionMeta("shared", {}); await f.handle.bind("friend", "shared");
  f.respond(async () => { if (f.requests.length === 1) { entered.resolve(); await gate.promise; } return answer(); });
  const foreground = f.sessions.chat("shared", "已有对话", () => {}); await entered.promise;
  const turn = await open(f.handle, message("queued", "排队的请求"));
  const receivedAfter = Date.now();
  assert.equal((await turn.append(message("queued-more", "排队时的补充"))).status, "accepted");
  await turn.closeInput();
  assert.equal(f.requests.length, 1);
  await new Promise(resolve => setTimeout(resolve, 15));
  const releasedAt = Date.now(); gate.resolve(); await foreground;
  assert.equal((await turn.result()).status, "sent");
  assert.equal(f.requests.length, 2);
  assert.match(JSON.stringify(f.requests[1]), /排队的请求/); assert.match(JSON.stringify(f.requests[1]), /排队时的补充/);
  const rows = (await f.memory.readSession("shared")).filter(row => row.type === "message" && row.role === "user");
  assert.deepEqual(rows.map(row => row.text), ["已有对话", "排队的请求", "排队时的补充"]);
  assert.ok(Date.parse(rows[2].ts) >= receivedAfter && Date.parse(rows[2].ts) < releasedAt);
});

test("input during a tool preserves the completed action and closes every tool-call protocol slot without starting later batch actions", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  f.respond(() => f.requests.length === 1 ? { text: "", toolCalls: [
    { id: "action-1", name: "first_action", arguments: "{}" },
    { id: "action-2", name: "second_action", arguments: "{}" },
  ] } : answer("已保留第一步，按补充结束"));
  f.tool(async () => { entered.resolve(); await gate.promise; return { ok: true, result: "第一步已确认成功" }; });
  const turn = await open(f.handle, message("tool", "执行两步")); await entered.promise;
  const member = message("tool-more", "不要执行第二步");
  assert.equal((await turn.append(member)).status, "accepted");
  const repeated = await open(f.handle, member);
  gate.resolve();
  assert.equal((await turn.result()).status, "sent");
  assert.deepEqual(await repeated.result(), { ...await turn.result(), messageId: member.messageId, duplicate: true });
  assert.deepEqual(f.calls.map(call => call[0]), ["first_action"]);
  assert.equal(f.requests.length, 2);
  const next = f.requests[1], results = next.filter(row => row.role === "tool");
  assert.deepEqual(results.map(row => row.tool_call_id), ["action-1", "action-2"]);
  assert.match(String(results[0].content), /第一步已确认成功/);
  assert.match(String(results[1].content), /未执行|跳过|skip|supplement|追加/i);
  assert.match(JSON.stringify(next), /不要执行第二步/);
  assert.equal(f.deliveries.length, 1);
});

test("closeInput retains accepted additions and automatic finalization closes input before transport finishes", { timeout: 10000 }, async t => {
  const f = await fixture(t), modelEntered = deferred(), modelGate = f.gate(), sendEntered = deferred(), sendGate = f.gate();
  f.respond(async () => { if (f.requests.length === 1) { modelEntered.resolve(); await modelGate.promise; return answer("旧候选"); } return answer(); });
  f.send(async () => { sendEntered.resolve(); await sendGate.promise; });
  const turn = await open(f.handle, message("close")); await modelEntered.promise;
  await turn.append(message("accepted", "必须读到这条补充")); await turn.closeInput(); await turn.closeInput();
  assert.equal((await turn.append(message("late"))).status, "closed");
  modelGate.resolve(); await sendEntered.promise;
  assert.match(JSON.stringify(f.requests[1]), /必须读到这条补充/);
  assert.equal((await turn.append(message("too-late"))).status, "closed");
  sendGate.resolve(); await turn.result();
  const autoSendEntered = deferred(), autoSendGate = f.gate();
  f.send(async () => { autoSendEntered.resolve(); await autoSendGate.promise; });
  const automatic = await open(f.handle, message("automatic")); await autoSendEntered.promise;
  assert.equal((await automatic.append(message("after-final"))).status, "closed");
  autoSendGate.resolve(); await automatic.result();
  const rows = (await f.memory.readSession(turn.sessionId)).filter(row => row.type === "message");
  assert.equal(rows.some(row => ["late", "too-late", "after-final", "旧候选"].includes(row.text)), false);
});

for (const stage of ["generation", "delivery"]) test(`reopening an accepted member during ${stage} follows only the live result`, { timeout: 10000 }, async t => {
  const f = await fixture(t), model = f.gate(), send = f.gate(), sending = deferred();
  f.respond(async () => {
    if (f.requests.length === 1) { await model.promise; return answer("旧候选"); }
    return answer();
  });
  f.send(async () => { sending.resolve(); await send.promise; });
  const turn = await open(f.handle, message("leader"));
  await until(() => f.requests.length === 1);
  const member = { ...message("member", "按这条补充"), images: [picture()] };
  assert.equal((await turn.append(member)).status, "accepted");
  if (stage === "delivery") { model.resolve(); await sending.promise; }
  const interrupted = await f.admin.backup();
  const [immediate, delayed] = await Promise.all([open(f.handle, member), open(f.handle, member)]);
  for (const duplicate of [immediate, delayed]) {
    assert.equal(duplicate.id, turn.id);
    assert.equal(duplicate.sessionId, turn.sessionId);
    assert.equal(duplicate.duplicate, true);
  }
  assert.equal((await immediate.append(member)).status, "duplicate");
  assert.equal((await immediate.append(message("unrelated"))).status, "closed");
  for (const change of [{ sender: "other" }, { text: "不同正文" }, { images: [picture(true)] }])
    await rejects(() => open(f.handle, { ...member, ...change }), /内容不一致/);

  let settled = false;
  const waiting = immediate.result().finally(() => { settled = true; });
  model.resolve(); await sending.promise; await tick();
  assert.equal(settled, false, "the adapter has not confirmed delivery");
  const closing = stage === "delivery" ? f.channels.close() : undefined;
  send.resolve();
  const sent = await turn.result();
  await closing;
  assert.equal(sent.status, "sent");
  const expected = { ...sent, messageId: member.messageId, duplicate: true };
  assert.deepEqual(await waiting, expected);
  assert.deepEqual(await immediate.result(), expected);
  assert.deepEqual(await delayed.result(), expected);
  assert.equal(f.channels["inputTurns"].size, 0);
  assert.deepEqual(f.deliveries.map(row => row.replyTo), ["leader"]);
  assert.deepEqual((await f.memory.readSession(turn.sessionId)).filter(row => row.type === "message")
    .map(row => row.text), ["leader", member.text, "最终答案"]);

  // With the same receipts but no running turn, the host must still refuse replay.
  const fresh = await f.restart("interrupted");
  await fresh.admin.restore({ id: interrupted.id });
  const recovered = await (await open(fresh.handle, member)).result();
  assert.equal(recovered.status, "uncertain");
  assert.match(recovered.error!, stage === "generation" ? /生成被中断/ : /发送结果未确认/);
  assert.equal(recovered.deliveryId, sent.deliveryId);
  assert.equal(f.requests.length, 2);
  assert.equal(f.deliveries.length, 1);
});

test("an append winning the reservation race still resolves through its leader after completion", { timeout: 10000 }, async t => {
  const f = await fixture(t), model = f.gate(), read = deferred(), resume = f.gate();
  f.respond(async () => { await model.promise; return answer(); });
  const turn = await open(f.handle, message("leader"));
  await until(() => f.requests.length === 1);
  const member = message("member");
  const channelRoute = f.memory.channelRoute.bind(f.memory);
  let pause = true;
  f.memory.channelRoute = (async (key, update, selection) => {
    const result = await channelRoute(key, update, selection);
    if (pause && typeof selection === "object" && selection.leader && result === undefined) {
      pause = false; read.resolve(); await resume.promise;
    }
    return result;
  }) as Memory["channelRoute"];
  const opening = open(f.handle, member);
  await read.promise;
  assert.equal((await turn.append(member)).status, "accepted");
  model.resolve();
  const sent = await turn.result();
  assert.equal(sent.status, "sent");
  resume.resolve();
  const duplicate = await opening;
  assert.equal(duplicate.id, turn.id);
  assert.deepEqual(await duplicate.result(), { ...sent, messageId: member.messageId, duplicate: true });
  assert.equal(f.requests.length, 2);
  assert.equal(f.deliveries.length, 1);
  assert.equal(f.channels["inputTurns"].size, 0);
});

test("leader and member duplicates share one result and stay linked after a fresh memory/channel instance", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  f.respond(async () => { if (f.requests.length === 1) { entered.resolve(); await gate.promise; } return answer(); });
  const first = message("leader", "主请求"), second = message("member", "补充请求");
  const turn = await open(f.handle, first); await entered.promise;
  const duplicate = await open(f.handle, first);
  assert.equal(duplicate.id, turn.id); assert.equal(duplicate.duplicate, true);
  assert.equal((await turn.append(second)).status, "accepted");
  assert.equal((await turn.append(second)).status, "duplicate");
  const legacyFollower = f.handle.receive(first), memberFollower = f.handle.receive(second);
  gate.resolve();
  const result = await turn.result();
  for (const repeated of [await duplicate.result(), await legacyFollower, await memberFollower]) {
    assert.equal(repeated.status, "sent"); assert.equal(repeated.deliveryId, result.deliveryId); assert.equal(repeated.duplicate, true);
  }
  const before = f.requests.length;
  const restarted = await f.restart();
  for (const input of [first, second]) {
    const repeated = await open(restarted.handle, input);
    assert.equal(repeated.id, turn.id); assert.equal(repeated.duplicate, true);
    const reopened = await repeated.result(), received = await restarted.handle.receive(input);
    const retried = await restarted.handle.retry(input.peer, input.messageId);
    for (const value of [reopened, received, retried]) {
      assert.equal(value.deliveryId, result.deliveryId); assert.equal(value.messageId, input.messageId); assert.equal(value.duplicate, true);
    }
  }
  assert.equal(f.requests.length, before); assert.equal(f.deliveries.length, 1);
});

for (const scenario of ["normal", "cancel", "cancel after failed sent commit"]) test(`a queued retry cannot overwrite a confirmed reply (${scenario})`, { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  const leader = message("queued-leader");
  const failedCommit = scenario === "cancel after failed sent commit";
  if (failedCommit) {
    const mutate = f.memory.channelRoute.bind(f.memory);
    f.memory.channelRoute = ((key, update, selection) => mutate(key, async (route, sessions) => {
      const next = await update(route, sessions);
      if (next.route && Object.values<any>(next.route.receipts).some(({ receipt }) =>
        receipt.external_message_id === leader.messageId && receipt.status === "sent")) throw Error("synthetic sent commit failure");
      return next;
    }, selection)) as Memory["channelRoute"];
  }
  f.send(async row => {
    if (row.text === "barrier") { entered.resolve(); await gate.promise; }
  });
  const barrier = f.handle.send({ peer: leader.peer, messageId: "barrier", text: "barrier" });
  await entered.promise;
  // Observe admission to the real queue. Neither attempt can run until both are waiting.
  const admission = t.mock.method(f.channels as any, "deliver");
  const turn = await open(f.handle, leader);
  await until(() => admission.mock.callCount() === 1);
  const controller = new AbortController();
  const retry = f.handle.retry(leader.peer, leader.messageId, { signal: controller.signal });
  await until(() => admission.mock.callCount() === 2);
  if (scenario !== "normal") controller.abort();
  gate.resolve();
  await barrier;
  const [first, second] = await Promise.all([turn.result(), retry]);
  assert.equal(first.status, "sent");
  const restarted = await f.restart();
  const read = await restarted.handle.receive(leader);
  if (failedCommit) {
    assert.match(first.error!, /回执保存失败/);
    await assert.rejects(() => restarted.handle.retry(leader.peer, leader.messageId), /不能重放/);
    assert.equal(second.status, "uncertain");
    assert.equal(read.status, "uncertain");
    assert.equal(f.deliveries.filter(row => row.deliveryId === first.deliveryId).length, 1);
    assert.equal(f.requests.length, 1);
    return;
  }
  const last = await restarted.handle.retry(leader.peer, leader.messageId);
  assert.equal(f.requests.length, 1);
  assert.equal(f.deliveries.filter(row => row.deliveryId === first.deliveryId).length, 1);
  for (const result of [second, read, last]) {
    assert.equal(result.deliveryId, first.deliveryId);
    assert.equal(result.status, "sent");
    assert.equal(result.duplicate, true);
  }
  const rows = (await restarted.memory.readSession(turn.sessionId))
    .filter(row => row.type === "channel_receipt" && row.delivery_id === first.deliveryId);
  assert.deepEqual(rows.map(row => row.status), ["pending", "generated", "delivering", "sent"]);
});

test("retrying a member retries only its leader's failed delivery with the same delivery ID", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  f.respond(async () => { if (f.requests.length === 1) { entered.resolve(); await gate.promise; } return answer(); });
  f.send(async () => { throw Error("synthetic transport failure"); });
  const turn = await open(f.handle, message("retry-leader")); await entered.promise;
  await turn.append(message("retry-member")); gate.resolve();
  const failed = await turn.result();
  assert.equal(failed.status, "delivery_failed"); assert.equal(f.deliveries.length, 1);
  const count = f.requests.length, restarted = await f.restart();
  f.send(async () => {});
  const retried = await restarted.handle.retry("friend", "retry-member");
  assert.equal(retried.status, "sent"); assert.equal(retried.deliveryId, failed.deliveryId); assert.equal(retried.messageId, "retry-member");
  assert.equal(f.deliveries.length, 2); assert.equal(f.deliveries[1].replyTo, "retry-leader");
  assert.equal((await restarted.handle.retry("friend", "retry-leader")).duplicate, true);
  const confirmedMember = await restarted.handle.retry("friend", "retry-member");
  assert.equal(confirmedMember.duplicate, true); assert.equal(confirmedMember.messageId, "retry-member");
  assert.equal((await restarted.handle.receive(message("retry-member"))).duplicate, true);
  assert.equal(f.requests.length, count); assert.equal(f.deliveries.length, 2);
});

test("append validates sender, peer, message identity and text even when peers share the same session", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  await f.memory.saveSessionMeta("shared-input", {});
  await f.handle.bind("friend", "shared-input"); await f.handle.bind("other-peer", "shared-input");
  f.respond(async () => { if (f.requests.length === 1) { entered.resolve(); await gate.promise; } return answer(); });
  const turn = await open(f.handle, message("identity", "原始内容")); await entered.promise;
  await rejects(() => turn.append(message("cross-peer", "不能跨对象追加", "other-peer")), /同一|peer|对象/);
  await rejects(() => turn.append({ ...message("cross-sender"), sender: "someone-else" }), /同一|sender|发送者/);
  await rejects(() => turn.append(message("identity", "冒充同一消息")), /不一致|不同正文/);
  await rejects(() => open(f.handle, message("identity", "冒充初始输入")), /不一致/);
  await rejects(() => turn.append(message("oversized", "x".repeat(16001))), /16000|消息/);
  await rejects(() => turn.append(message("empty", "  ")), /消息|文本/);
  await rejects(() => turn.append({ ...message("forged"), origin: { plugin: "forged-owner" } } as any), /路由策略|来源|字段/);
  assert.equal((await turn.append(message("valid", "有效补充"))).status, "accepted");
  gate.resolve(); await turn.result();
  const rows = (await f.memory.readSession(turn.sessionId)).filter(row => row.type === "message" && row.role === "user");
  assert.deepEqual(rows.map(row => row.external_message_id), ["identity", "valid"]);
});

test("identical message IDs from separate peers bound to one session remain separate turns and deliveries", { timeout: 10000 }, async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  await f.memory.saveSessionMeta("two-peers", {});
  await f.handle.bind("friend", "two-peers"); await f.handle.bind("other-peer", "two-peers");
  f.respond(async () => { if (f.requests.length === 1) { entered.resolve(); await gate.promise; } return answer(); });
  const first = await open(f.handle, message("same-id", "同一文本")); await entered.promise;
  const second = await open(f.handle, message("same-id", "同一文本", "other-peer"));
  assert.notEqual(first.id, second.id); assert.equal(first.sessionId, second.sessionId);
  assert.equal(second.duplicate, undefined);
  assert.equal((await second.append(message("same-member", "第二个对象的补充", "other-peer"))).status, "accepted");
  await second.closeInput(); gate.resolve();
  const results = await Promise.all([first.result(), second.result()]);
  assert.ok(results.every(result => result.status === "sent")); assert.notEqual(results[0].deliveryId, results[1].deliveryId);
  assert.deepEqual(f.deliveries.map(delivery => [delivery.peer, delivery.replyTo]), [["friend", "same-id"], ["other-peer", "same-id"]]);
  assert.equal(f.requests.length, 2);
  const rows = (await f.memory.readSession("two-peers")).filter(row => row.type === "message" && row.role === "user");
  assert.deepEqual(rows.map(row => [row.peer, row.external_message_id]), [["friend", "same-id"], ["other-peer", "same-id"], ["other-peer", "same-member"]]);
});

test("accepted inputs have finite count and character budgets; rejected excess never enters history", { timeout: 15000 }, async t => {
  const f = await fixture(t), firstEntered = deferred(), firstGate = f.gate();
  f.respond(async () => { if (f.requests.length === 1) { firstEntered.resolve(); await firstGate.promise; } return answer(); });
  const counted = await open(f.handle, message("count-0")); await firstEntered.promise;
  for (let index = 1; index < 128; index++) assert.equal((await counted.append(message("count-" + index))).status, "accepted");
  assert.equal((await counted.append(message("count-overflow"))).status, "full");
  assert.equal((await counted.append(message("count-1"))).status, "duplicate");
  firstGate.resolve(); await counted.result();
  const countRows = (await f.memory.readSession(counted.sessionId)).filter(row => row.type === "message" && row.role === "user");
  assert.equal(countRows.length, 128); assert.equal(countRows.some(row => row.text === "count-overflow"), false);
  const charEntered = deferred(), charGate = f.gate(); let calls = 0;
  f.respond(async () => { if (++calls === 1) { charEntered.resolve(); await charGate.promise; } return answer(); });
  const chars = await open(f.handle, message("chars-0", "0".repeat(16000), "chars-peer")); await charEntered.promise;
  for (let index = 1; index < 8; index++) assert.equal((await chars.append(message("chars-" + index, String(index).repeat(16000), "chars-peer"))).status, "accepted");
  assert.equal((await chars.append(message("chars-overflow", "x", "chars-peer"))).status, "full");
  charGate.resolve(); await chars.result();
  const charRows = (await f.memory.readSession(chars.sessionId)).filter(row => row.type === "message" && row.role === "user");
  assert.equal(charRows.length, 8); assert.equal(charRows.reduce((total, row) => total + row.text.length, 0), 128000);
});

test("caller cancellation and adapter disposal reject additions and suppress late model tools and delivery", { timeout: 10000 }, async t => {
  const f = await fixture(t);
  for (const mode of ["signal", "dispose"] as const) {
    const entered = deferred(), gate = f.gate(), controller = new AbortController(); let requestSignal: AbortSignal | undefined;
    f.respond(async input => {
      requestSignal = input.signal; entered.resolve(); await gate.promise;
      return { text: "不能留下的候选", toolCalls: [{ id: "late", name: "first_action", arguments: "{}" }] };
    });
    const turn = await open(f.handle, message(mode), controller.signal); await entered.promise;
    const accepted = message(mode + "-accepted", "取消前已接纳");
    await turn.append(accepted);
    const repeated = await open(f.handle, accepted);
    if (mode === "signal") controller.abort(Error("synthetic cancel")); else f.handle.dispose();
    assert.equal(requestSignal!.aborted, true);
    assert.equal((await turn.append(message(mode + "-late"))).status, "cancelled");
    gate.resolve();
    assert.equal((await turn.result()).status, "generation_failed");
    assert.deepEqual(await repeated.result(), { ...await turn.result(), messageId: accepted.messageId, duplicate: true });
    assert.equal(f.channels["inputTurns"].size, 0);
    const rows = await f.memory.readSession(turn.sessionId);
    assert.equal(rows.some(row => row.type === "message" && row.role === "assistant"), false);
    assert.equal(JSON.stringify(rows).includes("不能留下的候选"), false);
    assert.ok(rows.some(row => row.type === "channel_receipt" && row.external_message_id === mode + "-accepted" && row.input_text === "取消前已接纳"),
      "cancellation must retain durable evidence of every accepted addition");
  }
  assert.equal(f.calls.length, 0); assert.equal(f.deliveries.length, 0);
  await rejects(() => open(f.handle, message("after-dispose")), /已停用/);
});

async function isolatedFixture(t: TestContext) {
  const root = await temporaryDirectory("whale-channel-turn-rpc-");
  let app: any;
  const gates: (() => void)[] = [];
  t.after(async () => { gates.forEach(release => release()); await app?.close(); });
  await mkdir(join(root, "config"));
  const plugin = join(root, "plugins", "turn-rpc"); await mkdir(plugin, { recursive: true });
  await writeFile(join(plugin, "plugin.yaml"), "id: turn-rpc\nname: Turn RPC fixture\ndescription: Isolated channel turn contract\nversion: 1.0.0\napiVersion: \"1\"\n");
  await writeFile(join(plugin, "index.ts"), `export function apply(ctx) {
    const turns = new Map(), deliveries = [];
    const channel = ctx.channels.register({ id: 'rpc-channel', account: 'fixture', persona: 'a', permission: 'full', receiveReplyReasoning: true,
      async send(message) { deliveries.push(message); } });
    ctx.tools.registerTransient({ name: 'rpc_temporary_read', description: 'Temporary fixture material', schema: {}, danger: 'safe',
      run: async () => ({ content: ${JSON.stringify(privateToolText)}, receipt: { action: 'read', count: 1 } }) });
    ctx.provide('turn-rpc', {
      pid: () => process.pid,
      supportsSenderProfile: () => channel.supportsSenderProfile === true,
      receive: message => channel.receive(message),
      async open(name, message, signal) {
        const turn = await channel.openTurn(message, { signal }); turns.set(name, turn);
        return { id: turn.id, sessionId: turn.sessionId, duplicate: turn.duplicate };
      },
      append: (name, message) => turns.get(name).append(message),
      close: name => turns.get(name).closeInput(),
      result: name => turns.get(name).result(),
      deliveries: () => deliveries,
    });
  }`);
  await writeFile(join(root, "a.md"), "隔离测试人格");
  await writeFile(join(root, "config", "config.json"), JSON.stringify({
    log: { level: "error" }, web: { port: 0 },
    providers: [{ id: "test", base_url: "https://unused.invalid/v1", api_key: "synthetic" }],
    models: [{ id: "chat", name: "Test", provider: "test", model: "test", type: "chat", context_window: 32000 }],
    model_bindings: { chat: "chat" }, personas: { a: { name: "A", file: "a.md", permission: "full" } },
    channels: { web: { persona: "a", permission: "full" } }, memory: { root: "memory", budget_tokens: 6000 },
  }));
  app = await boot(root);
  assert.equal(app.runtime.records.get("turn-rpc")?.status, "active");
  const api = app.runtime.services.get("turn-rpc").value;
  assert.notEqual(await api.pid(), process.pid, "fixture must execute through loadPath in a separate process");
  const requests: any[][] = [];
  let respond: (input: any) => any = () => answer();
  app.llm.chat = async (input: any) => { requests.push(structuredClone(input.messages)); return respond(input); };
  return { root, app, api, requests, respond: (fn: typeof respond) => { respond = fn; },
    gate: () => { const gate = deferred(); gates.push(gate.resolve); return gate; } };
}

test("an isolated installed plugin uses open, append, close and result through the real RPC lifecycle", { timeout: 15000 }, async t => {
  const f = await isolatedFixture(t), entered = deferred(), gate = f.gate();
  f.app.config.channel_reasoning_visible = true;
  f.respond(async () => {
    if (f.requests.length === 1) {
      entered.resolve(); await gate.promise;
      return { ...answer("RPC旧候选"), reasoning_content: "RPC_OLD_REASONING" };
    }
    return { ...answer("RPC最终回复"), reasoning_content: "RPC_FINAL_REASONING" };
  });
  const turn = await f.api.open("one", message("rpc-first", "RPC原始输入")); await entered.promise;
  assert.equal(typeof turn.id, "string"); assert.equal(typeof turn.sessionId, "string");
  assert.equal((await f.api.append("one", message("rpc-second", "RPC追加输入"))).status, "accepted");
  const repeated = await f.api.open("member", message("rpc-second", "RPC追加输入"));
  assert.equal(repeated.id, turn.id); assert.equal(repeated.duplicate, true);
  await f.api.close("one");
  assert.equal((await f.api.append("one", message("rpc-closed"))).status, "closed");
  gate.resolve();
  const result = await f.api.result("one");
  assert.equal(result.status, "sent"); assert.equal(result.text, "RPC最终回复");
  assert.deepEqual(await f.api.result("member"), { ...result, duplicate: true, messageId: "rpc-second" });
  assert.equal((await f.api.result("one")).deliveryId, result.deliveryId);
  assert.equal(f.requests.length, 2); assert.match(JSON.stringify(f.requests[1]), /RPC追加输入/);
  const delivered = await f.api.deliveries();
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].reasoning, "RPC_FINAL_REASONING");
  assert.equal(Object.hasOwn(result, "reasoning"), false);
  assert.doesNotMatch(await diskText(join(f.root, "memory")), /RPC_(?:OLD|FINAL)_REASONING/);
  const rows = (await f.app.memory.readSession(turn.sessionId)).filter((row: any) => row.type === "message");
  assert.deepEqual(rows.map((row: any) => row.text), ["RPC原始输入", "RPC追加输入", "RPC最终回复"]);
  assert.ok(rows.every((row: any) => row.origin.plugin === "turn-rpc"));
});

for (const entry of ["receive", "openTurn"]) {
  test(`an isolated channel omits final reasoning only for injected references via ${entry} without progress`, { timeout: 15000 }, async t => {
    const f = await isolatedFixture(t);
    f.app.config.channel_reasoning_visible = true;
    const marker = "SYNTHETIC_PRIVATE_REFERENCE";
    f.respond(({ messages }) => ({ ...answer(), reasoning_content: JSON.stringify(messages).includes(marker)
      ? `参考了${marker}` : "SYNTHETIC_ORDINARY_REASONING" }));
    for (const id of ["ordinary", "injected", "blank"]) {
      if (id === "injected") await f.app.runtime.load("reference", { name: "Reference" }, (ctx: Context) => {
        ctx.sessions.registerContextProvider!(({ text }) => text === "blank" ? "  \n " : marker);
      });
      if (entry === "openTurn") await f.api.open(id, message(id));
      const result = entry === "receive" ? await f.api.receive(message(id)) : await f.api.result(id);
      assert.equal(result.status, "sent");
      assert.equal(result.text, "最终答案");
      assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_/);
    }
    assert.deepEqual(f.requests.map(rows => JSON.stringify(rows).includes(marker)), [false, true, false]);
    assert.doesNotMatch(await diskText(join(f.root, "memory")), /SYNTHETIC_/);
    const delivered = await f.api.deliveries();
    assert.deepEqual(delivered.map((row: any) => row.text), ["最终答案", "最终答案", "最终答案"]);
    assert.equal(delivered[0].reasoning, "SYNTHETIC_ORDINARY_REASONING");
    assert.equal(delivered[2].reasoning, "SYNTHETIC_ORDINARY_REASONING");
    assert.doesNotMatch(JSON.stringify(delivered[1]), /SYNTHETIC_/);
    assert.equal(Object.hasOwn(delivered[1], "reasoning"), false);
  });
}

test("an isolated channel snapshots each sender profile once across receive, openTurn and append", { timeout: 15000 }, async t => {
  const f = await isolatedFixture(t);
  assert.equal(await f.api.supportsSenderProfile(), true);
  const first = message("first-profile", "第一条");
  const sameIdDifferentProfile = { ...first, senderProfile: { nickname: "重投时的昵称" } };
  const firstResult = await f.api.receive({ ...first, senderProfile: {
    nickname: " \u202e旧\u200b名\r\n称 ", remark: "🌙".repeat(70), sender: "伪造账号", permission: "伪造权限",
  } });
  assert.equal((await f.api.receive(sameIdDifferentProfile)).duplicate, true);

  const entered = deferred(), gate = f.gate();
  f.respond(async () => { entered.resolve(); await gate.promise; return answer(); });
  const start = message("group-profile", "轮内第一条");
  const turn = await f.api.open("turn", { ...start, senderProfile: { remark: "首条备注" } });
  await entered.promise;
  assert.equal((await f.api.open("duplicate", { ...start, senderProfile: { remark: "改名重开" } })).duplicate, true);
  const member = message("append-profile", "轮内第二条");
  assert.equal((await f.api.append("turn", { ...member, senderProfile: { nickname: "第二条昵称" } })).status, "accepted");
  assert.equal((await f.api.append("turn", { ...member, senderProfile: { nickname: "改名重投" } })).status, "duplicate");
  assert.equal((await f.api.append("turn", { ...message("blank-profile"), senderProfile: { remark: "\t\u202e", nickname: 123 } })).status, "accepted");
  await f.api.close("turn"); gate.resolve();
  assert.equal((await f.api.result("turn")).status, "sent");
  assert.equal((await f.api.receive({ ...member, senderProfile: { nickname: "完成后变更" } })).duplicate, true);
  assert.equal(firstResult.sessionId, turn.sessionId);
  assert.equal((await f.api.deliveries()).length, 2);
  assert.equal(f.requests.length, 3);

  const rows = await f.app.memory.readSession(turn.sessionId);
  const messages = rows.filter((row: any) => row.type === "message" && row.role === "user");
  assert.deepEqual(messages.map((row: any) => [row.text, row.sender, row.senderProfile]), [
    [first.text, "human", { nickname: "旧名 称", remark: "🌙".repeat(64) }],
    [start.text, "human", { remark: "首条备注" }], [member.text, "human", { nickname: "第二条昵称" }],
    ["blank-profile", "human", undefined],
  ]);
  const reservedMembers = rows.filter((row: any) => row.type === "channel_receipt" && row.group_message_id === start.messageId);
  assert.deepEqual(reservedMembers.map((row: any) => row.input_sender_profile), [{ nickname: "第二条昵称" }, undefined]);
  const stored = JSON.stringify(rows);
  for (const ignored of ["重投时的昵称", "伪造账号", "伪造权限", "改名重开", "改名重投", "完成后变更"]) assert.ok(!stored.includes(ignored));
});

test("a caller signal crosses the isolated plugin RPC boundary and cancels its open turn", { timeout: 15000 }, async t => {
  const f = await isolatedFixture(t), entered = deferred(), gate = f.gate(), controller = new AbortController();
  let modelSignal: AbortSignal | undefined;
  f.respond(async input => { modelSignal = input.signal; entered.resolve(); await gate.promise; return answer("RPC取消后的候选"); });
  const turn = await f.api.open("cancel", message("rpc-cancel"), controller.signal); await entered.promise;
  assert.equal((await f.api.append("cancel", message("rpc-before-cancel"))).status, "accepted");
  controller.abort(Error("RPC caller cancelled")); await until(() => modelSignal?.aborted === true);
  assert.equal((await f.api.append("cancel", message("rpc-after-cancel"))).status, "cancelled");
  gate.resolve();
  assert.equal((await f.api.result("cancel")).status, "generation_failed");
  assert.equal((await f.api.deliveries()).length, 0);
  const rows = await f.app.memory.readSession(turn.sessionId);
  assert.equal(rows.some((row: any) => row.type === "message" && row.role === "assistant"), false);
  assert.equal(JSON.stringify(rows).includes("RPC取消后的候选"), false);
  assert.equal(f.app.runtime.records.get("turn-rpc")?.status, "active");
});

test("an unfinished member receipt holds finalization; input after a transient tool remains ordinary history without retaining tool material", { timeout: 15000 }, async t => {
  const f = await isolatedFixture(t), modelEntered = deferred(), modelGate = f.gate(), writeEntered = deferred(), writeGate = f.gate();
  f.app.config.channel_reasoning_visible = true;
  f.respond(async () => {
    if (f.requests.length === 1) return { text: "", toolCalls: [{ id: "private-read", name: "rpc_temporary_read", arguments: "{}" }] };
    if (f.requests.length === 2) { modelEntered.resolve(); await modelGate.promise; return answer("写入完成前的旧候选"); }
    return { ...answer("已按补充完成"), reasoning_content: "SYNTHETIC_AFTER_PRIVATE_READ" };
  });
  const turn = await f.api.open("persist", message("persist-leader", "请读取临时资料")); await modelEntered.promise;
  assert.match(JSON.stringify(f.requests[1]), new RegExp(privateToolText), "temporary material must actually reach the model for this privacy test");
  const appendEvent = f.app.memory.appendEvent.bind(f.app.memory);
  f.app.memory.appendEvent = async (row: any) => {
    if (row.type === "channel_receipt" && row.external_message_id === "persist-member") {
      writeEntered.resolve(); await writeGate.promise;
    }
    return appendEvent(row);
  };
  const append = f.api.append("persist", message("persist-member", "用户刚刚补充的真实要求")); await writeEntered.promise;
  let settled = false;
  const result = f.api.result("persist").then((value: any) => { settled = true; return value; });
  modelGate.resolve();
  await until(async () => (await f.app.memoryEngine.state(turn.sessionId)).usage.chat.requests === 2); await tick();
  assert.equal(settled, false); assert.equal(f.requests.length, 2); assert.equal((await f.api.deliveries()).length, 0);
  assert.equal((await f.app.memory.readSession(turn.sessionId)).some((row: any) => row.type === "message" && row.role === "assistant"), false);
  writeGate.resolve(); assert.equal((await append).status, "accepted");
  assert.equal((await result).status, "sent"); assert.equal(f.requests.length, 3);
  assert.match(JSON.stringify(f.requests[2]), /用户刚刚补充的真实要求/);
  const rows = await f.app.memory.readSession(turn.sessionId), humans = rows.filter((row: any) => row.type === "message" && row.role === "user");
  assert.deepEqual(humans.map((row: any) => row.text), ["请读取临时资料", "用户刚刚补充的真实要求"]);
  assert.ok(humans.every((row: any) => !row.transient && row.origin.plugin === "turn-rpc"));
  assert.deepEqual(rows.filter((row: any) => row.type === "message" && row.role === "assistant").map((row: any) => row.text), ["已按补充完成"]);
  assert.equal((await f.api.deliveries()).length, 1);
  assert.equal(Object.hasOwn((await f.api.deliveries())[0], "reasoning"), false);
  const next = await f.api.open("next", message("next-private-check", "继续按刚才的要求")); await f.api.result("next");
  assert.equal(next.sessionId, turn.sessionId);
  assert.equal(JSON.stringify(f.requests.at(-1)).includes(privateToolText), false);
  assert.match(JSON.stringify(f.requests.at(-1)), /用户刚刚补充的真实要求/);
  await f.app.runtime.events.drain();
  for (const name of ["memory", "logs"]) {
    const stored = await diskText(join(f.root, name));
    assert.equal(stored.includes(privateToolText), false, name + " must not retain temporary tool material");
    assert.equal(stored.includes("写入完成前的旧候选"), false, name + " must not retain a discarded candidate");
  }
});

test("failed member persistence cancels the whole turn and cannot confirm duplicate appends or deliver its stale candidate", { timeout: 10000 }, async t => {
  const f = await fixture(t), modelEntered = deferred(), modelGate = f.gate(), writeEntered = deferred(), writeGate = f.gate();
  f.respond(async () => { modelEntered.resolve(); await modelGate.promise; return answer("持久化失败时的旧候选"); });
  const turn = await open(f.handle, message("failed-write-leader")); await modelEntered.promise;
  const appendEvent = f.memory.appendEvent.bind(f.memory);
  f.memory.appendEvent = async (row: any) => {
    if (row.type === "channel_receipt" && row.external_message_id === "failed-write-member") {
      writeEntered.resolve(); await writeGate.promise; throw Error("synthetic member receipt failure");
    }
    return appendEvent(row);
  };
  const member = message("failed-write-member", "尚未确认写入的补充");
  const append = assert.rejects(turn.append(member), /synthetic member receipt failure/); await writeEntered.promise;
  const duplicate = assert.rejects(turn.append(member), /synthetic member receipt failure/);
  modelGate.resolve();
  await until(async () => (await f.engine.state(turn.sessionId)).usage.chat.requests === 1); await tick();
  assert.equal(f.deliveries.length, 0);
  writeGate.resolve(); await Promise.all([append, duplicate]);
  assert.equal((await turn.result()).status, "generation_failed");
  assert.equal((await turn.append(message("after-write-failure"))).status, "cancelled");
  const replay = await f.handle.receive(member);
  assert.equal(replay.status, "generation_failed"); assert.equal(replay.duplicate, true);
  assert.equal(f.requests.length, 1); assert.equal(f.deliveries.length, 0);
  const rows = await f.memory.readSession(turn.sessionId);
  assert.equal(rows.some(row => row.type === "message" && row.role === "assistant"), false);
  assert.equal(JSON.stringify(rows).includes("持久化失败时的旧候选"), false);
  assert.equal(f.sessions.locks.size, 0); assert.equal(f.sessions.channelOperations.size, 0);
});

test("a member history write failure fails the whole channel turn without delivering its stale reply", async t => {
  const f = await fixture(t), entered = deferred(), gate = f.gate();
  f.respond(async () => { entered.resolve(); await gate.promise; return answer("old answer"); });
  const turn = await open(f.handle, message("leader")); await entered.promise;
  const member = message("member", "correction");
  const save = f.memory.appendEvent.bind(f.memory);
  let failed = false;
  f.memory.appendEvent = async (row: any) => {
    if (!failed && row.type === "message" && row.external_message_id === "member") {
      failed = true;
      throw Error("synthetic member history write failure");
    }
    return save(row);
  };
  const append = () => turn.append(member).then(result => result.status, (error: Error) => error.message);
  const first = await append(), duplicate = await append();
  gate.resolve();
  const result = await turn.result(), replay = await f.handle.receive(member);
  assert.equal(failed, true);
  assert.deepEqual({ first, duplicate, result: result.status, replay: replay.status, sends: f.deliveries.length }, {
    first: "accepted", duplicate: "duplicate", result: "generation_failed", replay: "generation_failed", sends: 0,
  });
  const rows = await f.memory.readSession(turn.sessionId);
  assert.ok(rows.some(row => row.type === "channel_receipt" && row.external_message_id === "member" && row.input_text === "correction"));
  assert.ok(!rows.some(row => row.role === "assistant"));
});
