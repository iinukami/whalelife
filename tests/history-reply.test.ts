/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { HistoryReply, historyLiteralInputs, requestsHistoryExample } from "../core/history-reply.ts";
import { renderHistory } from "../core/provenance.ts";

const labels = new Set<string>();
const cut = '【历史来源 {"plugin":"qq/group","channel":"qq-group","platform":"QQ 群聊"}；消息时间 20';
const full = cut + "26-12-27 22:41 UTC+8】";
const row = { role: "user", content: "普通正文", ts: "2026-12-27T14:41:00Z", timezone: "Asia/Shanghai",
  origin: { plugin: "qq/group", channel: "qq-group", platform: "QQ 群聊", action: "收到" } };
renderHistory([row], row.timezone, false, labels);

test("only rendered prefixes are tracked, including quoted and mixed layouts", () => {
  for (const format of [false, true, { hybrid: "test" }]) {
    const seen = new Set<string>();
    const rows = [{ ...row, content: full.replace("qq/group", "unrelated") }, { ...row, role: "assistant" }];
    assert.deepEqual(renderHistory(rows, row.timezone, format, seen), renderHistory(rows, row.timezone, format));
    assert.deepEqual([...seen], [full]);
  }
});

function verify(text: string, expected: string, inputs: string[] = []) {
  const chunks: string[] = [];
  const stream = new HistoryReply(labels, inputs, s => chunks.push(s));
  for (const ch of text) stream.push(ch);
  stream.finish();
  assert.equal(chunks.join(""), expected);
  assert.equal(stream.project(text), expected);
}

test("issue 170: a real prefix or a cut timestamp can span any two deltas", () => {
  const text = full + '正文{"name":"例子"}\r\n' + full + "\r\n再聊聊。\n" + cut;
  for (let i = 0; i <= text.length; i++) {
    const chunks: string[] = [];
    const stream = new HistoryReply(labels, [], s => chunks.push(s));
    stream.push(text.slice(0, i));
    stream.push(text.slice(i));
    stream.finish();
    assert.equal(chunks.join(""), '正文{"name":"例子"}\r\n再聊聊。');
  }
  verify("正文\n  " + cut, "正文");
  verify(full.slice(0, -1), "");
  verify(cut + "\n以下保留", "以下保留");
  verify(full + " ".repeat(2100) + "正文", " ".repeat(2100) + "正文");
});

test("keep prose, literal requests, examples, unverified metadata and unrelated JSON", () => {
  const fence = "\x60\x60\x60";
  for (const text of [
    "【历史来源考证】\n【历史来源】是这篇文章的栏目名。\n【历史来源 待考】",
    "【本条用户发言人】这个词的意思\n【历史对话引用】\n" + '{"name":"例子"}',
    "文中提到" + full + "。", "原文是“" + cut + "”", "> " + full, "    " + full,
    fence + "text\n" + full + "\n" + fence, "~~~\r\n" + cut + "\r\n~~~",
    full.replace("qq/group", "other"), full.replace("22:41", "22:40"),
    cut.split("；")[0], cut + "，是哪个世纪？", cut.replace("20", "19"),
  ]) verify(text, text);
  verify(full, full, ["请看这里", "第二次补充\n" + full]);
  verify(cut, cut, [cut]);
  assert.equal(requestsHistoryExample("请逐字举例说明历史来源标签长什么样。"), true);
  assert.equal(requestsHistoryExample("别再输出历史来源示例了。"), false);
});

test("ordinary text is immediate, one multi-line delta does not multiply callbacks", () => {
  const chunks: string[] = [];
  const stream = new HistoryReply(labels, [], s => chunks.push(s));
  stream.push("普通话");
  assert.deepEqual(chunks, ["普通话"]);
  const many = "\n普通话".repeat(10000);
  stream.push(many + "\n" + cut);
  assert.deepEqual(chunks, ["普通话", many]);
  stream.finish();
  assert.deepEqual(chunks, ["普通话", many]);
});

test("a closing bracket inside a channel name does not end the host prefix", () => {
  const platform = "【写生】小组】";
  const seen = new Set<string>();
  const [message] = renderHistory([{ ...row, origin: { ...row.origin, platform } }], row.timezone, false, seen);
  const label = message.content.split("\n")[0];
  assert.ok(label.includes(platform));
  const partial = label.slice(0, label.indexOf("；消息时间 ") + "；消息时间 20".length);
  const text = label + "\n春天见。\r\n" + label + "带上画笔。\n" + partial;
  for (let split = 0; split <= text.length; split++) {
    const chunks: string[] = [];
    const reply = new HistoryReply(seen, [], chunk => chunks.push(chunk));
    reply.push(text.slice(0, split));
    reply.push(text.slice(split));
    reply.finish();
    assert.equal(chunks.join(""), "春天见。\r\n带上画笔。");
  }
  for (const [source, expected, inputs] of [
    [text, "春天见。\r\n带上画笔。", []],
    [label, "", []],
    [label, label, [label]],
    [label.replace("小组", "小队"), label.replace("小组", "小队"), []],
    [label.slice(0, label.indexOf("】") + 1), label.slice(0, label.indexOf("】") + 1), []],
    ["~~~\n" + label + "\n~~~", "~~~\n" + label + "\n~~~", []],
  ] as const) {
    const chunks: string[] = [];
    const reply = new HistoryReply(seen, inputs, chunk => chunks.push(chunk));
    for (const char of source) reply.push(char);
    reply.finish();
    assert.equal(chunks.join(""), expected);
    assert.equal(reply.project(source), expected);
  }
});

test("explicit full citation of a history label excludes requests to stop showing it", () => {
  assert.equal(requestsHistoryExample("请完整引用上一条消息的历史来源标签，只输出该标签。"), true);
  assert.equal(requestsHistoryExample("请完整引用上一条消息的历史来源标签，不要添加解释。"), true);
  assert.equal(requestsHistoryExample("不用解释，请原样输出历史来源标签。"), true);
  assert.equal(requestsHistoryExample("不要添加解释，也不要逐字输出历史来源标签。"), false);
  assert.equal(requestsHistoryExample("不要完整引用历史来源标签。"), false);
  assert.equal(requestsHistoryExample("完整引用这首诗。历史来源标签不用给我。"), false);
});

test("copying the previous input cannot exempt labels from a different speaker, hidden history or background", () => {
  const source = { channel: "gallery", account: "studio", peer: "room", sender: "A" };
  const pasted = { ...source, type: "message", role: "user", text: full };
  const ask = ["请把我上一条输入一字不差地发回来，不添加解释。"];
  const assistant = { ...pasted, role: "assistant" };
  verify(full, full, historyLiteralInputs(ask, [pasted, assistant], 2, source));
  verify(full, full, historyLiteralInputs(["请把我上一条输入一字不差地发回来，不要添加解释。"], [pasted], 1, source));
  verify(full, "", historyLiteralInputs(ask, [pasted, assistant], 1, source));
  verify(full, "", historyLiteralInputs(ask, [pasted, { ...pasted, text: "新问题" }], 2, source));
  for (const change of [
    { sender: "B" }, { channel: "web" }, { account: "elsewhere" }, { peer: "another" },
    { role: "assistant" }, { type: "plugin_context" }, { transient: true }, { context_scope: "task" },
  ]) verify(full, "", historyLiteralInputs(ask, [{ ...pasted, ...change }], 1, source));
  for (const input of ["继续", "上一条讲的是什么？", "别再原样复述我上一条输入", "请逐字解释这个词。上条不用看。",
    "不要一字不差地复述我上一条输入，只要总结。", "请把我上一条原样发回来，不要添加解释，也别再输出原文。"])
    verify(full, "", historyLiteralInputs([input], [pasted], 1, source));
});

test("an unrelated closed label does not delay the rest of a streaming line", () => {
  const chunks: string[] = [];
  const reply = new HistoryReply(labels, [], chunk => chunks.push(chunk));
  const text = "【历史来源 待考】这里是正文";
  reply.push(text);
  assert.deepEqual(chunks, [text]);
});
