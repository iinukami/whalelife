/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Channels } from "../core/channels.ts";
import { ExecutionArchive } from "../core/execution-archive.ts";
import { Logger } from "../core/logger.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import type { ModelConfig } from "../core/model-config.ts";
import type { ChannelProgressEvent, ChannelProgressUpdate, ChatMessage, ChatReply, OutgoingMessage } from "../core/plugin-api.ts";
import { pluginServices } from "../core/plugin-services.ts";
import { Runtime } from "../core/runtime.ts";
import { Sessions } from "../core/session.ts";
import { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

type Stream = {
  messages: ChatMessage[];
  onChunk(text: string): void;
  onReasoning?(text: string, replace?: boolean): void;
};

// Count calls inside the installed plugin. Counting model callbacks or host-side
// flushes alone would miss a bridge sending separate RPCs for every fragment.
const adapter = `export function apply(ctx) {
  const turns = new Map(), batches = new Map(), deliveries = [];
  let reads = 0;
  const channel = ctx.channels.register({
    id: "stream", account: "local", persona: "a", permission: "full", receiveReplyReasoning: true,
    async send(message) { deliveries.push(message); }
  });
  ctx.tools.registerTransient({ name: "progress_read", description: "test read", danger: "safe",
    schema: { ref: { type: "string" } },
    async run({ ref }) { reads++; return { content: "PRIVATE_TOOL_BODY_" + ref, receipt: null }; } });
  const message = messageId => ({ messageId, sender: "person", peer: "friend", text: messageId });
  function observe(key) {
    const calls = [];
    batches.set(key, calls);
    return { includeReasoning: true, async onProgress(events) {
      calls.push(events);
      if (key === "held") await new Promise(() => {});
      if (key === "broken") throw Error("PRIVATE_OBSERVER_ERROR");
    } };
  }
  ctx.provide("progress-test", {
    supported: () => channel.supportsProgress,
    supportsStatus: () => channel.supportsProgressStatus,
    reads: () => reads,
    receiveStatus: key => channel.receive(message(key), {
      ...observe("legacy-" + key), onProgressWithStatus: observe(key).onProgress,
    }),
    async openStatus(key) {
      const turn = await channel.openTurn(message(key), {
        includeReasoning: true, onProgressWithStatus: observe(key).onProgress,
      });
      turns.set(key, turn);
    },
    async open(key) {
      const turn = await channel.openTurn(message("leader"), observe(key));
      turns.set(key, turn);
      return { sessionId: turn.sessionId, duplicate: turn.duplicate };
    },
    append: () => turns.get("first").append(message("followup")),
    result: key => turns.get(key).result(),
    receive: key => channel.receive(message(key), observe(key)),
    batches: key => batches.get(key),
    deliveries: () => deliveries,
  });
}`;

async function fixture(t: TestContext, chat: (input: Stream, request: number) => Promise<ChatReply>, callTimeoutMs?: number) {
  const root = await temporaryDirectory("whale-channel-progress-rpc-");
  const logger = new Logger(join(root, "logs"), { level: "warn" });
  const runtime = new Runtime(root, logger, { callTimeoutMs }), tools = new Tools(logger);
  const memory = new Memory(join(root, "memory"), logger);
  const config = {
    channel_reasoning_visible: true,
    providers: [{ id: "demo", model: "mock", base_url: "https://unused.invalid/v1", context_window: 32000 }],
    personas: { a: { name: "甲", file: "a.md", provider: "demo" } },
    channels: { web: { persona: "a" } }, memory: { budget_tokens: 6000 },
  };
  const requests: ChatMessage[][] = [];
  const llm = { chat(input: Stream) {
    requests.push(structuredClone(input.messages));
    return chat(input, requests.length);
  } };
  const executionArchive = new ExecutionArchive(join(root, "logs", "executions"), logger);
  const sessions = new Sessions(root, config, { memory, memoryEngine: new MemoryEngine(memory), logger, tools, llm, executionArchive });
  const channels = new Channels(memory, sessions, config);
  t.after(async () => {
    runtime.beginClose();
    await Promise.all([runtime.bus.stop(), channels.close(), sessions.close()]);
  });
  const replies: unknown[] = [];
  memory.onChange = (name, row) => { if (name === "channel/reply") replies.push(row); };
  await memory.init();
  await writeFile(join(root, "a.md"), "隔离测试人格");
  await runtime.builtin("tools", tools);
  await runtime.builtin("channels", channels);
  await runtime.bus.start();
  const plugin = join(root, "plugins", "progress-test");
  await mkdir(plugin, { recursive: true });
  await writeFile(join(plugin, "plugin.yaml"), "id: progress-test\nname: Progress\ndescription: RPC fixture\nversion: 1.0.0\n");
  await writeFile(join(plugin, "index.ts"), adapter);
  const loaded = await runtime.loadPath("progress-test");
  assert.equal(loaded.status, "active", loaded.error);
  assert.ok(loaded.execution.pid && loaded.execution.pid !== process.pid);
  const api = runtime.services.get("progress-test").value;
  assert.equal(await api.supported(), true);
  const waitFor = <Event extends ChannelProgressUpdate = ChannelProgressEvent>(
    key: string, done: (events: Event[]) => boolean,
  ) => t.waitFor(async () => {
    const batches: Event[][] = await api.batches(key);
    assert.ok(batches.every(batch => Array.isArray(batch) && batch.length > 0));
    assert.ok(done(batches.flat()), "progress did not reach " + key);
    return batches;
  }, { timeout: 5000 });
  const checkPrivate = async (pattern: RegExp) => {
    assert.doesNotMatch(JSON.stringify(replies), pattern);
    for (const name of ["memory", "logs"]) {
      const dir = join(root, name);
      for (const item of await readdir(dir, { recursive: true, withFileTypes: true })) {
        if (item.isFile()) assert.doesNotMatch(await readFile(join(item.parentPath, item.name), "utf8"), pattern);
      }
    }
  };
  return { api, requests, memory, replies, waitFor, checkPrivate, runtime, sessions };
}

const completed = (events: ChannelProgressEvent[]) => events.at(-1)?.type === "end";
const chunks = (events: ChannelProgressEvent[]) => events.filter(e => e.type === "chunk").map(e => e.text).join("");

test("openTurn batches dense progress live in the originating process callback and resets a discarded reply", { timeout: 20000 }, async t => {
  const fragments = Array.from({ length: 2048 }, (_, i) => String.fromCodePoint(0x4e00 + i));
  fragments[0] = "PRIVATE_DRAFT";
  const draft = fragments.join("");
  let resume!: () => void;
  const pause = new Promise<void>(resolve => { resume = resolve; });
  t.after(() => resume());
  const f = await fixture(t, async (input, request) => {
    if (request === 1) {
      input.onReasoning?.("PRIVATE_THINKING");
      fragments.forEach(piece => input.onChunk(piece));
      await pause;
      return { text: draft, reasoning_content: "PRIVATE_THINKING", toolCalls: [] };
    }
    input.onChunk("已按补充完成");
    return { text: "已按补充完成", toolCalls: [] };
  });
  const { sessionId } = await f.api.open("first");
  const live = await f.waitFor("first", events => chunks(events) === draft);
  t.diagnostic(`Live RPC callbacks for ${fragments.length} text fragments plus reasoning: ${live.length}`);
  assert.ok(live.length < fragments.length / 32, "expected substantially fewer IPC calls than text fragments");
  assert.deepEqual(live.flat()[0], { type: "reasoning", round: 1, text: "PRIVATE_THINKING" });
  assert.deepEqual(await f.api.deliveries(), []);
  assert.equal((await f.api.open("duplicate")).duplicate, true);
  assert.equal((await f.api.append()).status, "accepted");
  resume();
  const result = await f.api.result("first");
  assert.equal(result.status, "sent", result.error);
  assert.equal((await f.api.result("duplicate")).deliveryId, result.deliveryId);
  assert.deepEqual(await f.api.batches("duplicate"), []);
  const events = (await f.waitFor("first", completed)).flat();
  const reset = events.findIndex(e => e.type === "reset");
  assert.equal(chunks(events.slice(0, reset)), draft);
  assert.ok(events.slice(1, reset).every(e => e.type === "chunk" && e.round === 1));
  assert.deepEqual(events.slice(reset), [
    { type: "reset" }, { type: "chunk", round: 2, text: "已按补充完成" }, { type: "end", status: "completed" },
  ]);
  assert.deepEqual((await f.api.deliveries()).map((m: OutgoingMessage) => m.text), ["已按补充完成"]);
  assert.equal(f.requests.length, 2);
  assert.match(JSON.stringify(f.requests[1]), /followup/);
  const rows = await f.memory.readSession(sessionId);
  assert.deepEqual(rows.filter(row => row.type === "message").map(row => row.text), ["leader", "followup", "已按补充完成"]);
  assert.equal(f.replies.length, 1);
  const privateText = /PRIVATE_DRAFT|PRIVATE_THINKING/;
  assert.doesNotMatch(JSON.stringify([result, f.requests[1], await f.api.deliveries()]), privateText);
  await f.checkPrivate(privateText);
});

test("receive refreshes repeatedly while coalescing fragments across event loop turns", { timeout: 20000 }, async t => {
  const fragments = Array.from({ length: 2560 }, (_, i) => String.fromCodePoint(0x4e00 + i));
  const text = fragments.join("");
  let elapsed = 0, live: ChannelProgressEvent[][] = [];
  const f = await fixture(t, async input => {
    const start = performance.now();
    for (let i = 0; i < fragments.length; i += 64) {
      for (const part of fragments.slice(i, i + 64)) input.onChunk(part);
      await delay(15);
    }
    elapsed = performance.now() - start;
    live = await f.api.batches("continuous");
    return { text, toolCalls: [] };
  });
  const result = await f.api.receive("continuous");
  assert.equal(result.status, "sent", result.error);
  const batches = await f.waitFor("continuous", completed);
  t.diagnostic(`${fragments.length} fragments over ${elapsed.toFixed(1)} ms, ${live.length} live RPC callbacks, ${batches.length} including completion`);
  assert.ok(live.length >= 2, "the plugin must refresh repeatedly before the model returns");
  assert.ok(live.every(batch => batch.length && batch.every(event => event.type === "chunk" && event.round === 1)));
  // Allow timer jitter around 80 ms and an immediate final flush.
  assert.ok(batches.length <= Math.ceil(elapsed / 60) + 1, "too many progress RPCs for the measured stream duration");
  assert.equal(chunks(batches.flat()), text);
  assert.deepEqual(batches.flat().at(-1), { type: "end", status: "completed" });
  assert.deepEqual((await f.api.deliveries()).map((m: OutgoingMessage) => m.text), [text]);
});

test("receive gives the isolated adapter tool status but no temporary material or extra history", { timeout: 20000 }, async t => {
  const f = await fixture(t, async (input, request) => {
    if (request === 1) return { text: "", toolCalls: [{
      id: "PRIVATE_TOOL_ID", name: "progress_read", arguments: JSON.stringify({ ref: "PRIVATE_TOOL_ARG" }),
    }] };
    const text = request === 2 ? "已核对" : "后续回答";
    input.onChunk(text);
    return { text, toolCalls: [] };
  });
  const result = await f.api.receive("read");
  assert.equal(result.status, "sent", result.error);
  assert.match(JSON.stringify(f.requests[1]), /PRIVATE_TOOL_BODY_PRIVATE_TOOL_ARG/);
  const events = (await f.waitFor("read", completed)).flat();
  assert.deepEqual(events.map(e => e.type), ["tool", "tool", "end"]);
  const steps = events.filter(e => e.type === "tool");
  assert.deepEqual(steps.map(e => [e.name, e.status]), [["progress_read", "started"], ["progress_read", "completed"]]);
  assert.ok(steps[0].stepId && steps[0].stepId === steps[1].stepId);
  assert.equal((await f.api.receive("next")).status, "sent");
  assert.equal(f.requests.length, 3);
  assert.match(JSON.stringify(f.requests[2]), /已核对/);
  const deliveries: OutgoingMessage[] = await f.api.deliveries();
  assert.deepEqual(deliveries.map(m => m.text), ["已核对", "后续回答"]);
  assert.doesNotMatch(JSON.stringify([events, result, f.requests[2], deliveries]), /PRIVATE_TOOL_/);
  await f.checkPrivate(/PRIVATE_TOOL_/);
});

test("receive opts into one final-only notice and timed steps instead of the legacy RPC callback", { timeout: 20000 }, async t => {
  const f = await fixture(t, async (input, request) => {
    if (request === 1) return { text: "", toolCalls: [
      { id: "PRIVATE_TOOL_ID", name: "progress_read", arguments: JSON.stringify({ ref: "PRIVATE_TOOL_ARG" }) },
      { id: "PRIVATE_TOOL_ID_2", name: "PRIVATE_UNKNOWN", arguments: "{}" },
    ] };
    input.onReasoning?.("PRIVATE_THINKING");
    input.onChunk("已核对");
    return { text: "已核对", reasoning_content: "PRIVATE_THINKING", toolCalls: [] };
  });
  assert.equal(await f.api.supportsStatus(), true);
  const result = await f.api.receiveStatus("timed");
  assert.equal(result.status, "sent", result.error);
  const events = (await f.waitFor<ChannelProgressUpdate>("timed", rows => rows.at(-1)?.type === "end")).flat();
  assert.deepEqual(await f.api.batches("legacy-timed"), []);
  assert.deepEqual(events.slice(4), [
    { type: "preview", mode: "final_only", round: 2 }, { type: "end", status: "completed" },
  ]);
  const steps = events.filter(e => e.type === "tool");
  assert.deepEqual(steps.map(e => e.status), ["started", "completed", "started", "failed"]);
  assert.equal(steps[0].name, "progress_read");
  for (const i of [0, 2]) {
    const { name, stepId } = steps[i], { status, durationMs } = steps[i + 1];
    assert.ok(stepId && typeof durationMs === "number" && Number.isInteger(durationMs) && durationMs >= 0);
    const step = { type: "tool", name, stepId, round: 1 };
    assert.deepEqual(steps[i], { ...step, status: "started" });
    assert.deepEqual(steps[i + 1], { ...step, status, durationMs });
  }
  assert.equal(await f.api.reads(), 1);
  assert.equal(f.requests.length, 2);
  assert.match(JSON.stringify(f.requests[1]), /PRIVATE_TOOL_BODY_PRIVATE_TOOL_ARG/);
  const deliveries: OutgoingMessage[] = await f.api.deliveries();
  assert.deepEqual(deliveries.map(m => [m.text, m.reasoning]), [["已核对", undefined]]);
  assert.doesNotMatch(JSON.stringify([events, result, deliveries]), /PRIVATE_|progress-test/);
  await f.checkPrivate(/PRIVATE_TOOL_|PRIVATE_THINKING/);
});

test("openTurn reports final-only live for a separate plugin's reference and restores ordinary previews next turn", { timeout: 20000 }, async t => {
  let resume!: () => void;
  const pause = new Promise<void>(resolve => { resume = resolve; });
  t.after(() => resume());
  const f = await fixture(t, async (input, request) => {
    const reasoning = request === 1 ? "PRIVATE_REFERENCE_THINKING" : "普通思考";
    const text = request === 1 ? "已查阅" : "普通回答";
    input.onReasoning?.(reasoning);
    input.onChunk(text);
    if (request === 1) await pause;
    return { text, reasoning_content: reasoning, toolCalls: [] };
  });
  const services = pluginServices(f.sessions.config, {} as ModelConfig, f.sessions, f.memory);
  await f.runtime.builtin("sessions", services.sessions);
  const dir = join(f.runtime.root, "plugins", "reference-source");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "plugin.yaml"), "id: reference-source\nname: Reference\ndescription: RPC fixture\nversion: 1.0.0\n");
  await writeFile(join(dir, "index.ts"), `export function apply(ctx) {
    ctx.sessions.registerContextProvider(({ text }) => text === "lookup" ? "PRIVATE_MATERIAL" : null);
  }`);
  const loaded = await f.runtime.loadPath("reference-source");
  assert.equal(loaded.status, "active", loaded.error);
  assert.ok(loaded.execution.pid && loaded.execution.pid !== process.pid);
  await f.api.openStatus("lookup");
  const live = await f.waitFor<ChannelProgressUpdate>("lookup", rows => rows.some(e => e.type === "preview"));
  const notice = { type: "preview", mode: "final_only", round: 1 };
  assert.deepEqual(live.flat(), [notice]);
  assert.match(JSON.stringify(f.requests[0]), /PRIVATE_MATERIAL/);
  assert.deepEqual(await f.api.deliveries(), []);
  resume();
  const result = await f.api.result("lookup");
  assert.equal(result.status, "sent", result.error);
  const end = { type: "end", status: "completed" };
  const events = (await f.waitFor<ChannelProgressUpdate>("lookup", rows => rows.at(-1)?.type === "end")).flat();
  assert.deepEqual(events, [notice, end]);
  assert.equal((await f.api.result("lookup")).deliveryId, result.deliveryId);
  await f.api.openStatus("plain");
  assert.equal((await f.api.result("plain")).status, "sent");
  const ordinary = (await f.waitFor<ChannelProgressUpdate>("plain", rows => rows.at(-1)?.type === "end")).flat();
  assert.deepEqual(ordinary, [
    { type: "reasoning", round: 1, text: "普通思考" }, { type: "chunk", round: 1, text: "普通回答" }, end,
  ]);
  assert.equal(f.requests.length, 2);
  const deliveries: OutgoingMessage[] = await f.api.deliveries();
  assert.deepEqual(deliveries.map(m => [m.replyTo, m.text, m.reasoning]), [
    ["lookup", "已查阅", undefined], ["plain", "普通回答", "普通思考"],
  ]);
  assert.doesNotMatch(JSON.stringify([events, result, f.requests[1], deliveries]), /PRIVATE_|reference-source/);
  await f.checkPrivate(/PRIVATE_/);
});

test("a pending or rejected progress callback never blocks delivery or the next turn", { timeout: 20000 }, async t => {
  const callTimeoutMs = 2000;
  let resume!: () => void;
  const pause = new Promise<void>(resolve => { resume = resolve; });
  t.after(() => resume());
  const f = await fixture(t, async (input, request) => {
    input.onChunk("开头");
    if (request === 1) await pause;
    input.onChunk("结尾");
    return { text: "开头结尾", toolCalls: [] };
  }, callTimeoutMs);
  const first = f.api.receive("held");
  await f.waitFor("held", events => chunks(events) === "开头");
  resume();
  assert.equal((await first).status, "sent");
  assert.equal((await f.api.receive("broken")).status, "sent");
  await f.waitFor("broken", events => events.length > 0);
  // Waiting only for delivery would miss a leaked callback RPC that faults
  // the healthy channel later, once its normal call deadline expires.
  await delay(callTimeoutMs + 150);
  assert.equal(f.runtime.records.get("progress-test")?.status, "active");
  assert.equal((await f.api.receive("normal")).status, "sent");
  const events = (await f.waitFor("normal", completed)).flat();
  assert.equal(chunks(events), "开头结尾");
  assert.equal((await f.api.batches("held")).length, 1, "only one callback may be in flight");
  assert.deepEqual((await f.api.deliveries()).map((m: OutgoingMessage) => m.replyTo), ["held", "broken", "normal"]);
  assert.equal(f.requests.length, 3);
  await f.checkPrivate(/PRIVATE_OBSERVER_ERROR/);
});
