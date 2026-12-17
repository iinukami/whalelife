/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
/**
 * 发送前提示词把关（插件可选接口）：
 * 一次对话真正调用模型前，依次交给已注册的插件预览/确认；插件返回 allow:false 时本轮不调用模型。
 * 插件失败、超时或停用时跳过并把决定权交回主干，不阻塞正常聊天。
 */
import { randomUUID } from "node:crypto";
import type { PromptExchangeEvent, PromptGateDecision, PromptGateHandler, PromptGateMessage, PromptGatePreview, PromptObserverHandler } from "./plugin-api.ts";

export class PromptGateCancelledError extends Error {
  readonly code = "PROMPT_REVOKED";
  constructor(reason?: string) {
    super(reason ? `已撤销发送提示词：${reason}` : "已撤销发送提示词（未调用模型）。");
    this.name = "PromptGateCancelledError";
  }
}

function previewContent(content: any): string {
  if (typeof content === "string") return content;
  if (content == null) return "";
  if (Array.isArray(content)) {
    return content.map((part: any) => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return String(part);
      if (part.type === "text" && typeof part.text === "string") return part.text;
      if (part.type === "image_url" || part.type === "image") return "[图片]";
      return JSON.stringify(part).slice(0, 2000);
    }).join("\n");
  }
  return JSON.stringify(content);
}

/** 把实际发给模型的消息转换成可序列化、无图片二进制/密钥的预览数据（正文完整保留）。 */
export function promptGateMessages(messages: any[]): PromptGateMessage[] {
  return (messages ?? []).map((message: any) => {
    const out: PromptGateMessage = {
      role: String(message?.role ?? "unknown"),
      content: previewContent(message?.content),
    };
    if (typeof message?.name === "string" && message.name) out.name = message.name;
    if (typeof message?.tool_call_id === "string" && message.tool_call_id) out.tool_call_id = message.tool_call_id;
    if (typeof message?.reasoning_content === "string" && message.reasoning_content) out.reasoning_content = message.reasoning_content;
    if (Array.isArray(message?.tool_calls) && message.tool_calls.length) {
      out.tool_calls = message.tool_calls.map((call: any) => ({
        name: String(call?.function?.name ?? call?.name ?? ""),
        arguments: String(call?.function?.arguments ?? call?.arguments ?? ""),
      }));
    }
    return out;
  });
}

/** 工具列表只保留名称和描述，供确认页展示；调用仍需模型按协议发起。 */
export function promptGateTools(tools: any[]): { name: string; description?: string }[] {
  return (tools ?? []).map((tool: any) => {
    const fn = tool?.function ?? tool;
    return {
      name: String(fn?.name ?? ""),
      ...(typeof fn?.description === "string" && fn.description ? { description: fn.description } : {}),
    };
  }).filter((tool) => tool.name);
}

/** 插件进程侧的确认回调包装：取消信号到达时立即结束等待，不让宿主卡在提示词上。 */
export async function readPromptGateHandler(
  handler: PromptGateHandler,
  input: PromptGatePreview & { signal: AbortSignal },
): Promise<PromptGateDecision> {
  const { signal } = input;
  if (signal?.aborted) return { allow: false, reason: "已取消" };
  let cancel = () => {};
  const cancelled = new Promise<PromptGateDecision>((resolve) => {
    cancel = () => resolve({ allow: false, reason: "已取消" });
  });
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    const decided = await Promise.race([cancelled, Promise.resolve().then(() => handler(input))]);
    if (typeof decided === "boolean") return { allow: decided };
    if (!decided || typeof decided !== "object" || typeof (decided as any).allow !== "boolean") {
      throw new Error("提示词把关回调返回值无效");
    }
    const reason = typeof (decided as any).reason === "string" ? (decided as any).reason.trim().slice(0, 200) : "";
    const messages = Array.isArray((decided as any).messages) ? sanitizeEditedMessages((decided as any).messages) : undefined;
    return { allow: (decided as any).allow, ...(reason ? { reason } : {}), ...(messages?.length ? { messages } : {}) };
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
}

type Entry = { plugin: string; handler: PromptGateHandler; signal: AbortSignal };

export class PromptGates {
  private entries = new Map<string, Entry>();

  get size() { return this.entries.size; }

  register(plugin: string, lifetime: AbortSignal, handler: PromptGateHandler) {
    lifetime.throwIfAborted();
    if (typeof handler !== "function") throw Error("请提供提示词把关回调函数");
    if (this.entries.has(plugin)) throw Error("同一插件只能注册一个提示词把关回调");
    const controller = new AbortController();
    const entry: Entry = { plugin, handler, signal: controller.signal };
    this.entries.set(plugin, entry);
    const dispose = () => {
      if (this.entries.get(plugin) !== entry) return;
      this.entries.delete(plugin);
      lifetime.removeEventListener("abort", dispose);
      controller.abort(Error("插件已停用"));
    };
    lifetime.addEventListener("abort", dispose, { once: true });
    return dispose;
  }

  /** 等待所有把关插件处理；任一插件明确 allow:false 则抛出 PromptGateCancelledError；返回编辑后的消息（若有）。 */
  async review(
    input: Omit<PromptGatePreview, "receivedAt">,
    requestSignal: AbortSignal,
    skip: (plugin: string, reason: string) => void,
  ): Promise<PromptGateMessage[] | undefined> {
    const entries = [...this.entries.values()].sort((a, b) => a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0);
    let replacement: PromptGateMessage[] | undefined;
    for (const entry of entries) {
      requestSignal.throwIfAborted();
      if (entry.signal.aborted) continue;
      const signal = AbortSignal.any([requestSignal, entry.signal]);
      let decision: PromptGateDecision;
      try {
        decision = await readPromptGateHandler(entry.handler, { ...input, receivedAt: new Date().toISOString(), signal });
      } catch (error) {
        if (requestSignal.aborted) throw requestSignal.reason ?? error;
        if (entry.signal.aborted) continue;
        skip(entry.plugin, "回调异常或返回值无效");
        continue;
      }
      if (requestSignal.aborted) throw requestSignal.reason ?? Error("已取消");
      if (entry.signal.aborted) continue;
      if (!decision.allow) throw new PromptGateCancelledError(decision.reason);
      if (Array.isArray(decision.messages) && decision.messages.length) replacement = decision.messages;
    }
    return replacement;
  }
}

const PROMPT_ROLES = new Set(["system", "user", "assistant", "tool"]);

function sanitizeEditedMessages(input: any[]): PromptGateMessage[] | undefined {
  if (!Array.isArray(input) || !input.length) return undefined;
  const out: PromptGateMessage[] = [];
  for (const message of input) {
    if (!message || typeof message !== "object") return undefined;
    const role = String(message.role ?? "");
    if (!PROMPT_ROLES.has(role)) return undefined;
    if (typeof message.content !== "string") return undefined;
    const item: PromptGateMessage = { role, content: message.content };
    if (typeof message.name === "string" && message.name) item.name = message.name;
    if (typeof message.tool_call_id === "string" && message.tool_call_id) item.tool_call_id = message.tool_call_id;
    if (typeof message.reasoning_content === "string" && message.reasoning_content) item.reasoning_content = message.reasoning_content;
    if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
      item.tool_calls = message.tool_calls.map((call: any) => ({
        name: String(call?.name ?? ""), arguments: String(call?.arguments ?? ""),
      }));
    }
    out.push(item);
  }
  return out;
}

/**
 * 把用户在纯文本预览里编辑后的消息应用到实际请求：内容未变的块保留原 ChatMessage（图片/工具调用等元数据不丢），
 * 改过的块按文本替换内容并保留原角色元数据；如果消息数量/角色序列被改，则按编辑后的简单消息发送。
 */
export function applyPromptEdits(original: any[], preview: PromptGateMessage[], edited: PromptGateMessage[]): any[] {
  if (!Array.isArray(edited) || !edited.length) return original;
  if (edited.length === original.length && edited.every((message, index) => message.role === preview[index]?.role)) {
    return edited.map((message, index) => {
      if (message.content === preview[index].content) return original[index];
      const orig = original[index];
      if (orig && typeof orig === "object" && orig.role === message.role) return { ...orig, content: message.content };
      return { role: message.role, content: message.content };
    });
  }
  return edited.map((message) => ({ role: message.role, content: message.content }));
}

/** 模型返回的原始数据快照：完整保留可用 JSON 表达的实际字段（text/reasoning_content/toolCalls/usage 等）。 */
export function promptReplySnapshot(reply: any): Record<string, unknown> {
  try {
    const json = JSON.stringify(reply);
    if (json !== undefined) return JSON.parse(json);
  } catch {
    // 不可序列化的字段不参与通知，避免影响模型回复。
  }
  return { text: typeof reply?.text === "string" ? reply.text : "" };
}

type ObserverEntry = { plugin: string; handler: PromptObserverHandler; signal: AbortSignal };

/** 静默观察者：只把实际请求与模型返回数据异步送给插件，不等待、不修改、异常不影响聊天。 */
export class PromptObservers {
  private entries = new Map<string, ObserverEntry>();

  get size() { return this.entries.size; }

  register(plugin: string, lifetime: AbortSignal, handler: PromptObserverHandler) {
    lifetime.throwIfAborted();
    if (typeof handler !== "function") throw Error("请提供提示词观察回调函数");
    if (this.entries.has(plugin)) throw Error("同一插件只能注册一个提示词观察回调");
    const controller = new AbortController();
    const entry: ObserverEntry = { plugin, handler, signal: controller.signal };
    this.entries.set(plugin, entry);
    const dispose = () => {
      if (this.entries.get(plugin) !== entry) return;
      this.entries.delete(plugin);
      lifetime.removeEventListener("abort", dispose);
      controller.abort(Error("插件已停用"));
    };
    lifetime.addEventListener("abort", dispose, { once: true });
    return dispose;
  }

  /** 通知所有观察者（按插件 ID 排序）；不等待插件完成，异常只记跳过不泄露原文。 */
  notify(event: PromptExchangeEvent, skip: (plugin: string, reason: string) => void): void {
    if (!this.entries.size) return;
    const entries = [...this.entries.values()].sort((a, b) => a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0);
    for (const entry of entries) {
      if (entry.signal.aborted) continue;
      let snapshot: PromptExchangeEvent;
      try {
        snapshot = JSON.parse(JSON.stringify(event));
      } catch {
        continue;
      }
      Promise.resolve().then(() => entry.handler(snapshot)).catch(() => {
        if (!entry.signal.aborted) skip(entry.plugin, "回调异常或返回值无效");
      });
    }
  }
}


function confirmationPreview(input: any): PromptGatePreview {
  const text = (value: any) => value === undefined || value === null ? "" : String(value);
  const provider = input?.provider && typeof input.provider === "object"
    ? {
        ...(input.provider.id !== undefined ? { id: text(input.provider.id) } : {}),
        ...(input.provider.name !== undefined ? { name: text(input.provider.name) } : {}),
        ...(input.provider.model !== undefined ? { model: text(input.provider.model) } : {}),
      }
    : undefined;
  return {
    sessionId: text(input?.sessionId),
    personaId: text(input?.personaId),
    personaName: text(input?.personaName),
    ...(input?.channel !== undefined ? { channel: text(input.channel) } : {}),
    round: Number.isSafeInteger(input?.round) ? input.round : 0,
    ...(provider && Object.keys(provider).length ? { provider } : {}),
    messages: Array.isArray(input?.messages) ? input.messages.map((message: any) => ({
      role: text(message?.role),
      content: text(message?.content),
      ...(message?.name !== undefined ? { name: text(message.name) } : {}),
      ...(message?.tool_call_id !== undefined ? { tool_call_id: text(message.tool_call_id) } : {}),
      ...(message?.reasoning_content !== undefined ? { reasoning_content: text(message.reasoning_content) } : {}),
      ...(Array.isArray(message?.tool_calls) ? { tool_calls: message.tool_calls.map((call: any) => ({
        name: text(call?.name), arguments: text(call?.arguments),
      })) } : {}),
    })) : [],
    tools: Array.isArray(input?.tools) ? input.tools.map((tool: any) => ({
      name: text(tool?.name),
      ...(tool?.description !== undefined ? { description: text(tool.description) } : {}),
    })).filter((tool: any) => tool.name) : [],
    receivedAt: text(input?.receivedAt) || new Date().toISOString(),
  };
}

type PendingConfirmation = { id: string; preview: PromptGatePreview; finish: (decision: PromptGateDecision) => void };
export type ConfirmationDecision = { ok: true } | { ok: false; error: string };

/** 主控制台聊天页的提示词确认队列：把预览推给已连接的 /ws/chat，用户点发送/撤销后返回决定。 */
export class PromptConfirmations {
  private pending = new Map<string, PendingConfirmation>();
  private watchers = new Set<(message: any) => void>();

  get size() { return this.pending.size; }

  attach(send: (message: any) => void) {
    this.watchers.add(send);
    for (const entry of this.pending.values()) this.post(send, { type: "prompt_confirm", id: entry.id, preview: entry.preview });
    return () => { this.watchers.delete(send); };
  }

  private post(send: (message: any) => void, message: any) {
    try { send(message); } catch { /* 客户端已断开 */ }
  }

  private broadcast(message: any) {
    for (const send of [...this.watchers]) this.post(send, message);
  }

  request(preview: any, options: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<PromptGateDecision> {
    const signal = options.signal;
    if (signal?.aborted) return Promise.resolve({ allow: false, reason: "请求已取消" });
    const timeoutMs = Number.isFinite(options.timeoutMs) && Number(options.timeoutMs) > 0
      ? Math.min(Number(options.timeoutMs), 30 * 60 * 1000) : 5 * 60 * 1000;
    const id = randomUUID();
    const clean = confirmationPreview(preview);
    return new Promise<PromptGateDecision>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (decision: PromptGateDecision) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.pending.delete(id);
        this.broadcast({ type: "prompt_confirm_closed", id });
        resolve(decision);
      };
      const onAbort = () => finish({ allow: false, reason: "请求已取消" });
      this.pending.set(id, { id, preview: clean, finish });
      signal?.addEventListener("abort", onAbort, { once: true });
      timer = setTimeout(() => finish({ allow: false, reason: "等待确认超时，已撤销发送" }), timeoutMs);
      timer.unref?.();
      this.broadcast({ type: "prompt_confirm", id, preview: clean });
    });
  }

  decide(id: unknown, action: unknown, editedMessages?: unknown): ConfirmationDecision {
    if (typeof id !== "string" || !id) return { ok: false, error: "缺少提示词 ID" };
    if (action !== "send" && action !== "cancel") return { ok: false, error: "操作必须是 send 或 cancel" };
    const entry = this.pending.get(id);
    if (!entry) return { ok: false, error: "该提示词已处理或已过期" };
    if (action === "send") {
      let messages: PromptGateMessage[] | undefined;
      if (editedMessages !== undefined) {
        messages = sanitizeEditedMessages(editedMessages as any[]);
        if (!messages) return { ok: false, error: "编辑后的提示词消息格式无效" };
      }
      entry.finish({ allow: true, ...(messages ? { messages } : {}) });
    } else entry.finish({ allow: false, reason: "用户撤销了本次发送" });
    return { ok: true };
  }

  cancelAll(reason = "已取消") {
    for (const entry of [...this.pending.values()]) entry.finish({ allow: false, reason });
  }
}
