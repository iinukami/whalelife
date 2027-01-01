/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Channels, type ChannelAdapter } from "../core/channels.ts";
import { Logger } from "../core/logger.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { Runtime } from "../core/runtime.ts";
import { Sessions } from "../core/session.ts";
import { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const input = (messageId: string, peer = "group") => ({ messageId, sender: "user", peer, text: messageId });
const answer = (...names: string[]) => ({
  text: names.length ? "" : "已完成",
  toolCalls: names.map((name, index) => ({ id: "call_" + index, name, arguments: "{}" })),
  usage: { prompt_tokens: 80, completion_tokens: 10 },
});
const reject = (fn: () => unknown) => assert.rejects(Promise.resolve().then(fn), /工具名单无效|不能指定路由策略/);

async function fixture(t: TestContext) {
  const root = await temporaryDirectory("whale-channel-tools-");
  const logger = new Logger(join(root, "logs"), { level: "error" });
  const tools = new Tools(logger, { outside: "full", disabled: "off" });
  const memory = new Memory(join(root, "memory"), logger);
  const config: any = {
    providers: [{ id: "model", protocol: "openai-compatible", model: "mock", base_url: "https://unused.invalid/v1", context_window: 64000 }],
    personas: { p: { name: "甲", file: "p.md", provider: "model" } },
    channels: { web: { persona: "p", permission: "full", allowedTools: [] } },
    memory: { budget_tokens: 6000 },
  };
  const offered: string[][] = [], calls: string[] = [], delivered: string[] = [];
  const responses: (() => ReturnType<typeof answer> | Promise<ReturnType<typeof answer>>)[] = [];
  const llm = { async chat(request: any) {
    offered.push(request.tools.map((tool: any) => tool.function.name));
    return responses.shift()?.() ?? answer();
  } };
  const sessions = new Sessions(root, config, { logger, tools, memory, memoryEngine: new MemoryEngine(memory), llm });
  const channels = new Channels(memory, sessions, config);
  const runtime = new Runtime(root, logger);
  t.after(async () => {
    runtime.beginClose();
    await Promise.all([runtime.bus.stop(), channels.close(), sessions.close()]);
  });
  await memory.init();
  await writeFile(join(root, "p.md"), "测试人格");
  const tool = (name: string, danger = "safe") => tools.register({ name, description: name, schema: {}, danger,
    run() { calls.push(name); return "ok"; } });
  const removeRead = tool("read");
  tool("search"); tool("outside"); tool("disabled"); tool("requires_approval", "ask");
  const register = (options: Partial<ChannelAdapter> = {}) => channels.register({
    id: "sample", account: "bot", persona: "p", permission: "ask",
    async send(message) { delivered.push(message.text); }, ...options,
  }, "probe");
  return { root, tools, channels, sessions, runtime, calls, delivered, register, offered, responses, tool, removeRead, config };
}

test("channel, account, registration and input form a ceiling, including for legacy adapters, without affecting Web", async t => {
  const f = await fixture(t);
  const limits = { allowedTools: ["read", "search", "disabled"], accounts: { bot: { allowedTools: ["read", "disabled", "outside"] } } };
  f.config.channels.sample = limits;
  const old = f.register();
  assert.equal(old.supportsToolAllowlist, true);
  await old.receive(input("legacy"));
  assert.deepEqual(f.offered.at(-1), ["read", "disabled"]);
  old.dispose();
  const ceiling = ["read", "search", "outside"];
  const channel = f.register({ allowedTools: ceiling });
  ceiling.push("disabled");
  const request = ["read", "read", "missing", "search", "outside"];
  const pending = channel.receive(input("private"), { allowedTools: request });
  request.length = 0;
  limits.allowedTools.length = 0;
  const sent = await pending;
  assert.equal(sent.status, "sent");
  assert.deepEqual(f.offered.at(-1), ["read"]);
  await channel.receive(input("empty-config"));
  assert.deepEqual(f.offered.at(-1), []);
  limits.allowedTools = ["read", "search", "disabled"];
  await channel.receive(input("registration"));
  assert.deepEqual(f.offered.at(-1), ["read"]);
  await channel.receive(input("empty-options"), { allowedTools: [] });
  assert.deepEqual(f.offered.at(-1), []);
  await channel.receive(input("no-match"), { allowedTools: ["missing", "outside"] });
  assert.deepEqual(f.offered.at(-1), []);
  await f.channels.web(sent.sessionId, "网页消息", () => {});
  assert.deepEqual(f.offered.at(-1), ["read", "search", "outside", "disabled", "requires_approval"]);
  limits.accounts.bot.allowedTools = [];
  await channel.receive(input("empty-account"));
  assert.deepEqual(f.offered.at(-1), []);
  const other = f.register({ account: "second" });
  await other.receive(input("second"));
  assert.deepEqual(f.offered.at(-1), ["read", "search", "disabled"]);
});

test("adding just an account tool list preserves the channel persona and off permission", async t => {
  const f = await fixture(t);
  f.config.personas.p.permission = "full";
  f.config.channels.sample = { persona: "p", permission: "off" };
  const old = f.register({ persona: undefined, permission: undefined });
  await old.receive(input("before"));
  assert.deepEqual(f.offered.at(-1), []);
  f.config.channels.sample.accounts = { bot: { allowedTools: ["read"] } };
  await old.receive(input("after"));
  assert.deepEqual(f.offered.at(-1), []);
  old.dispose();
  const named = f.register({ permission: undefined });
  await named.receive(input("named"));
  assert.deepEqual(f.offered.at(-1), []);
  f.config.channels.sample.accounts.bot = { persona: "p", permission: "ask", allowedTools: ["read"] };
  await named.receive(input("explicit"));
  assert.deepEqual(f.offered.at(-1), ["read"]);
});

test("invalid tool policies never widen a turn, message data cannot set them, delivery-only retries remain possible", async t => {
  const f = await fixture(t);
  const invalid: any[] = [null, "read", false, ["read", 1], [" "], ["*"], ["a\nb"], Array(1), ["a".repeat(129)], Array(129).fill("read")];
  for (const allowedTools of invalid) await reject(() => f.register({ allowedTools }));
  let offline = true;
  const channel = f.register({ async send() { if (offline) throw Error("offline"); } });
  for (const allowedTools of invalid) {
    await reject(() => channel.receive(input("bad"), { allowedTools }));
    await reject(() => channel.openTurn!(input("bad"), { allowedTools }));
  }
  await reject(() => channel.receive({ ...input("bad"), allowedTools: ["outside"] } as any));
  f.config.channels.sample = { allowedTools: null };
  await reject(() => channel.receive(input("bad")));
  f.config.channels.sample = { accounts: { bot: { allowedTools: "read" } } };
  await reject(() => channel.openTurn!(input("bad")));
  assert.equal(f.offered.length, 0);
  f.config.channels.sample = {};
  assert.equal((await channel.receive(input("bad"))).status, "delivery_failed");
  assert.equal(f.offered[0].length, 5);
  f.config.channels.sample = { allowedTools: false };
  offline = false;
  assert.equal((await channel.retry("group", "bad")).status, "sent");
  assert.equal(f.offered.length, 1);
});

test("model calls must be both in scope and permitted, even when tools change after generation starts", async t => {
  const f = await fixture(t);
  const channel = f.register({ allowedTools: ["read", "disabled", "requires_approval", "later"] });
  f.responses.push(() => answer("outside", "read", "disabled", "requires_approval"));
  assert.equal((await channel.receive(input("normal"))).status, "sent");
  assert.deepEqual(f.offered, Array(2).fill(["read", "disabled", "requires_approval"]));
  assert.deepEqual(f.calls, ["read"]);
  f.responses.push(() => { f.removeRead(); f.tool("read"); f.tool("later"); return answer("read", "later"); });
  assert.equal((await channel.receive(input("reload"))).status, "sent");
  assert.deepEqual(f.offered.at(-1), ["disabled", "requires_approval"]);
  assert.deepEqual(f.calls, ["read"]);
  const off = f.register({ account: "off", permission: "off", allowedTools: ["outside"] });
  f.responses.push(() => answer("outside"));
  assert.equal((await off.receive(input("off"))).status, "sent");
  assert.deepEqual(f.offered.at(-1), []);
  assert.deepEqual(f.calls, ["read"]);
  f.responses.push(() => answer("read", "outside"));
  assert.equal((await channel.receive(input("empty"), { allowedTools: [] })).status, "sent");
  assert.deepEqual(f.calls, ["read"]);
  assert.equal(f.delivered.length, 4);
});

test("appended messages and duplicates keep the leader's frozen tool set and unrelated turns can run normally", async t => {
  const f = await fixture(t);
  const channel = f.register();
  let resume!: () => void;
  const waiting = new Promise<void>(resolve => { resume = resolve; });
  f.responses.push(async () => { await waiting; return answer(); });
  const allowedTools = ["read"];
  const turn = await channel.openTurn!(input("leader"), { allowedTools });
  try {
    allowedTools.push("outside");
    await t.waitFor(() => assert.equal(f.offered.length, 1));
    const duplicate = await channel.openTurn!(input("leader"), { allowedTools: ["outside"] });
    assert.ok(duplicate.duplicate);
    await reject(() => turn.append({ ...input("followup"), allowedTools: ["outside"] } as any));
    assert.equal((await duplicate.append(input("followup"))).status, "accepted");
    await channel.receive(input("private", "friend"), { allowedTools: ["search"] });
    f.responses.push(() => answer("outside", "read"));
  } finally { resume(); }
  assert.equal((await turn.result()).status, "sent");
  assert.deepEqual(f.offered, [["read"], ["search"], ["read"], ["read"]]);
  assert.deepEqual(f.calls, ["read"]);
  assert.equal(f.delivered.length, 2);
});

test("channel context estimates and deferred diary planning use the same restricted tool definitions", async t => {
  const f = await fixture(t);
  f.config.models = [{ id: "chat", name: "Chat", provider: "model", model: "mock", type: "chat", enabled: true,
    context_window: 16000, parameters: { max_tokens: 512 } }];
  f.config.model_bindings = { chat: "chat" };
  f.config.memory.diary_enabled = true;
  f.config.channels.sample = { allowedTools: ["read", "search"] };
  const channel = f.register({ allowedTools: ["read", "outside"] });
  const { sessionId } = await channel.receive(input("start"));
  const estimate = await channel.context("group");
  f.tools.register({ name: "large", description: "大工具".repeat(800), schema: {}, run() {} });
  const restricted = await channel.context("group");
  const web = await f.sessions.contextStatus(sessionId);
  assert.ok(Math.abs(estimate.context_estimate.input_tokens - restricted.context_estimate.input_tokens) < 50);
  assert.ok(web.context_estimate.input_tokens > restricted.context_estimate.input_tokens + 500);
  const jobs: any[] = [];
  f.sessions.diaries.start = (_id, job) => { jobs.push(job); };
  f.responses.push(() => ({ ...answer(), usage: { prompt_tokens: 13500, completion_tokens: 10 } }));
  const delivered = await channel.receive({ ...input("next"), text: "风".repeat(5300) }, { allowedTools: ["read", "search", "outside"] });
  assert.equal(delivered.status, "sent");
  assert.deepEqual(jobs.map(job => job.allowedTools), [["read"]]);
});

test("the installed channel RPC preserves both progress modes and limits nested calls for this turn only", async t => {
  const f = await fixture(t);
  await f.runtime.builtin("tools", f.tools);
  await f.runtime.builtin("channels", f.channels);
  await f.runtime.bus.start();
  const path = join(f.root, "plugins", "probe");
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "plugin.yaml"), "id: probe\nname: Test\ndescription: Synthetic\nversion: 1.0.0\n");
  await writeFile(join(path, "index.ts"), `export function apply(ctx) {
    const channel = ctx.channels.register({ id: "sample", account: "rpc", persona: "p", permission: "ask",
      allowedTools: ["delegate", "read", "search", "requires_approval"], async describeImages() { return "demo"; }, async send() {} });
    let captured;
    const results = [];
    ctx.tools.register({ name: "delegate", description: "delegate", schema: {}, danger: "safe",
      async run(args, session) {
        captured = session;
        const partial = { id: session.id, permission: "full" };
        for (const [name, scope] of [["read", session], ["outside", session], ["search", partial], ["requires_approval", partial]])
          results.push((await ctx.tools.call(name, {}, scope)).ok);
        return "done";
      } });
    const message = messageId => ({ messageId, sender: "user", peer: "friend", text: messageId });
    ctx.provide("probe", {
      supports: () => channel.supportsToolAllowlist,
      receive: () => channel.receive(message("first"), { allowedTools: ["read", "delegate", "outside", "requires_approval"], onProgress() {} }),
      async open() {
        const turn = await channel.openTurn(message("second"), { allowedTools: ["read", "outside"], onProgressWithStatus() {} });
        return turn.result();
      },
      stale: () => ctx.tools.call("read", {}, captured),
      results: () => results,
    });
  }`);
  const plugin = await f.runtime.loadPath("probe");
  assert.equal(plugin.status, "active", plugin.error);
  assert.ok(plugin.execution.pid && plugin.execution.pid !== process.pid);
  const rpc = f.runtime.services.get("probe").value;
  assert.equal(await rpc.supports(), true);
  f.responses.push(() => answer("delegate", "outside"));
  assert.equal((await rpc.receive()).status, "sent");
  assert.deepEqual(f.offered[0], ["read", "requires_approval", "delegate"]);
  assert.deepEqual(await rpc.results(), [true, false, false, false]);
  assert.equal((await rpc.stale()).ok, false);
  assert.equal((await rpc.open()).status, "sent");
  assert.deepEqual(f.offered.at(-1), ["read"]);
  assert.deepEqual(f.calls, ["read"]);
});
