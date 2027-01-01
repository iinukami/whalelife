/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

const { renderHistoryRow, renderFailure } = await import(new URL("../core/ui/history.js", import.meta.url).href);

test("message hits highlight a literal keyword and escape chat, sender, persona and session text", () => {
  const row = {
    session: "s", sessionName: "<春天>", anchor: "anchor-one",
    role: "user", sender: "<甲>", persona: "<乙>", ts: "2026-12-30T16:01:30Z",
    text: "<button>你好 [a.+] & [A.+]</button>",
  };
  const hit = renderHistoryRow(row, 3, "[A.+]");
  assert.match(hit, /data-hit="3"/);
  assert.match(hit, /&lt;甲&gt;.*对话人格 &lt;乙&gt;/);
  assert.match(hit, /2026-12-30 16:01 UTC/);
  assert.match(hit, /&lt;春天&gt;/);
  assert.ok(hit.includes("&lt;button&gt;你好 <mark>[a.+]</mark> &amp; [A.+]&lt;/button&gt;"));
  assert.doesNotMatch(hit, /<button>|anchor-one|aria-current/);
});

test("context singles out the anchored occurrence even for identical replies and respects local time", () => {
  const row = {
    session: "s", role: "assistant", persona: "乙", ts: "2026-12-30T16:01:30Z",
    timezone: "Asia/Shanghai", text: "同一句话", anchor: "first",
  };
  const other = renderHistoryRow(row, 0, "同一句", "second");
  const current = renderHistoryRow({ ...row, anchor: "second" }, 1, "同一句", "second");
  assert.doesNotMatch(other, /is-target|aria-current|定位消息/);
  assert.match(current, /is-target.*aria-current="true"/);
  assert.match(current, /<strong>乙<\/strong>/);
  assert.match(current, /31.*00:01/);
  assert.match(current, /定位消息/);
  assert.doesNotMatch(current, /data-hit|<button/);
});

test("diagnosis displays only the public summary and offers no action replay", () => {
  const html = renderFailure({
    tool: "send", plugin: "<插件>", reason: "没有权限", advice: "请确认权限",
    arguments: "PRIVATE_ARGS", error: "PRIVATE_ERROR", result: "PRIVATE_RESULT",
  });
  assert.match(html, /<strong>send<\/strong>/);
  assert.match(html, /来自 &lt;插件&gt;/);
  assert.match(html, /没有权限/);
  assert.match(html, /请确认权限/);
  assert.doesNotMatch(html, /PRIVATE|<button|<插件>/);
});
