/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterLogLines, parseLogLine } from "../frontend/src/lib/log-lines.ts";

const timestamp = "2026-12-26T09:08:07.006Z";

test("运行日志只按主干行首识别级别，保留未知格式、截断记录和正文中的纯文本", () => {
  const message = "已恢复 [ERROR] <img src=x> [TRUNCATED]";
  for (const level of ["INFO", "WARN", "ERROR", "DEBUG"]) {
    const raw = timestamp + " [" + level + "] " + message;
    assert.deepEqual(parseLogLine(raw), { raw, timestamp, level, message });
  }
  for (const raw of [message, "2026-12-26T09:08:07", timestamp + " [NEW] 内容"]) {
    assert.deepEqual(parseLogLine(raw), { raw, timestamp: "", level: "", message: raw });
  }
});

test("运行日志只在显示时展开换行，不损坏路径、JSON 中的反斜杠和去重原文", () => {
  const path = "C:\\new\\node.exe";
  const share = "\\\\server\\new\\note.txt";
  const extra = JSON.stringify({ stack: "第一行\n第二行\r\n第三行", path, literal: "\\n" });
  const message = [path, share, "上一行\\n下一行", extra].join(" ");
  const raw = timestamp + " [ERROR] " + message;
  const parsed = parseLogLine(raw);
  assert.equal(parsed.raw, raw);
  assert.equal(parsed.message, [path, share, "上一行\n下一行",
    '{"stack":"第一行\n第二行\n第三行","path":"C:\\\\new\\\\node.exe","literal":"\\\\n"}'].join(" "));
});

test("日志筛选取级别与关键字的交集，全部保留重复记录及未分类行", () => {
  const records = ["[WARN] test", "[INFO] Test [WARN]", "[WARN] 其他", "[WARN] test", "[DEBUG] test"]
    .map((line) => parseLogLine(timestamp + " " + line));
  records.push(parseLogLine("test"));
  assert.deepEqual(filterLogLines(records, "WARN", " tEsT "), [records[0], records[3]]);
  assert.deepEqual(filterLogLines(records, "INFO", ""), [records[1]]);
  assert.deepEqual(filterLogLines(records, "ERROR", "test"), []);
  assert.deepEqual(filterLogLines(records, "", "test"), records.filter((_, index) => index !== 2));
  assert.deepEqual(filterLogLines(records, "", "  "), records);
});
