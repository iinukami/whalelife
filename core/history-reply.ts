/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
const opener = "【历史来源 ";
const timeField = "；消息时间 ";
// Even a fully escaped origin (200 + 40 + 32 code points) fits here.
const maxPrefix = 2048;
const literal = /原样|逐字|照抄|原封不动|一字不[差漏]|完整引用|原文引用|verbatim/iu;

// A separate "不要添加解释" limits commentary, not the requested verbatim text.
function declinesQuote(sentence: string) {
  return sentence.split(/[，,；;]/u).some(part =>
    /不要|别再?|不用|禁止|只(?:要|需)总结|do not|don't/iu.test(part) &&
    !/^请?(?:不要|不用|别再?)(?:再|额外)?(?:添加|补充|附加|加上?)?(?:任何)?(?:解释|说明|注释)$/u.test(part.trim()));
}

export function requestsHistoryExample(input: string) {
  return input.includes("历史来源") && input.split(/[。！？!?\n]/u).some(sentence =>
    sentence.includes("历史来源") && (literal.test(sentence) || /示例|样例|举例|example/iu.test(sentence)) &&
    !declinesQuote(sentence));
}

type Speaker = { channel?: string; account?: string; peer?: string; sender?: string };
type HistoryRow = Speaker & { type?: string; role?: string; text?: string; transient?: boolean; context_scope?: string };

// Match only literal text in the last visible input from this speaker. Rendered
// history, prior assistant output and plugin backgrounds are not user input.
export function historyLiteralInputs(inputs: string[], rows: readonly HistoryRow[], visible: number, source: Speaker) {
  const copying = inputs.some(input => literal.test(input) && input.split(/[。！？!?\n]/u).some(sentence =>
    literal.test(sentence) && /上(?:一)?(?:条|句|轮)|刚才|(?:last|previous) (?:message|input)/iu.test(sentence) &&
    !declinesQuote(sentence)));
  if (!copying) return inputs;
  for (let i = rows.length - 1; i >= Math.max(0, rows.length - visible); i--) {
    const row = rows[i];
    if (row.type !== "message" || row.role !== "user" || row.transient || row.context_scope ||
        row.channel !== source.channel || row.account !== source.account ||
        row.peer !== source.peer || row.sender !== source.sender) continue;
    return row.text?.includes(opener) ? [...inputs, row.text] : inputs;
  }
  return inputs;
}

/** One model round. Hold only a possible line prefix and its preceding line break.
 * The final response can differ from streamed deltas, so project it independently. */
export class HistoryReply {
  private labels: ReadonlySet<string>;
  private inputs: readonly string[];
  private send: (text: string) => void;
  private pending = "";
  private separator = "";
  private body = false;
  private fence = "";
  private cr = "";

  constructor(labels: ReadonlySet<string>, inputs: readonly string[], send: (text: string) => void) {
    this.labels = labels;
    this.inputs = inputs;
    this.send = send;
  }

  // undefined means incomplete, null is literal text that can be streamed now.
  private completeTag(start: string) {
    const end = start.indexOf("】");
    if (end < 0) return;
    if (end >= maxPrefix) return null;
    const first = start.slice(0, end + 1);
    if (this.labels.has(first)) return first;
    // A display name may itself contain 】. Only the exact host prefix closes a tag.
    for (const label of this.labels) {
      if (start.startsWith(label)) return label;
      if (label.startsWith(start)) return;
    }
    return null;
  }

  private cutTimestamp(tag: string) {
    // An unfinished line is only recognizable after the complete origin and time field.
    if (tag.length > maxPrefix || !tag.includes(timeField)) return false;
    for (const label of this.labels)
      if (label.startsWith(tag) && tag.length >= label.lastIndexOf(timeField) + timeField.length) return true;
    return false;
  }

  private line(part: string, ending?: string) {
    let text = this.pending + part;
    this.pending = "";
    if (!this.body) {
      const start = text.replace(/^ {0,3}/, "");
      const open = /^(\x60{3,}|~{3,})/.exec(start)?.[0];
      const possibleFence = open || /^(?:\x60{1,2}|~{1,2})$/.test(start);
      const possibleLabel = !this.fence && (opener.startsWith(start) || start.startsWith(opener));
      const full = possibleLabel && start.startsWith(opener) ? this.completeTag(start) : undefined;
      if (ending === undefined && text.length <= maxPrefix && (possibleFence || possibleLabel && full === undefined)) {
        this.pending = text;
        return "";
      }
      if (open) {
        if (!this.fence) this.fence = open;
        else if (open.startsWith(this.fence) && !start.slice(open.length).trim()) this.fence = "";
      } else if (possibleLabel && full !== null && start.startsWith(opener)) {
        const tag = full ?? start;
        if ((full || this.cutTimestamp(tag)) && !this.inputs.some(input => input.includes(tag))) {
          text = start.slice(tag.length);
          if (!text) {
            if (ending === undefined) this.pending = start;
            return "";
          }
        }
      }
    }
    const visible = this.separator + text;
    this.separator = ending ?? "";
    this.body = ending === undefined;
    return visible;
  }

  push = (chunk: string) => {
    if (!chunk) return;
    const data = this.cr + chunk;
    this.cr = data.endsWith("\r") ? "\r" : "";
    let at = 0, visible = "";
    for (const match of data.matchAll(/\r?\n/g)) {
      visible += this.line(data.slice(at, match.index), match[0]);
      at = match.index + match[0].length;
    }
    if (at < data.length - this.cr.length) visible += this.line(data.slice(at, data.length - this.cr.length));
    if (visible) this.send(visible);
  };

  finish() {
    const rest = this.line(this.cr, "");
    if (rest) this.send(rest);
  }

  project(text: string) {
    if (!text.includes(opener)) return text;
    const parts: string[] = [];
    const final = new HistoryReply(this.labels, this.inputs, part => parts.push(part));
    final.push(text);
    final.finish();
    return parts.join("");
  }
}
