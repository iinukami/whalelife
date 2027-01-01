/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Channels } from "../core/channels.ts";
import { Logger } from "../core/logger.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import type { ChannelToolReply, OutgoingMessage } from "../core/plugin-api.ts";
import { Sessions } from "../core/session.ts";
import { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const input = (messageId: string) => ({ messageId, sender: "friend", peer: "friend", text: messageId });
const receipt: ChannelToolReply = { sessionId: "room", peer: "friend", toolName: "speak", deliveryId: "voice-19",
  status: "sent", confirmed: true, duplicate: false, historyText: "明天见" };
const answer = (...names: string[]) => ({ text: names.length ? "" : "还有一件事",
  toolCalls: names.map((name, index) => ({ id: "tool-" + index, name, arguments: "{}" })) });

async function fixture(t: TestContext) {
  const root = await temporaryDirectory("whale-reply-proof-");
  const logger = new Logger(join(root, "logs"), { level: "warn" });
  const config = {
    providers: [{ id: "mock", model: "demo", base_url: "https://unused.invalid/v1", context_window: 32000 }],
    personas: { a: { name: "甲", file: "a.md", provider: "mock", permission: "full" } },
    channels: { web: { persona: "a", permission: "full" } }, memory: { budget_tokens: 6000 },
  };
  const requests: any[] = [], sent: OutgoingMessage[] = [], tools = new Tools(logger);
  const fail = { transport: false };
  const responses: any[] = [answer("speak")];
  const llm = { chat: async (request: any) => {
    requests.push(structuredClone(request.messages));
    return responses.shift() ?? answer();
  } };
  await writeFile(join(root, "a.md"), "合成人格");
  const start = async () => {
    const memory = new Memory(join(root, "memory"), logger);
    const sessions = new Sessions(root, config, { logger, memory, tools, llm, memoryEngine: new MemoryEngine(memory) });
    const channels = new Channels(memory, sessions, config);
    t.after(async () => { await Promise.all([channels.close(), sessions.close()]); });
    await memory.init();
    const register = (account: string) => channels.register({
      id: "test", account, persona: "a", permission: "full",
      async send(message) {
        sent.push(message);
        if (fail.transport) throw Error("offline");
      },
    }, "adapter");
    return { memory, sessions, channels, register, handle: register("bot") };
  };
  const active = await start();
  await active.memory.saveSessionMeta("room", {});
  await active.handle.bind("friend", "room");
  const tool = (run: () => unknown, transient = false, name = "speak") => {
    const spec = { name, owner: "speaker", schema: {}, description: name, danger: "safe", run };
    return transient ? tools.registerTransient(spec) : tools.register(spec);
  };
  return { ...active, start, responses, requests, sent, tool, fail };
}

test("a confirmed tool reply is not replayed after restart or retry and keeps the original conversation", async t => {
  const f = await fixture(t);
  const confirmations: boolean[] = [];
  f.tool(async () => {
    confirmations.push(await f.handle.confirmToolReply!(receipt), await f.handle.confirmToolReply!(receipt));
    return { status: "sent" };
  });
  const first = await f.handle.receive(input("hello"));
  assert.deepEqual(confirmations, [true, false]);
  assert.equal(first.status, "sent", first.error);
  assert.equal(first.toolDeliveryId, receipt.deliveryId);
  assert.equal(first.text, undefined);
  await f.channels.close();
  await f.sessions.close();
  const next = await f.start();
  assert.deepEqual(await next.handle.receive(input("hello")), { ...first, duplicate: true });
  assert.deepEqual(await next.handle.retry("friend", "hello"), { ...first, duplicate: true });
  assert.equal(f.requests.length, 1);
  assert.deepEqual(f.sent, []);
  assert.deepEqual((await next.memory.readSession("room")).filter(row => row.type === "message")
    .map(row => [row.role, row.text, row.persona_id]), [["user", "hello", "a"], ["assistant", "明天见", "a"]]);
  await next.handle.receive(input("next"));
  assert.equal(f.sent.length, 1);
  assert.match(JSON.stringify(f.requests[1]), /明天见/);
});

test("out-of-band, misaddressed, duplicate, incomplete and forged result confirmations never suppress text", async t => {
  const f = await fixture(t);
  const other = f.register("another");
  const results: boolean[] = [await f.handle.confirmToolReply!(receipt)];
  f.tool(async () => {
    results.push(await other.confirmToolReply!(receipt));
    for (const patch of [{ peer: "elsewhere" }, { sessionId: "other" }, { toolName: "else" },
      { status: "uncertain" }, { confirmed: false }, { duplicate: true }, { duplicate: undefined },
      { deliveryId: "" }, { deliveryId: "bad\n" }, { historyText: " " }, { historyText: "a".repeat(32001) }])
      results.push(await f.handle.confirmToolReply!({ ...receipt, ...patch } as ChannelToolReply));
    return { ...receipt, toolDeliveryId: receipt.deliveryId };
  });
  const reply = await f.handle.receive(input("declined"));
  assert.equal(results.length, 13);
  assert.ok(results.every(v => v === false));
  assert.equal(reply.status, "sent", reply.error);
  assert.equal(reply.toolDeliveryId, undefined);
  assert.deepEqual(f.sent.map(m => m.text), ["还有一件事"]);
});

function gate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { resolve, promise };
}

test("an addition accepted after acknowledgement still reaches the model and receives one ordinary reply", { timeout: 10000 }, async t => {
  const f = await fixture(t);
  const started = gate<boolean>(), release = gate<void>();
  t.after(() => release.resolve());
  f.tool(async () => {
    started.resolve(await f.handle.confirmToolReply!(receipt));
    await release.promise;
    return "done";
  });
  const group = await f.handle.openTurn!(input("first"));
  try {
    assert.equal(await started.promise, true);
    assert.equal((await group.append(input("再补充一个问题"))).status, "accepted");
  } finally { release.resolve(); }
  const response = await group.result();
  assert.equal(response.status, "sent", response.error);
  assert.equal(response.toolDeliveryId, undefined);
  assert.match(JSON.stringify(f.requests[1]), /再补充一个问题/);
  assert.deepEqual(f.sent.map(m => m.text), ["还有一件事"]);
  assert.equal((await f.handle.receive(input("再补充一个问题"))).duplicate, true);
  assert.equal(f.requests.length, 2);
});

test("failed and batched tools leave delivery and manual retry intact", async t => {
  const f = await fixture(t);
  const accepted: boolean[] = [];
  f.tool(async () => {
    accepted.push(await f.handle.confirmToolReply!(receipt));
    if (accepted.length === 1) throw Error("tool failed");
    return "delivered";
  });
  f.tool(() => "lookup", false, "lookup");
  f.fail.transport = true;
  assert.equal((await f.handle.receive(input("failure"))).status, "delivery_failed");
  f.fail.transport = false;
  assert.equal((await f.handle.retry("friend", "failure")).status, "sent");
  f.responses.push(answer("speak", "lookup"));
  assert.equal((await f.handle.receive(input("multiple"))).status, "sent");
  assert.deepEqual(accepted, [true, false]);
  assert.equal(f.requests.length, 4);
  assert.deepEqual(f.sent.map(m => m.text), ["还有一件事", "还有一件事", "还有一件事"]);
});

test("plugin references protect the transcript even without a progress callback", async t => {
  const f = await fixture(t);
  const text = "SYNTHETIC_PLUGIN_REFERENCE";
  t.after(f.sessions.contextProviders.register("probe", new AbortController().signal, () => text));
  f.tool(async () => {
    await f.handle.confirmToolReply!({ ...receipt, historyText: text });
    return "sent";
  });
  const result = await f.handle.receive(input("with-reference"));
  assert.equal(result.toolDeliveryId, receipt.deliveryId);
  assert.match(JSON.stringify(f.requests[0]), /SYNTHETIC_PLUGIN_REFERENCE/);
  assert.equal(f.sent.length, 0);
  const rows = await f.memory.readSession("room");
  assert.equal(rows.find(row => row.role === "assistant")?.text, "[已通过渠道工具回复]");
  assert.doesNotMatch(JSON.stringify([rows, result]), /SYNTHETIC_PLUGIN_REFERENCE/);
});

for (const mode of ["receive", "openTurn"]) for (const stage of ["tool", "assistant"]) {
  test(mode + " preserves confirmed delivery when writing the " + stage + " record fails", async t => {
    const f = await fixture(t);
    const save = f.memory.appendEvent.bind(f.memory);
    let failures = 0;
    t.mock.method(f.memory, "appendEvent", async (event: any, ...args: any[]) => {
      if (stage === "tool" ? event.type === "tool" : event.type === "message" && event.role === "assistant") {
        failures++;
        throw Error("PRIVATE_STORAGE_ERROR");
      }
      return save(event, ...args);
    });
    let calls = 0;
    f.tool(async () => {
      calls++;
      await f.handle.confirmToolReply!(receipt);
      return "sent";
    });
    const message = input("history-error");
    const first = mode === "receive" ? await f.handle.receive(message) : await (await f.handle.openTurn!(message)).result();
    assert.equal(failures, 1);
    assert.equal(first.status, "sent");
    assert.equal(first.toolDeliveryId, receipt.deliveryId);
    assert.equal(first.text, undefined);
    assert.match(first.error ?? "", /勿重复发送/);
    assert.doesNotMatch(JSON.stringify(first), /PRIVATE_STORAGE_ERROR|明天见/);
    assert.deepEqual(await f.handle.retry("friend", message.messageId), { ...first, duplicate: true });
    assert.deepEqual(await f.handle.receive(message), { ...first, duplicate: true });
    await f.channels.close();
    await f.sessions.close();
    const next = await f.start();
    assert.deepEqual(await next.handle.receive(message), { ...first, duplicate: true });
    assert.deepEqual(await next.handle.retry("friend", message.messageId), { ...first, duplicate: true });
    assert.equal(calls, 1);
    assert.equal(f.requests.length, 1);
    assert.equal(f.sent.length, 0);
    assert.equal((await next.handle.receive(input("after-error"))).status, "sent");
    assert.deepEqual(f.sent.map(m => m.text), ["还有一件事"]);
  });
}

test("a failed tool record cannot claim an unanswered addition as delivered", { timeout: 10000 }, async t => {
  const f = await fixture(t);
  const writing = gate<void>(), release = gate<void>();
  t.after(() => release.resolve());
  const save = f.memory.appendEvent.bind(f.memory);
  t.mock.method(f.memory, "appendEvent", async (event: any, ...args: any[]) => {
    if (event.type !== "tool") return save(event, ...args);
    writing.resolve();
    await release.promise;
    throw Error("tool record unavailable");
  });
  let confirmed = false;
  f.tool(async () => {
    confirmed = await f.handle.confirmToolReply!(receipt);
    return "sent";
  });
  const group = await f.handle.openTurn!(input("first"));
  const added = input("second");
  try {
    await writing.promise;
    assert.equal(confirmed, true);
    assert.equal((await group.append(added)).status, "accepted");
  } finally { release.resolve(); }
  const result = await group.result();
  assert.equal(result.status, "generation_failed");
  assert.equal(result.toolDeliveryId, undefined);
  const duplicate = await f.handle.receive(added);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.status, result.status);
  assert.equal(duplicate.toolDeliveryId, undefined);
  await assert.rejects(f.handle.retry("friend", added.messageId), /不能重放/);
  assert.equal(f.requests.length, 1);
  assert.equal(f.sent.length, 0);
});

test("a local receipt archive error after delivery cannot cause an extra send or a tool replay", async t => {
  const f = await fixture(t);
  const save = f.memory.appendEvent.bind(f.memory);
  t.mock.method(f.memory, "appendEvent", async (event: any, ...args: any[]) => {
    if (event.type === "channel_receipt" && event.status === "sent") throw Error("write failure");
    return save(event, ...args);
  });
  let calls = 0;
  f.tool(async () => {
    calls++;
    await f.handle.confirmToolReply!(receipt);
    return "sent";
  });
  const result = await f.handle.receive(input("archive-error"));
  assert.equal(result.status, "sent");
  assert.match(result.error ?? "", /勿重复发送/);
  assert.equal((await f.handle.receive(input("archive-error"))).duplicate, true);
  assert.equal((await f.handle.retry("friend", "archive-error")).toolDeliveryId, receipt.deliveryId);
  assert.equal(calls, 1);
  assert.equal(f.sent.length, 0);
});

test("private material cannot escape through a confirmed transcript or a repeated receipt", async t => {
  const f = await fixture(t);
  const secret = "TEMPORARY_SYNTHETIC_SECRET";
  f.tool(async () => {
    await f.handle.confirmToolReply!({ ...receipt, historyText: secret });
    return { content: secret, receipt: { delivered: true } };
  }, true);
  const result = await f.handle.receive(input("private"));
  assert.equal(result.toolDeliveryId, receipt.deliveryId);
  assert.equal(f.sent.length, 0);
  const rows = await f.memory.readSession("room");
  assert.doesNotMatch(JSON.stringify([result, rows, await f.handle.retry("friend", "private")]), /TEMPORARY_SYNTHETIC_SECRET/);
  assert.equal(rows.find(row => row.role === "assistant")?.text, "[已通过渠道工具回复]");
});
