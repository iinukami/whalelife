/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Channels } from "../core/channels.ts";
import { Logger } from "../core/logger.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { Runtime } from "../core/runtime.ts";
import { Sessions } from "../core/session.ts";
import { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

// The tool and the adapter live in different workers. Only the adapter can
// acknowledge a platform delivery, and only on the originating call chain.
const adapter = `export function apply(ctx) {
  const deliveries = [], progress = [], confirmations = [];
  const releaseLate = Promise.withResolvers();
  const channel = ctx.channels.register({
    id: "mock", account: "local", persona: "a", permission: "full",
    async send(message) { deliveries.push(message.text); },
  });
  const message = id => ({ messageId: id, sender: "friend", peer: "friend", text: id });
  let calls = 0, late;
  ctx.provide("courier", {
    async open() {
      const turn = await channel.openTurn(message("voice"), {
        allowedTools: ["say"],
        async onProgress(events) { progress.push(...events); },
      });
      return turn.result();
    },
    receive: id => channel.receive(message(id)),
    retry: () => channel.retry("friend", "voice"),
    async speak(sessionId, peer) {
      calls++;
      const receipt = { sessionId, peer, toolName: "say", deliveryId: "external-" + calls,
        status: "sent", confirmed: true, duplicate: false };
      if (calls === 1) {
        late = releaseLate.promise.then(() => channel.confirmToolReply({ ...receipt, deliveryId: "late" }));
        confirmations.push(await channel.confirmToolReply({ ...receipt, historyText: "已确认的语音原话" }));
      } else {
        // An old service callback runs during the next live call to the same
        // tool, account and peer. Its confirmation must not finish this turn.
        releaseLate.resolve();
        confirmations.push(await late);
      }
      // A successful-looking tool result alone is never a delivery proof.
      return receipt;
    },
    snapshot: () => ({ calls, confirmations, deliveries, progress }),
  });
}`;

const speaker = `export function apply(ctx) {
  const courier = ctx.get("courier");
  ctx.tools.register({ name: "say", description: "test voice", danger: "safe", schema: {},
    async run(args, session) { return courier.speak(session.id, session.peer); } });
}`;

test("an adapter confirms a live cross-worker tool reply once, never from an expired service invocation",
  { timeout: 25000 }, async t => {
    const root = await temporaryDirectory("whale-tool-reply-rpc-");
    const logger = new Logger(join(root, "logs"), { level: "warn" });
    const runtime = new Runtime(root, logger), tools = new Tools(logger);
    const memory = new Memory(join(root, "memory"), logger);
    const config = {
      providers: [{ id: "demo", model: "mock", base_url: "https://unused.invalid/v1", context_window: 32000 }],
      personas: { a: { name: "甲", file: "a.md", provider: "demo" } },
      channels: { web: { persona: "a" } }, memory: { budget_tokens: 6000 },
    };
    let requests = 0;
    const llm = { chat: async () => {
      if (++requests <= 2) return {
        text: "", toolCalls: [{ id: "say-" + requests, name: "say", arguments: "{}" }],
      };
      return { text: "正常文字回复", toolCalls: [] };
    } };
    const sessions = new Sessions(root, config, { logger, tools, llm, memory, memoryEngine: new MemoryEngine(memory) });
    const channels = new Channels(memory, sessions, config);
    t.after(async () => {
      runtime.beginClose();
      await Promise.all([runtime.bus.stop(), channels.close(), sessions.close()]);
    });
    await memory.init();
    await writeFile(join(root, "a.md"), "隔离测试人格");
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
      return loaded.execution.pid;
    };
    const adapterPid = await load("adapter", adapter);
    assert.notEqual(await load("speaker", speaker, ["courier"]), adapterPid);
    const api = runtime.services.get("courier").value;
    const first = await api.open();
    assert.equal(first.status, "sent", first.error);
    assert.equal(first.toolDeliveryId, "external-1");
    assert.equal(first.text, undefined, "the transcript must not be returned as another text delivery");
    assert.equal(requests, 1);
    await t.waitFor(async () => {
      assert.deepEqual((await api.snapshot()).progress.at(-1), { type: "end", status: "completed" });
    }, { timeout: 5000 });
    for (const duplicate of [await api.receive("voice"), await api.retry()]) {
      assert.equal(duplicate.status, "sent");
      assert.equal(duplicate.duplicate, true);
      assert.equal(duplicate.deliveryId, first.deliveryId);
      assert.equal(duplicate.toolDeliveryId, first.toolDeliveryId);
      assert.equal(duplicate.text, undefined);
    }
    assert.equal(requests, 1);
    const second = await api.receive("next");
    assert.equal(second.status, "sent", second.error);
    assert.equal(second.toolDeliveryId, undefined);
    assert.equal(requests, 3);
    const state = await api.snapshot();
    assert.equal(state.calls, 2);
    assert.deepEqual(state.confirmations, [true, false]);
    assert.deepEqual(state.deliveries, ["正常文字回复"]);
    const rows = await memory.readSession(first.sessionId);
    assert.deepEqual(rows.filter(row => row.type === "message").map(row => [row.role, row.text]), [
      ["user", "voice"], ["assistant", "已确认的语音原话"], ["user", "next"], ["assistant", "正常文字回复"],
    ]);
  });
