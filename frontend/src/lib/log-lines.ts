/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 只解释主干 Logger 在行首写入的级别，插件正文里的 [ERROR] 等仍是普通文本。
const prefix = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z) \[(DEBUG|INFO|WARN|ERROR)\] /

export function parseLogLine(raw: string) {
  const header = prefix.exec(raw)
  const body = header ? raw.slice(header[0].length) : raw
  // 仅展开显示用的换行。跳过 Windows 路径及 JSON 里已成对转义的反斜杠。
  const message = body.replace(/\b[A-Za-z]:\\(?!\\)[^\s"<>|]*|\\\\[\w.-]+\\(?!\\)[^\s"<>|]*|\\\\|\\r\\n|\\n/g,
    (token) => token === "\\n" || token === "\\r\\n" ? "\n" : token)
  return { raw, timestamp: header?.[1] ?? "", level: header?.[2] ?? "", message }
}

export function filterLogLines<T extends ReturnType<typeof parseLogLine>>(lines: T[], level: string, keyword: string) {
  const search = keyword.trim().toLowerCase()
  if (!level && !search) return lines
  return lines.filter((line) =>
    (!level || line.level === level) && (!search || line.raw.toLowerCase().includes(search)),
  )
}
