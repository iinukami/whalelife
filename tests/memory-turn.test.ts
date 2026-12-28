/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdir, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { outgoingMessage } from "../core/channel-history.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { registerMemoryTools } from "../core/memory-tools.ts";
import { Sessions } from "../core/session.ts";
import { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const call = (id: string, name: string, args: object) => ({ id, name, arguments: JSON.stringify(args) });
const result = (request: any, id: string) =>
  JSON.parse(request.messages.find((m: any) => m.role === "tool" && m.tool_call_id === id).content);

async function fixture(t: TestContext) {
  const root = await temporaryDirectory("whale-memory-turn-");
  const logger: any = { info() {}, warn() {}, error() {} };
  const memory = new Memory(join(root, "memory"), logger);
  const engine = new MemoryEngine(memory);
  const tools = new Tools(logger);
  const config = {
    providers: [{ id: "local", model: "chat", base_url: "https://offline.invalid/v1" }],
    personas: {
      a: { name: "甲", file: "a.md", provider: "local", permission: "full" },
      b: { name: "乙", file: "b.md", provider: "local", permission: "full" },
    },
    channels: { web: { persona: "a", permission: "full" } },
    memory: { diary_enabled: false },
  };
  const steps: ((request: any) => any)[] = [];
  const llm = { chat: async (request: any) => {
    const toolCalls = await steps.shift()?.(request) ?? [];
    return { text: toolCalls.length ? "" : "收到", toolCalls };
  } };
  const sessions = new Sessions(root, config, { memory, memoryEngine: engine, tools, llm, logger });
  t.after(async () => { await sessions.close(); await memory.queue; });
  t.after(registerMemoryTools(tools, engine));
  await memory.init();
  await writeFile(join(root, "a.md"), "我是甲。");
  await writeFile(join(root, "b.md"), "我是乙。");
  await memory.saveSessionMeta("one", {});
  const chat = async (text: string) => {
    await sessions.chat("one", text, () => {});
    assert.equal(steps.length, 0);
  };
  return { root, memory, engine, config, sessions, steps, chat, tools };
}

test("a turn reuses unchanged months only for its own recall, re-reading the month with the new message", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 20) });
  const { memory, sessions, steps, chat } = await fixture(t);
  const dir = join(memory.sessionDir("one"), "episodes");
  await mkdir(dir, { recursive: true });
  const old = join(dir, "2000-01.jsonl");
  const row = { type: "message", session: "one", role: "user", id: "old", ts: "2000-01-01T01:00:00Z", text: "跨月原文" };
  await writeFile(old, JSON.stringify(row) + "\n");
  await memory.appendEvent({ ...row, id: "recent", text: "最近消息" });
  const reusable = (await fs.lstat(old, { bigint: true })).ino !== 0n;
  const reads: string[] = [];
  const read = fs.readFile;
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  t.mock.method(fs, "readFile", async (file: string, options: any) => {
    if (String(file).endsWith(".jsonl")) reads.push(file);
    return read(file, options);
  });
  syncBuiltinESMExports();
  await sessions.contextStatus("one");
  assert.equal(reads.filter(path => path === old).length, reusable ? 1 : 2);
  assert.equal(reads.length, reusable ? 2 : 4);
  reads.length = 0;
  steps.push(request => { assert.match(JSON.stringify(request.messages), /跨月原文/); });
  await chat("今天去哪？");
  assert.equal(reads.filter(path => path === old).length, reusable ? 1 : 2);
  assert.equal(reads.length, reusable ? 3 : 4);
  await writeFile(old, JSON.stringify({ ...row, text: "更新原文" }) + "\n");
  steps.push(request => {
    const prompt = JSON.stringify(request.messages);
    assert.match(prompt, /更新原文/);
    assert.doesNotMatch(prompt, /跨月原文/);
  });
  await chat("再聊几句");
  assert.equal(reads.filter(path => path === old).length, reusable ? 2 : 4);
});

test("recall rechecks changed history and exclusions between initial history and the model request", async t => {
  const { memory, engine, chat, steps } = await fixture(t);
  const dir = join(memory.sessionDir("one"), "episodes");
  await mkdir(dir, { recursive: true });
  const row = { type: "message", session: "one", role: "user", ts: "2000-01-01T01:00:00Z" };
  const write = (month: string, id: string, text: string) =>
    writeFile(join(dir, "2000-" + month + ".jsonl"), JSON.stringify({ ...row, id, text }) + "\n");
  await write("01", "first", "最早的记录甲");
  await write("02", "second", "另一份记录");
  await memory.appendEvent({ ...row, id: "initial", text: "当月已有记录" });
  const search = engine.search.bind(engine);
  let checked = false;
  t.mock.method(engine, "search", async (...args: Parameters<typeof search>) => {
    const replacement = join(dir, "replacement.tmp");
    await writeFile(replacement, JSON.stringify({ ...row, id: "fresh", text: "海星替换记录" }) + "\n");
    await fs.rename(replacement, join(dir, "2000-01.jsonl"));
    await write("02", "changed", "海星旧月替换");
    await write("03", "new", "海星新增月份");
    await memory.appendEvent({ ...row, id: "late", text: "海星并发记录" });
    const actual = await search(...args);
    const fresh = await search("one", "海星", { persistTrace: false });
    assert.deepEqual(actual.items.map(item => item.id).sort(), ["changed", "fresh", "late", "new"]);
    assert.equal(fresh.items.length, actual.items.length + 1, "ordinary recall still excludes the current input");
    checked = true;
    return actual;
  });
  steps.push(request => {
    const prompt = JSON.stringify(request.messages);
    for (const marker of ["海星替换记录", "海星旧月替换", "海星新增月份", "海星并发记录"]) assert.match(prompt, new RegExp(marker));
  });
  await chat("海星");
  assert.ok(checked);
});

test("disabled automatic recall skips reading candidates while manual lookup remains available", async t => {
  const { memory, engine } = await fixture(t);
  await memory.appendEvent({ type: "message", session: "one", role: "user", text: "风车" });
  await engine.settings("one", { ...(await engine.state("one")).settings, enabled: false }, []);
  const read = t.mock.method(memory, "readSession");
  assert.deepEqual((await engine.search("one", "风车")).items, []);
  assert.equal(read.mock.callCount(), 0);
  assert.equal((await engine.search("one", "风车", { manual: true })).items[0].text, "风车");
  assert.equal(read.mock.callCount(), 1);
});

test("ordinary turns never redirect an old tool request to a new registration", async t => {
  const { tools, steps, chat } = await fixture(t);
  const calls: string[] = [];
  function register(name: string, version: string) {
    const dispose = tools.register({ name, description: version, schema: {}, danger: "safe",
      run() { calls.push(version); return version; } });
    t.after(dispose);
    return dispose;
  }
  const remove = register("choice", "original");
  register("other", "unaffected");
  const description = (req: any) => req.tools.find((x: any) => x.function.name === "choice")?.function.description;
  steps.push(req => {
    assert.equal(description(req), "original");
    remove();
    register("choice", "replacement");
    return [call("c1", "choice", {}), call("c2", "other", {})];
  }, req => {
    assert.equal(result(req, "c1").ok, false);
    assert.equal(result(req, "c2").ok, true);
    assert.equal(description(req), undefined);
  });
  await chat("检查");
  assert.deepEqual(calls, ["unaffected"]);
  steps.push(req => {
    assert.equal(description(req), "replacement");
    return [call("c3", "choice", {})];
  });
  await chat("重新检查");
  assert.deepEqual(calls, ["unaffected", "replacement"]);
});

test("removing a tool without replacement still dispatches the normal failed call event", async t => {
  const { tools, steps, chat } = await fixture(t);
  const events: any[] = [];
  tools.observe = async event => { events.push(event); };
  const remove = tools.register({ name: "leaving", description: "remove", schema: {}, danger: "safe",
    run() { throw Error("should not run"); } });
  t.after(remove);
  steps.push(() => { remove(); return [call("gone", "leaving", {})]; },
    req => { assert.equal(result(req, "gone").ok, false); });
  await chat("停用");
  assert.deepEqual(events.map(e => [e.name, e.ok, e.result]), [["leaving", false, "工具不存在"]]);
});

test("a replaced transient tool stays private even when removed by an earlier tool in the same batch", async t => {
  const { tools, steps, chat, memory } = await fixture(t);
  let calls = 0;
  const tool = { name: "private_lookup", description: "private", schema: {}, danger: "safe",
    run() { calls++; return "not expected"; } };
  const dispose = tools.registerTransient(tool);
  t.after(dispose);
  t.after(tools.register({ name: "refresh", description: "refresh", schema: {}, danger: "safe",
    run() { dispose(); t.after(tools.register(tool)); return "done"; } }));
  steps.push(() => [call("refresh", "refresh", {}), call("lookup", "private_lookup", { query: "private-value" })],
    req => { assert.equal(result(req, "lookup").ok, false); });
  await chat("更换");
  assert.equal(calls, 0);
  assert.doesNotMatch(JSON.stringify(await memory.readSession("one")), /private-value/);
});

test("tool recall follows the turn's exact persona version, preserving session and explicit shared access", async t => {
  const { root, memory, engine, config, sessions, steps, chat } = await fixture(t);
  const old = "海星邮局有一枚鱼尾邮票";
  await memory.appendEvent({ id: "legacy", session: "one", role: "user", type: "message",
    text: "海星邮局旧信", ts: new Date().toISOString() });
  await chat(old);
  const previous = (await memory.readSession("one")).find(row => row.text === old);
  const sent = { session: "one", type: "channel_receipt", direction: "out", status: "sent",
    delivery_id: "first", text: "主动私信描述", confirmation_only: true, confirmed_text: "海星邮局的新邮票到了",
    ts: new Date().toISOString(), conversation: { persona_revision: previous.persona_revision, peer: "direct:1" } };
  await memory.appendEvent(sent);
  const sentId = outgoingMessage("one", sent).id;
  await memory.saveSessionMeta("two", {});
  const shared = await engine.record("two", { kind: "episode", source: "user", text: "海星邮局共享营业时间" });
  const space = await engine.createSpace("邮局");
  for (const id of ["one", "two"]) await engine.settings(id, (await engine.state(id)).settings, [space.id]);
  await engine.change("two", shared.id, "share", space.id);
  await engine.change("one", previous.id, "share", space.id);
  const scope = async (history_scope: string) =>
    sessions.updateContext("one", { ...(await sessions.contextStatus("one")).policy, history_scope });
  const check = async (seeOld: boolean, seeLegacy: boolean) => {
    steps.push(req => {
      assert.equal(JSON.stringify(req.messages).includes(old), seeOld);
      return [call("lookup", "recall_memory", { query: "海星邮局" })];
    }, req => {
      const answer = result(req, "lookup");
      assert.equal(answer.ok, true);
      const ids = answer.result.map((item: any) => item.id);
      assert.equal(ids.includes(previous.id), seeOld);
      assert.equal(ids.includes(sentId), seeOld);
      assert.equal(ids.includes("legacy"), seeLegacy);
      assert.ok(ids.includes(shared.id));
    });
    await chat("查一下以前的地址");
  };
  await scope("persona");
  await check(true, false);
  config.channels.web.persona = "b";
  await check(false, false);
  config.channels.web.persona = "a";
  await writeFile(join(root, "a.md"), "我还是甲，设定已修改。");
  await check(false, false);
  await scope("session");
  await check(true, true);
});

test("after a successful tool write the next batch still detects intervening edits", async t => {
  const { steps, chat, engine } = await fixture(t);
  steps.push(() => [call("first", "remember_fact", { text: "喜欢音乐" })], async req => {
    assert.equal(result(req, "first").ok, true);
    await engine.saveLocalFacts("one", "喜欢民乐");
    return [call("second", "edit_facts", { text: "爱音乐" })];
  }, req => { assert.equal(result(req, "second").ok, false); });
  await chat("请记下我的爱好");
  assert.equal((await engine.localFacts("one")).text, "喜欢民乐");
});

for (const name of ["edit_facts", "remember_fact"]) {
  test(name + " preserves a concurrent user edit and stops only this turn's remaining writes", async t => {
    const { engine, steps, chat } = await fixture(t);
    const old = await engine.saveLocalFacts("one", "喜欢青梨");
    steps.push(async req => {
      assert.match(JSON.stringify(req.messages), /喜欢青梨/);
      await engine.saveLocalFacts("one", "喜欢红苹果", old.revision);
      return [
        call("stale", name, { text: "偏好梨" }),
        call("repeat", "edit_facts", { text: "" }),
        call("read", "recall_memory", { query: "过去" }),
      ];
    }, req => {
      const stale = result(req, "stale");
      assert.equal(stale.ok, false);
      assert.match(stale.result, /已变更/);
      assert.doesNotMatch(stale.result, /红苹果/);
      assert.equal(result(req, "repeat").executed, false);
      assert.equal(result(req, "read").ok, true);
      assert.deepEqual(req.tools.map((tool: any) => tool.function.name), ["recall_memory"]);
    });
    await chat("整理一下偏好");
    const current = await engine.localFacts("one");
    assert.equal(current.text, "喜欢红苹果");
    assert.equal(current.updated_by, "user");
    assert.equal(current.history[0].text, old.text);
    steps.push(req => {
      assert.match(JSON.stringify(req.messages), /喜欢红苹果/);
      return [call("fresh", "edit_facts", { text: "偏好红苹果" })];
    });
    await chat("请再精简一下");
    assert.equal((await engine.localFacts("one")).text, "偏好红苹果");
  });
}

test("same-turn fact writes advance only their own revision across batches and duplicate appends", async t => {
  const { steps, chat, engine } = await fixture(t);
  steps.push(() => [
    call("write", "remember_fact", { text: "喜欢蓝色" }),
    call("again", "remember_fact", { text: "喜欢蓝色" }),
  ], req => {
    for (const id of ["write", "again"]) {
      assert.deepEqual(result(req, id), { ok: true, result: { text: "喜欢蓝色", chars: 4, max: 100 } });
    }
    return [call("edit", "edit_facts", { text: "偏好蓝色" })];
  }, req => { assert.equal(result(req, "edit").ok, true); });
  await chat("记下并精简我的偏好");
  const saved = await engine.localFacts("one");
  assert.equal(saved.text, "偏好蓝色");
  assert.deepEqual(saved.history.map(entry => entry.text), ["喜欢蓝色", ""]);
});
