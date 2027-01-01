/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFile, link, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { temporaryDirectory } from "./temporary-directory.ts";
import { Memory } from "../core/memory.ts";
import { MemoryEngine } from "../core/memory-engine.ts";
import { TRANSIENT_REPLY } from "../core/tool-retention.ts";
import { MemoryAdmin, MemoryAdminError } from "../core/memory-admin.ts";
import { outgoingMessage } from "../core/channel-history.ts";

async function fixture() {
  const root = await temporaryDirectory("whale-message-search-");
  const logger: any = { info() {}, warn() {}, error() {} };
  const memory = new Memory(join(root, "memory"), logger);
  await memory.init();
  const sessions = { root, locks: new Set<string>(), memoryMaintenance: false };
  const admin = new MemoryAdmin(memory, sessions, logger);
  async function seed(id: string, rows: unknown[], name = "2026-05.jsonl") {
    await memory.saveSessionMeta(id, { name: "会话 " + id });
    const path = join(memory.sessionDir(id), "episodes");
    await mkdir(path, { recursive: true });
    const file = join(path, name);
    await writeFile(file, rows.map(row => JSON.stringify(row)).join("\n") + "\n");
    return file;
  }
  return { memory, admin, sessions, seed };
}
const plain = (text: string, fields: Record<string, unknown> = {}) => ({
  type: "message", role: "user", channel: "web", text, ...fields,
});
const status = (code: number) => (error: unknown) => error instanceof MemoryAdminError && error.status === code;

test("searches only visible chat text, shows original attribution, filters by original local date and orders globally", async () => {
  const { seed, admin } = await fixture();
  const ts = "2026-04-30T18:00:00.000Z";
  const word = "[A.*(1)\\$?]";
  const file = await seed("a", [
    plain("yesterday " + word, { ts, timezone: "America/New_York" }),
    plain("昵称 " + word, { ts, timezone: "Asia/Shanghai", persona_name: "鲸鱼", sender: "02",
      senderProfile: { nickname: "昵称", remark: "某位朋友" }, account: "hidden", origin: { action: "hidden" } }),
    plain("legacy " + word),
    plain("unknown " + word, { ts, timezone: "invalid/zone" }),
  ]);
  const initial = await readFile(file);
  await seed("b", [plain("x".repeat(140000) + word.toLowerCase() + "晚安", {
    ts: "2026-05-01T03:00:00.000Z", role: "assistant", persona_name: "甲", sender: "trigger",
  })]);
  const q = { query: word, from: "2026-05-01", to: "2026-05-01", limit: 1 };
  const first = await admin.searchMessages(q);
  assert.equal(first.total, 2);
  assert.equal(first.items[0].session, "b");
  assert.equal(first.items[0].sender, "甲");
  assert.ok(first.items[0].text.includes(word.toLowerCase()) && first.items[0].text.length < 350);
  const around = await admin.messageContext({ id: "b", anchor: first.items[0].anchor, query: word });
  assert.ok(around.items[0].text.endsWith(word.toLowerCase() + "晚安") && around.items[0].text.length <= 64002);
  const item = (await admin.searchMessages({ ...q, offset: 1 })).items[0];
  assert.deepEqual([item.sessionName, item.sender, item.persona, item.timezone], ["会话 a", "某位朋友", "鲸鱼", "Asia/Shanghai"]);
  assert.equal((await admin.searchMessages({ id: "a", from: q.from })).total, 1);
  assert.equal((await admin.searchMessages({ query: word })).total, 5);
  assert.equal((await admin.searchMessages({ query: "hidden" })).total, 0);
  assert.deepEqual(await readFile(file), initial);
});

test("duplicate legacy messages locate distinct original positions with unfiltered cross-month neighbors and stable append", async () => {
  const { seed, admin } = await fixture();
  await seed("a", [plain("旧的"), plain("重复")], "legacy.jsonl");
  const file = await seed("a", [plain("之间"), plain("重复"), plain("之后")]);
  await seed("b", [plain("重复")]);
  const [newer, older] = (await admin.searchMessages({ id: "a", query: "重复" })).items;
  assert.notEqual(newer.anchor, older.anchor);
  await appendFile(file, JSON.stringify(plain("新增")) + "\n");
  const context = await admin.messageContext({ id: "a", anchor: newer.anchor, query: "重复" });
  assert.deepEqual(context.items.map(x => x.text), ["旧的", "重复", "之间", "重复", "之后", "新增"]);
  assert.equal(context.items[1].anchor, older.anchor);
  assert.equal(context.items[3].anchor, context.anchor);
  await assert.rejects(admin.messageContext({ id: "b", anchor: newer.anchor }), status(409));
  await writeFile(file, JSON.stringify(plain("替换内容")) + "\n");
  await assert.rejects(admin.messageContext({ id: "a", anchor: newer.anchor }), status(409));
});

function edge(row: { anchor: string; ts: string }, direction: "older" | "newer" = "older") {
  return { anchor: row.anchor, ts: row.ts, direction };
}

test("message paging continues on both sides of the last hit when matches move or disappear", async () => {
  const { seed, admin } = await fixture();
  const dated = (n: number) => plain("消息" + n, { ts: new Date(Date.UTC(2026, 11, 30, 12, 0, n)).toISOString() });
  const query = { query: "消息", limit: 20 };
  await seed("a", Array.from({ length: 39 }, (_, i) => dated(i + 1)));
  await seed("b", [dated(40)]);
  const first = await admin.searchMessages(query);
  const pageBoundary = edge(first.items.at(-1)!);
  assert.equal(first.items.at(-1)?.text, "消息21");
  const older = () => admin.searchMessages({ ...query, pageBoundary });
  const second = await older();
  assert.deepEqual(second.items.map(x => x.text), Array.from({ length: 20 }, (_, i) => "消息" + (20 - i)));
  await seed("c", [dated(41)]);
  const added = await older();
  assert.equal(added.offset, 21);
  assert.deepEqual(added.items, second.items);
  const back = await admin.searchMessages({ ...query, pageBoundary: edge(added.items[0], "newer") });
  assert.equal(back.offset, 1);
  assert.deepEqual(back.items, first.items);
  const latest = await admin.searchMessages({ ...query, pageBoundary: edge(back.items[0], "newer") });
  assert.deepEqual(latest.items.map(x => x.text), ["消息41"]);
  await admin.deleteSession({ id: "c" });
  await admin.deleteSession({ id: "b" });
  const removed = await older();
  assert.equal(removed.offset, 19);
  assert.deepEqual(removed.items, second.items);
  const shorter = await admin.searchMessages({ ...query, pageBoundary: edge(removed.items[0], "newer") });
  assert.equal(shorter.offset, 0);
  assert.deepEqual(shorter.items, first.items.slice(1));
});

test("boundaries handle undated or identical timestamps across sessions and recheck matching visibility", async () => {
  const { seed, admin } = await fixture();
  const ts = "2026-12-31T06:00:00.000Z";
  const query = { query: "重复", limit: 2 };
  await seed("a", [plain("重复"), plain("重复", { ts })], "legacy.jsonl");
  await seed("b", [plain("重复"), plain("重复", { ts }), plain("重复", { ts })]);
  const original = (await admin.searchMessages({ ...query, limit: 10 })).items;
  const pivot = edge(original[1]);
  await seed("c", [plain("重复", { ts })]);
  const next = await admin.searchMessages({ ...query, pageBoundary: pivot });
  assert.deepEqual(next.items, original.slice(2, 4));
  const last = await admin.searchMessages({ ...query, pageBoundary: edge(next.items[1]) });
  assert.deepEqual(last.items, original.slice(4));
  const back = await admin.searchMessages({ ...query, pageBoundary: edge(last.items[0], "newer") });
  assert.deepEqual(back.items, next.items);
  for (const patch of [{ anchor: "../" }, { ts: "tomorrow" }, { direction: "both" }])
    await assert.rejects(admin.searchMessages({ ...query, pageBoundary: { ...pivot, ...patch } }), status(400));
  await assert.rejects(admin.searchMessages({ ...query, pageBoundary: pivot, offset: 2 }), status(400));
  for (const input of [{ id: "a" }, { query: "其他" }, { from: "2027-01-01" }, { pageBoundary: { ...pivot, ts: "" } }])
    await assert.rejects(admin.searchMessages({ ...query, pageBoundary: pivot, ...input }), status(409));
  await admin.deleteSession({ id: "b" });
  await assert.rejects(admin.searchMessages({ ...query, pageBoundary: pivot }), status(409));
});

test("plugin dialogue crosses files and tool records without treating an unpaired technical reply as chat", async () => {
  const { seed, admin } = await fixture();
  const plugin = (text: string, role = "user", owner = "game/notes") => ({
    type: "message", text, session: "room", id: "record-" + text, role, peer: "room", account: owner, channel: "plugin",
    origin: { plugin: owner, action: role === "user" ? "接收消息" : "生成回复" },
  });
  await seed("room", [plugin("私有早期回复", "assistant"), plugin("普通插件消息")], "2026-04.jsonl");
  await seed("room", [
    { type: "tool", text: "私有参数" },
    plugin("普通插件回复", "assistant"),
    plugin("私有未配对回复", "assistant"),
    { ...plugin("私有来源不一致"), account: "other" },
    { ...plugin("私有其他会话"), peer: "other" },
    { ...plugin("私有临时输入"), transient: true },
    plugin("私有临时回复", "assistant"),
    plain("聊天消息"),
  ]);
  const q = (query: string) => admin.searchMessages({ query });
  assert.equal((await q("私有")).total, 0);
  const item = (await q("普通插件回复")).items[0];
  assert.equal(item.sender, "助手");
  const context = await admin.messageContext({ id: "room", anchor: item.anchor });
  assert.deepEqual(context.items.map(x => x.text), ["普通插件消息", "普通插件回复", "聊天消息"]);
  assert.equal(context.items[0].sender, "插件 game/notes");
});

test("a real user quoting a transient message is still searchable, while the private reply stays hidden", async () => {
  const { seed, admin } = await fixture();
  await seed("quotes", [plain(TRANSIENT_REPLY), plain(TRANSIENT_REPLY, { role: "assistant", transient: true })]);
  const result = await admin.searchMessages({ query: TRANSIENT_REPLY });
  assert.deepEqual(result.items.map(item => item.role), ["user"]);
  const page = await admin.messageContext({ id: "quotes", anchor: result.items[0].anchor });
  assert.deepEqual(page.items.map(item => item.text), [TRANSIENT_REPLY]);
});

test("neither search nor surrounding messages expose technical, transient, mismatched, failed, or raw channel payloads", async () => {
  const { seed, admin } = await fixture();
  const sent = { type: "channel_receipt", session: "s", status: "sent", direction: "out", delivery_id: "one",
    text: "hidden", ts: "2026-05-01T12:00:00Z", confirmation_only: true, confirmed_text: "主动问候",
    conversation: { channel: "sample", persona_name: "乙" } };
  const rows = [
    plain("位置 [[img:hidden/file.png]] [[voice:hidden.wav]]", { tool_protocol_original: "hidden", reasoning: "hidden" }),
    ...[{ type: "tool" }, { role: "tool" }, { type: "plugin_context" }, { channel: "plugin" }, { context_scope: "task" },
      { session: "other" }, { transient: true }, { role: "assistant", context_sample_excluded: true },
      { type: "channel_receipt" }, { role: "assistant", delivery_id: "bad", delivery_status: "failed" },
    ].map(fields => plain("hidden", fields)),
    { ...sent, delivery_id: "two", status: "uncertain", confirmed_text: "hidden" },
    { ...sent, delivery_id: "three", transient: true, confirmed_text: "hidden" },
    { ...sent, delivery_id: "four", confirmation_only: false, text: "[特例；正文不留存；指纹 " + "a".repeat(64) + "]" },
    sent, outgoingMessage("s", sent), { ...sent, delivery_id: "old", confirmed_text: "旧版送达" },
  ];
  await seed("s", rows);
  assert.equal((await admin.searchMessages({ query: "hidden" })).total, 0);
  assert.equal((await admin.searchMessages({ query: "主动问候" })).total, 1);
  const found = await admin.searchMessages({ query: "位置" });
  const context = await admin.messageContext({ id: "s", anchor: found.items[0].anchor });
  assert.deepEqual(context.items.map(x => x.text), ["位置 [图片] [语音]", "主动问候", "旧版送达"]);
  assert.doesNotMatch(JSON.stringify([found, context]), /hidden|tool_protocol_original|reasoning|delivery_id|指纹/);
});

test("search and neighboring messages respect confirmed historical projections and excluded events", async () => {
  const { seed, admin, memory } = await fixture();
  const engine = new MemoryEngine(memory);
  const block = '<｜DSML｜tool_calls><｜DSML｜invoke name="historic_marker"></｜DSML｜invoke></｜DSML｜tool_calls>';
  const file = await seed("one", [
    plain("仅用于已排除记录", { session: "one", id: "excluded" }),
    plain("正常问题", { session: "one", id: "question" }),
    plain("正常回复\n" + block, { session: "one", id: "answer", role: "assistant", origin: { channel: "web", action: "生成回复" } }),
  ]);
  const initial = await readFile(file);
  const old = (await admin.searchMessages({ id: "one", query: "正常回复" })).items[0];
  const preview = (await admin.session("one")).tool_projections[0];
  await engine.setToolProjection("one", "answer", preview.revision, true);
  const state = await engine.state("one");
  state.records.push({ id: "excluded", kind: "event-state", status: "active", pinned: false, context_excluded: true });
  await writeFile(join(memory.sessionDir("one"), "knowledge", "state.json"), JSON.stringify(state));
  await assert.rejects(admin.messageContext({ id: "one", anchor: old.anchor }), status(409));
  for (const query of ["已排除", "historic_marker"]) assert.equal((await admin.searchMessages({ query })).total, 0);
  const question = (await admin.searchMessages({ query: "正常问题" })).items[0];
  const context = await admin.messageContext({ id: "one", anchor: question.anchor });
  assert.deepEqual(context.items.map(row => row.text), ["正常问题", preview.text]);
  assert.deepEqual(await readFile(file), initial);
});

test("a failed call followed by an old unmarked transient answer is not a searchable plugin turn", async () => {
  const { seed, admin } = await fixture();
  const route = { type: "message", channel: "plugin", account: "sample", peer: "room" };
  const question = { ...route, origin: { plugin: "sample", action: "接收消息" }, session: "room",
    role: "user", text: "旧问题", id: "failed" };
  const header = { ...route, origin: { plugin: "sample", action: "生成回复" }, session: "room" };
  await seed("room", [
    question,
    { ...header, role: "assistant", text: "内部回复", request_usage: null, id: "old" },
    { ...question, id: "another" },
    { id: "unknown", ...header, role: "assistant", text: "内部来源不明" },
    { ...question, id: "paired" },
    { ...header, id: "bad-link", role: "assistant", text: "内部错配", plugin_input_id: "failed" },
    { ...question, id: "last" },
    { ...header, id: "technical", role: "assistant", text: "内部临时", context_sample_excluded: true },
    plain("定位点"),
  ]);
  assert.equal((await admin.searchMessages({ query: "内部" })).total, 0);
  const located = (await admin.searchMessages({ query: "定位点" })).items[0];
  const context = await admin.messageContext({ id: "room", anchor: located.anchor });
  assert.deepEqual(context.items.map(x => x.text), ["旧问题", "旧问题", "旧问题", "旧问题", "定位点"]);
});

test("large matching pages, legacy paths, damaged lines, deleted sessions and hard links", async () => {
  const { seed, memory, admin } = await fixture();
  await writeFile(join(memory.root, "sessions", "legacy.jsonl"), JSON.stringify(plain("测试 older")) + "\n");
  const file = await seed("s", Array.from({ length: 800 }, (_, n) => plain("测试 " + n)));
  await appendFile(file, "{broken:private\n{partial:private");
  const result = await admin.searchMessages({ query: "测试", limit: 2, offset: 2 });
  assert.equal(result.total, 801);
  assert.deepEqual(result.items.map(row => row.text), ["测试 797", "测试 796"]);
  assert.equal(result.warnings.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  const anchor = result.items[0].anchor;
  const context = await admin.messageContext({ id: "s", anchor });
  assert.equal(context.items.length, 8);
  await admin.deleteSession({ id: "s" });
  assert.equal((await admin.searchMessages({ query: "测试" })).total, 1);
  await assert.rejects(admin.messageContext({ id: "s", anchor }), status(404));
  const demo = await seed("links", [plain("protected")]);
  await link(demo, join(memory.root, "sessions", "elsewhere.jsonl"));
  await assert.rejects(admin.searchMessages({ query: "protected" }), status(400));
});

test("deep pagination keeps latest matches and respects explicit offsets on historical dates", async () => {
  const { seed, admin } = await fixture();
  const file = await seed("a", [plain("关键词 oldest", { ts: "2026-03-01T00:10:00+08:00" })]);
  const block = Array.from({ length: 1000 }, (_, i) => JSON.stringify(plain("关键词 " + i, {
    ts: "2026-03-02T22:10:00-08:00",
  })) + "\n").join("");
  for (let i = 0; i < 10; ++i) await appendFile(file, block);
  const result = await admin.searchMessages({ query: "关键词", offset: 10000 });
  assert.equal(result.maxOffset, 10000);
  assert.equal(result.total, 10001);
  assert.deepEqual(result.items.map(row => row.text), ["关键词 oldest"]);
  const day = await admin.searchMessages({ from: "2026-03-02", to: "2026-03-02", limit: 2 });
  assert.equal(day.total, 10000);
  assert.deepEqual(day.items.map(row => row.text), ["关键词 999", "关键词 998"]);
  await assert.rejects(admin.searchMessages({ query: "关键词", offset: 10001 }), status(400));
});

test("input checks, cancellation, and session deletion during a scan prevent stale results without blocking writes", async t => {
  const { memory, admin, sessions, seed } = await fixture();
  await seed("s", [plain("目标")]);
  for (const input of [{}, { query: "" }, { query: 33 }, { query: "a".repeat(201) }, { from: "2026-02-30" },
    { from: "2026-04-02", to: "2026-04-01" }, { query: "x", id: "../" }, { query: "a", limit: 333 }])
    await assert.rejects(admin.searchMessages(input), status(400));
  await assert.rejects(admin.searchMessages({ query: "x" }, AbortSignal.abort()), { name: "AbortError" });
  sessions.memoryMaintenance = true;
  await assert.rejects(admin.searchMessages({ query: "x" }), status(409));
  sessions.memoryMaintenance = false;
  const paths = memory.episodePaths.bind(memory);
  t.mock.method(memory, "episodePaths", async (id: string) => {
    await memory.appendEvent({ ...plain("正常聊天仍可记录"), session: "another" });
    await admin.deleteSession({ id });
    return paths(id);
  });
  await assert.rejects(admin.searchMessages({ query: "目标" }), status(409));
  t.mock.restoreAll();
  assert.ok((await memory.readSession("another")).some(row => row.text === "正常聊天仍可记录"));
});
