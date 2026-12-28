/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Channels } from "../core/channels.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { personaIdentity } from "../core/persona.ts";
import { Runtime } from "../core/runtime.ts";
import { Sessions } from "../core/session.ts";
import { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

test("an isolated adapter keeps Web tool attribution only for live direct and delegated calls", { timeout: 20000 }, async t => {
  const root = await temporaryDirectory("whale-channel-rpc-");
  const logger: any = { info() {}, debug() {}, warn() {}, log() {}, error() {} };
  const runtime = new Runtime(root, logger), tools = new Tools(logger);
  const memory = new Memory(join(root, "memory"), logger);
  const config = {
    providers: [{ id: "demo", model: "mock", base_url: "https://unused.invalid/v1" }],
    personas: { a: { name: "甲", file: "a.md", provider: "demo" }, b: { name: "乙", file: "b.md" } },
    channels: { web: { persona: "a", permission: "full" } }, memory: { budget_tokens: 6000 },
  };
  let requests = 0;
  const llm = { chat: async () => {
    if (++requests === 1) return {
      text: "", toolCalls: ["send_direct", "send_delegated"].map(name => ({ id: name, name, arguments: "{}" })),
    };
    // Both tool calls have returned, but the same Web turn is still running.
    assert.equal((await courier.finishBackground()).status, "sent");
    return { text: "已完成", toolCalls: [] };
  } };
  const sessions = new Sessions(root, config, { logger, tools, llm, memory, memoryEngine: new MemoryEngine(memory) });
  const channels = new Channels(memory, sessions, config);
  t.after(async () => {
    runtime.beginClose();
    await Promise.all([runtime.bus.stop(), channels.close(), sessions.close()]);
  });
  await memory.init();
  await writeFile(join(root, "a.md"), "网页人格");
  await writeFile(join(root, "b.md"), "渠道人格");
  await runtime.builtin("tools", tools);
  await runtime.builtin("channels", channels);
  await runtime.bus.start();
  const load = async (id: string, source: string, depends: string[] = []) => {
    const dir = join(root, "plugins", id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "plugin.yaml"), JSON.stringify({ id, name: id, version: "1.0.0", description: "RPC fixture", depends }));
    await writeFile(join(dir, "index.ts"), source);
    const loaded = await runtime.loadPath(id);
    assert.equal(loaded.status, "active", loaded.error);
    assert.ok(loaded.execution.pid && loaded.execution.pid !== process.pid);
  };
  await load("adapter", `export function apply(ctx) {
    const entered = Promise.withResolvers(), release = Promise.withResolvers(), sent = [];
    const background = Promise.withResolvers(), afterService = Promise.withResolvers(), afterTool = Promise.withResolvers();
    let pending, scheduled, detached;
    const channel = ctx.channels.register({ id: "mock", account: "local", persona: "b",
      async send(message) { sent.push(message.text); } });
    const send = text => channel.send({ peer: "friend", messageId: text, text });
    ctx.on("plugin:adapter:notice", () => send("event"));
    ctx.provide("courier", { bind: id => channel.bind("friend", id), send, sent: () => sent,
      finishBackground() { background.resolve(); return pending; },
      schedule() { scheduled = afterService.promise.then(() => send("after-service")); },
      finishScheduled() { afterService.resolve(); return scheduled; },
      startDetached() { return detached = afterTool.promise.then(() => send("detached")); },
      finishDetached() { afterTool.resolve(); return detached; },
      entered: () => entered.promise, release: () => release.resolve() });
    ctx.tools.register({ name: "send_direct", description: "direct", danger: "safe", schema: {},
      async run() {
        pending = background.promise.then(() => send("delayed"));
        ctx.emit("plugin:adapter:notice", {});
        entered.resolve(true);
        await release.promise;
        return send("direct");
      } });
  }`);
  await load("delegate", `export function apply(ctx) {
    const courier = ctx.get("courier");
    ctx.tools.register({ name: "send_delegated", description: "delegated", danger: "safe", schema: {},
      async run() {
        courier.schedule();
        // The service returned, but its calling tool hasn't.
        await courier.finishScheduled();
        const result = await courier.send("delegated");
        void courier.startDetached();
        return result;
      } });
  }`, ["courier"]);

  const id = await sessions.current(), courier = runtime.services.get("courier").value;
  await courier.bind(id);
  // This service is still pending when its parent tool returns. Trigger its send
  // while the host is recording the result, before tools.call() settles.
  tools.observe = async event => {
    if (event.name === "send_delegated") await courier.finishDetached();
  };
  const a = await personaIdentity(root, config, "a"), b = await personaIdentity(root, config, "b");
  const web = channels.web(id, "请代发", () => {});
  // Same adapter, session, peer and send function. Only the calling task differs.
  try {
    assert.equal(await Promise.race([courier.entered(), web]), true, "tool did not run");
    await runtime.events.drain();
    assert.equal((await courier.send("independent")).status, "sent");
  } finally {
    await courier.release();
    await web;
  }
  assert.equal(requests, 2);
  const expected = [["event", b], ["independent", b], ["direct", a], ["after-service", b],
    ["delegated", a], ["detached", b], ["delayed", b]];
  assert.deepEqual(await courier.sent(), expected.map(([text]) => text));
  const rows = await memory.readSession(id);
  const identity = ({ persona_id, persona_name, persona_revision }: any) => ({ persona_id, persona_name, persona_revision });
  assert.deepEqual(rows.filter(row => row.type === "message" && row.delivery_id)
    .map(row => [row.text, identity(row)]), expected);
  assert.deepEqual(rows.filter(row => row.type === "channel_receipt" && row.status === "sent")
    .map(row => [row.external_message_id, identity(row.conversation)]), expected);
});
