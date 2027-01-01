/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";

const messages = {
  permission_deny: ["工具权限已关闭", "检查当前会话、渠道及该工具的权限。"],
  permission_ask: ["需要审批，当前无法执行", "普通工具暂不支持弹窗审批。请核对该工具的权限和用途。"],
  channel_scope: ["超出本轮渠道工具范围", "核对渠道、账号和本轮允许的工具名单。"],
  task_scope: ["超出任务范围或授权已失效", "检查发起任务的插件是否允许调用此工具。"],
  tool_changed: ["工具注册已变化", "检查插件是否已停用、重载或更新。此次调用未执行。"],
  tool_stopped: ["工具已停止", "查看插件状态。如涉及外部操作，请先核对实际结果。"],
  tool_unavailable: ["工具当时不可用", "检查插件是否已安装、启用并成功加载该工具。"],
  timeout: ["工具调用超时", "查看插件或服务状态。超时后操作仍可能完成，请先核对结果。"],
  cancelled: ["工具调用已取消或中断", "查看任务与插件状态。已执行的操作可能仍然有效。"],
  tool_rejected: ["工具调用被拒绝", "核对调用范围、权限和插件状态，档案未记录具体原因。"],
  tool_failed: ["工具执行失败", "查看插件状态和本地日志。如涉及外部操作，请核对回执再决定是否重试。"],
};

type Code = keyof typeof messages;
type Failure = { ts: string; tool: string; plugin?: string; code: Code; reason: string; advice: string };
type Page = { items: Failure[]; scanned: number; next_before: string | null; incomplete?: boolean };
export type FailureOptions = { before?: string; limit?: number };

// A tool name supplied only by the model may itself contain private material.
// Never guess from error text, payloads, plugin receipts, or an unfinished run.
function project(row: any, secrets: string[]): Failure | undefined {
  const data = row?.data;
  if (!data || typeof data !== "object" ||
      !(row.kind === "tool_rejected" || (row.kind === "tool_result" && data.ok === false))) return;
  const label = data.diagnosis || data.failure;
  const code: Code = typeof label === "string" && Object.hasOwn(messages, label) ? label as Code
    : row.kind === "tool_rejected" ? "tool_rejected" : "tool_failed";
  const [reason, advice] = messages[code];
  const safe = (s: unknown, pattern: RegExp) =>
    typeof s === "string" && pattern.test(s) && !secrets.some(secret => secret && s.includes(secret));
  const plugin = safe(data.plugin, /^(?=.{1,200}$)[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/) ? data.plugin : undefined;
  // Older tool_result entries have no plugin id. A verdict proves registration.
  const known = plugin || (row.kind === "tool_result" && ["allow", "ask", "deny"].includes(data.permission));
  const tool = known && safe(data.tool, /^[A-Za-z0-9_.-]{1,128}$/) ? data.tool : "未知工具";
  const ts = typeof row.ts === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(row.ts) ? row.ts : "";
  return { ts, tool, ...(plugin && { plugin }), code, reason, advice };
}

const runId = /^\d{17}_[a-f0-9]{32}$/;
const runsPerPage = 50;
const blockBytes = 128 * 1024;
const pageBytes = 4 * 1024 * 1024;

export async function readToolFailures(directory: () => Promise<string>, options: FailureOptions,
  secrets: string[], signal?: AbortSignal): Promise<Page> {
  signal?.throwIfAborted();
  if (!options || typeof options !== "object" || Array.isArray(options) ||
      Object.keys(options).some(key => key !== "limit" && key !== "before"))
    throw Object.assign(Error("工具诊断分页参数无效"), { status: 400 });
  const { limit = 20, before } = options;
  const [cursor, until, ...extra] = typeof before === "string" ? before.split(".") : [];
  if (!Number.isInteger(limit) || limit < 1 || limit > 50 ||
      (before !== undefined && (!runId.test(cursor) || extra.length ||
        (until !== undefined && (!/^[1-9]\d{0,15}$/.test(until) || !Number.isSafeInteger(Number(until)))))))
    throw Object.assign(Error("工具诊断分页参数无效"), { status: 400 });
  const page: Page = { items: [], scanned: 0, next_before: null };
  let root;
  try { root = await directory(); }
  catch (error: any) { if (error.code === "ENOENT") return page; throw error; }

  // Bound memory even for years of history. Only keep enough ids for this page.
  const ids: string[] = [];
  for await (const entry of await opendir(root)) {
    signal?.throwIfAborted();
    if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue;
    const id = entry.name.slice(0, -6);
    if (!runId.test(id) || (cursor && (id > cursor || (id === cursor && !until)))) continue;
    if (ids.length > runsPerPage && id <= ids[runsPerPage]) continue;
    ids.push(id);
    ids.sort().reverse();
    if (ids.length > runsPerPage + 1) ids.pop();
  }
  let budget = pageBytes;
  for (const id of ids) {
    signal?.throwIfAborted();
    if (page.scanned === runsPerPage || budget < blockBytes) {
      page.next_before = ids[page.scanned - 1];
      break;
    }
    page.scanned++;
    const path = join(root, id + ".jsonl");
    let file;
    try {
      const stat = await lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) { page.incomplete = true; continue; }
      file = await open(path, "r");
      const live = await file.stat();
      if (!live.isFile() || live.ino !== stat.ino || live.dev !== stat.dev || live.nlink !== 1) {
        page.incomplete = true;
        continue;
      }
      let end = id === cursor && until ? Number(until) : live.size;
      if (end > live.size) { page.incomplete = true; continue; }
      while (end > 0) {
        signal?.throwIfAborted();
        if (budget < blockBytes) { page.next_before = id + "." + end; return page; }
        const size = Math.min(end, blockBytes), start = end - size;
        const { buffer, bytesRead } = await file.read(Buffer.allocUnsafe(size), 0, size, start);
        signal?.throwIfAborted();
        budget -= size;
        if (bytesRead !== size) { page.incomplete = true; break; }
        // Only parse complete lines. Leave the leading partial line for the next block.
        let right = buffer.lastIndexOf(10);
        if (right !== size - 1) page.incomplete = true;
        while (right > 0) {
          const left = buffer.lastIndexOf(10, right - 1);
          if (left < 0 && start > 0) break;
          if (right > left + 1) {
            try {
              const item = project(JSON.parse(buffer.toString("utf8", left + 1, right)), secrets);
              if (item && page.items.length >= limit) { page.next_before = id + "." + (start + right + 1); return page; }
              if (item) page.items.push(item);
            } catch { page.incomplete = true; }
          }
          right = left;
        }
        if (start && (right < 0 || right === size - 1)) { page.incomplete = true; break; }
        end = start ? start + right + 1 : 0;
      }
    } catch {
      signal?.throwIfAborted();
      page.incomplete = true;
    } finally { await file?.close(); }
  }
  return page;
}
