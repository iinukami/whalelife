/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { pluginInvocation } from "./plugin-invocation.ts";
import { validPluginId } from "./plugin-state.ts";
import type { PluginProcess } from "./plugin-process.ts";

/**
 * 单个插件的闲置时间档（旧版能读的兼容形状）：跟随出厂默认（plugin），或自填分钟（custom）。
 * 单插件自定义秒数另存 plugin_runtime.idleSecondsByPlugin（与 idleMinutesByPlugin 平级，旧版忽略）。
 * 没登记 = 跟随全局。
 */
export type PluginIdleMode = { mode: "plugin" } | { mode: "custom"; idleMinutes: number };
export type HibernationSettings = {
  enabled: boolean;
  idleMinutes: number;
  /** 全局秒级闲置阈值（1–86400）：设了它就优先于 idleMinutes；缺省表示只按分钟。 */
  idleSeconds?: number;
  alwaysOn: string[];
  idleMinutesByPlugin: Record<string, PluginIdleMode>;
  /** 单插件自定义秒数（1–86400）：跟 idleMinutesByPlugin 里那条兼容分钟成对出现。 */
  idleSecondsByPlugin: Record<string, number>;
};

/** 插件清单里的 hibernation 声明：true（没有出厂阈值），或 { idleMinutes } / { idleSeconds }。 */
export type HibernationDeclaration = { idleMinutes?: number; idleSeconds?: number };

const validIdleMinutesValue = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= 1440;
const validIdleSecondsValue = (v: unknown): v is number =>
  Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= 86400;
/** 秒数在旧版能读的分钟表里留的那个兼容值：向上取整，至少 1 分钟。 */
export function compatIdleMinutes(seconds: number) { return Math.max(1, Math.ceil(seconds / 60)); }

export function pluginHibernationDeclaration(value: unknown): HibernationDeclaration | undefined {
  if (value === undefined || value === false) return undefined;
  if (value === true) return {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("hibernation 必须是 true 或 { idleMinutes / idleSeconds }");
  if (Object.keys(value).some(key => key !== "idleMinutes" && key !== "idleSeconds"))
    throw Error("hibernation 只支持 idleMinutes / idleSeconds 两项");
  const { idleMinutes, idleSeconds } = value as { idleMinutes?: unknown; idleSeconds?: unknown };
  if (idleMinutes !== undefined && !validIdleMinutesValue(idleMinutes))
    throw Error("hibernation.idleMinutes 须为 1–1440 的整数");
  if (idleSeconds !== undefined && !validIdleSecondsValue(idleSeconds))
    throw Error("hibernation.idleSeconds 须为 1–86400 的整数");
  const declaration: HibernationDeclaration = {};
  if (idleMinutes !== undefined) declaration.idleMinutes = idleMinutes as number;
  if (idleSeconds !== undefined) declaration.idleSeconds = idleSeconds as number;
  return declaration;
}

/**
 * 插件清单顶层的 hibernationUses：声明会调用的「服务.方法」（如 "llm.chat"）。
 * 只影响休眠资格（是否把插件固定为常驻），不增加调用权限；放不放行由宿主的方法表定。
 * 放顶层、不放进 hibernation 里：旧宿主会忽略不认识的顶层字段，不会因此加载失败。
 */
export function pluginHibernationUses(value: unknown): Record<string, string[]> {
  if (value === undefined) return {};
  if (!Array.isArray(value) || value.length > 16 || value.some(entry => typeof entry !== "string"))
    throw Error("hibernationUses 必须是「服务.方法」字符串数组（最多 16 项）");
  const result: Record<string, string[]> = {};
  for (const entry of value as string[]) {
    const match = /^([A-Za-z][A-Za-z0-9_-]*)\.([A-Za-z][A-Za-z0-9_]*)$/.exec(entry.trim());
    if (!match) throw Error(`hibernationUses 项 ${JSON.stringify(entry)} 须为「服务.方法」`);
    const [, service, method] = match;
    result[service] ??= [];
    if (!result[service].includes(method)) result[service].push(method);
  }
  return result;
}

/**
 * 插件清单顶层的 hibernationEvents：声明会订阅、睡着后仍要收的「事件名」（如 "channel/message"）。
 * 只影响休眠资格（是否把插件固定为常驻），不增加任何权限；能不能唤醒由宿主的可唤醒事件表定。
 * 放顶层、不放进 hibernation 里：旧宿主会忽略不认识的顶层字段，不会因此加载失败。
 */
export function pluginHibernationEvents(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 16 || value.some(entry =>
      typeof entry !== "string" || entry.length > 100 || !/^[A-Za-z][A-Za-z0-9_/-]*$/.test(entry)))
    throw Error("hibernationEvents 必须是事件名字符串数组（最多 16 项）");
  return [...new Set(value as string[])];
}
type ParsedIdle = { mode: "plugin" } | { mode: "custom"; idleMinutes: number } | { mode: "custom"; idleSeconds: number };

function parseIdleEntry(value: unknown): ParsedIdle {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("插件休眠设置无效：单插件闲置时间格式不对");
  const { mode, idleMinutes, idleSeconds } = value as { mode?: unknown; idleMinutes?: unknown; idleSeconds?: unknown };
  const keys = Object.keys(value);
  if (mode === "plugin") {
    if (keys.some(key => key !== "mode"))
      throw Error("插件休眠设置无效：跟随出厂默认时不能填分钟数");
    return { mode: "plugin" };
  }
  if (mode === "custom" && keys.every(key => key === "mode" || key === "idleMinutes" || key === "idleSeconds")) {
    if (idleSeconds !== undefined && idleMinutes === undefined && validIdleSecondsValue(idleSeconds))
      return { mode: "custom", idleSeconds: idleSeconds as number };
    if (idleMinutes !== undefined && idleSeconds === undefined && validIdleMinutesValue(idleMinutes))
      return { mode: "custom", idleMinutes: idleMinutes as number };
  }
  throw Error("插件休眠设置无效，请检查开关、空闲分钟数（1–1440）、空闲秒数（1–86400）、常驻插件列表和单插件闲置时间");
}

export type IdleOverrides = {
  idleMinutesByPlugin: Record<string, PluginIdleMode>;
  idleSecondsByPlugin: Record<string, number>;
};

/**
 * 单插件闲置时间表：缺省为空表。旧写法（{ mode: "custom", idleSeconds }）读进来就换成
 * "平级秒数 + 兼容分钟" 两笔，磁盘上永远不再出现秒数塞在 idleMinutesByPlugin 里。
 */
export function normalizeIdleOverrides(value: unknown): IdleOverrides {
  const result: IdleOverrides = { idleMinutesByPlugin: {}, idleSecondsByPlugin: {} };
  if (value === undefined) return result;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("插件休眠设置无效：单插件闲置时间格式不对");
  for (const [id, setting] of Object.entries(value)) {
    if (!validPluginId(id)) throw Error("插件休眠设置无效：单插件闲置时间格式不对");
    const parsed = parseIdleEntry(setting);
    if (parsed.mode === "plugin") result.idleMinutesByPlugin[id] = parsed;
    else if ("idleSeconds" in parsed) {
      result.idleSecondsByPlugin[id] = parsed.idleSeconds;
      result.idleMinutesByPlugin[id] = { mode: "custom", idleMinutes: compatIdleMinutes(parsed.idleSeconds) };
    } else result.idleMinutesByPlugin[id] = parsed;
  }
  return result;
}

function normalizeIdleSecondsMap(value: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (value === undefined) return result;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("插件休眠设置无效，请检查开关、空闲分钟数（1–1440）、空闲秒数（1–86400）、常驻插件列表和单插件闲置时间");
  for (const [id, seconds] of Object.entries(value)) {
    if (!validPluginId(id) || !validIdleSecondsValue(seconds))
      throw Error("插件休眠设置无效，请检查开关、空闲分钟数（1–1440）、空闲秒数（1–86400）、常驻插件列表和单插件闲置时间");
    result[id] = seconds as number;
  }
  return result;
}

export function normalizeHibernation(value: unknown = {}): HibernationSettings {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !["enabled", "idleMinutes", "idleSeconds", "alwaysOn", "idleMinutesByPlugin", "idleSecondsByPlugin"].includes(key)))
    throw Error("插件休眠配置无效");
  const { enabled = false, idleMinutes = 5, idleSeconds, alwaysOn = [], idleMinutesByPlugin } =
    value as Partial<HibernationSettings>;
  if (typeof enabled !== "boolean" || !validIdleMinutesValue(idleMinutes) ||
      !Array.isArray(alwaysOn) || !alwaysOn.every(validPluginId) || new Set(alwaysOn).size !== alwaysOn.length)
    throw Error("插件休眠设置无效，请检查开关、空闲分钟数（1–1440）和常驻插件列表");
  // 秒级阈值可选：null 与缺省都表示不设，回落到分钟；给了就必须是 1–86400 的整数。
  if (idleSeconds !== undefined && idleSeconds !== null && !validIdleSecondsValue(idleSeconds))
    throw Error("插件休眠设置无效：空闲秒数（1–86400）须为整数");
  const seconds = idleSeconds === undefined || idleSeconds === null ? undefined : idleSeconds as number;
  const overrides = normalizeIdleOverrides(idleMinutesByPlugin);
  const pluginSeconds = { ...overrides.idleSecondsByPlugin, ...normalizeIdleSecondsMap((value as Record<string, unknown>).idleSecondsByPlugin) };
  const minutes = { ...overrides.idleMinutesByPlugin };
  // 有单插件秒数就必有成对的兼容分钟：旧版只读 idleMinutesByPlugin，也要拿到一个说得通的值。
  for (const [id, value] of Object.entries(pluginSeconds))
    minutes[id] = { mode: "custom", idleMinutes: compatIdleMinutes(value) };
  return { enabled, idleMinutes, ...(seconds === undefined ? {} : { idleSeconds: seconds }),
    alwaysOn: [...alwaysOn], idleMinutesByPlugin: minutes, idleSecondsByPlugin: pluginSeconds };
}

/**
 * 磁盘上的 plugin_runtime 读成完整设置。旧版（v0.1.34）严格检查 hibernation 的键，
 * 所以秒级阈值与单插件闲置时间都跟 hibernation 平级存放：hibernation 里只有它认识的三个键。
 * 单插件秒数只在同 id 的兼容分钟对得上时才认：旧版改过分钟或清掉覆盖，秒数就作废。
 */
export function hibernationFromRuntime(runtime: unknown): HibernationSettings {
  const bag = runtime && typeof runtime === "object" && !Array.isArray(runtime) ? runtime as Record<string, unknown> : {};
  const stored = normalizeHibernation(bag.hibernation);
  const seconds = bag.idleSeconds;
  // 全局秒数与当时的全局分钟成对（idleSecondsCompatMinutes）：旧版只改 hibernation.idleMinutes，
  // 改过之后残留的秒数就对不上，作废——别让它重新取得优先权。没有配对记录的旧数据照旧认秒数。
  const compat = bag.idleSecondsCompatMinutes;
  const settings = seconds !== undefined && seconds !== null && validIdleSecondsValue(seconds) &&
      (compat === undefined || compat === stored.idleMinutes)
    ? normalizeHibernation({ ...stored, idleSeconds: seconds as number }) : stored;
  const overrides = normalizeIdleOverrides(bag.idleMinutesByPlugin);
  const secondsByPlugin: Record<string, number> = { ...overrides.idleSecondsByPlugin };
  const raw = bag.idleSecondsByPlugin;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [id, value] of Object.entries(raw)) {
      if (!validPluginId(id) || !validIdleSecondsValue(value)) continue;
      const paired = overrides.idleMinutesByPlugin[id];
      if (paired?.mode === "custom" && paired.idleMinutes === compatIdleMinutes(value as number))
        secondsByPlugin[id] = value as number;
    }
  }
  return { ...settings, idleMinutesByPlugin: overrides.idleMinutesByPlugin, idleSecondsByPlugin: secondsByPlugin };
}

/**
 * 写回磁盘用的形状：hibernation 只放旧版认识的三个键；全局秒级阈值、单插件偏好和单插件秒数
 * 平级外置，没有对应偏好时不写这些键。
 */
export function hibernationToRuntime(settings: HibernationSettings) {
  const hibernation = { enabled: settings.enabled, idleMinutes: settings.idleMinutes, alwaysOn: [...settings.alwaysOn] };
  const overrides = settings.idleMinutesByPlugin ?? {};
  const seconds = settings.idleSecondsByPlugin ?? {};
  const stored: {
    hibernation: typeof hibernation;
    idleSeconds?: number;
    idleSecondsCompatMinutes?: number;
    idleMinutesByPlugin?: Record<string, PluginIdleMode>;
    idleSecondsByPlugin?: Record<string, number>;
  } = { hibernation };
  if (settings.idleSeconds !== undefined) {
    stored.idleSeconds = settings.idleSeconds;
    // 跟当时的全局分钟成对：旧版改过全局分钟后（hibernation.idleMinutes 变了），这份秒数就不再认。
    stored.idleSecondsCompatMinutes = settings.idleMinutes;
  }
  if (Object.keys(overrides).length) stored.idleMinutesByPlugin = overrides;
  if (Object.keys(seconds).length) stored.idleSecondsByPlugin = seconds;
  return stored;
}

/**
 * 该插件实际生效的闲置毫秒数：单插件自定义秒数 > 自定义分钟 > 插件出厂声明 > 全局；
 * 每一档里 idleSeconds 优先于 idleMinutes。decl 兼容旧调用传的出厂分钟数。
 */
export function effectiveIdleMs(settings: HibernationSettings, id: string,
  decl?: HibernationDeclaration | number | null): number {
  const customSeconds = settings.idleSecondsByPlugin?.[id];
  if (customSeconds !== undefined) return customSeconds * 1000;
  const setting = settings.idleMinutesByPlugin[id];
  if (setting?.mode === "custom") return setting.idleMinutes * 60_000;
  const declared = typeof decl === "number" ? decl * 60_000
    : decl?.idleSeconds !== undefined ? decl.idleSeconds * 1000
    : decl?.idleMinutes !== undefined ? decl.idleMinutes * 60_000
    : undefined;
  if (setting?.mode === "plugin" && declared !== undefined) return declared;
  return settings.idleSeconds !== undefined ? settings.idleSeconds * 1000 : settings.idleMinutes * 60_000;
}

/** 快照里的两个兼容字段都从这份最终生效时间算：整分钟时 idleSeconds 为 null。 */
export function idleThresholdFields(ms: number) {
  return { idleMinutes: Math.max(1, Math.ceil(ms / 60_000)), idleSeconds: ms % 60_000 === 0 ? null : Math.round(ms / 1000) };
}

// Forking many workers at once can stall unrelated RPCs on the host event loop.
// One queue per runtime, one slot per shared wake, never per tool or page call.
export const maxConcurrentWakes = 4;
// 等唤醒结束后继续收请求体的上限；到点还没收完就照常交给处理器（它边读边处理）。
const REQUEST_SETTLE_MS = 1000;
// 读完最后一字节（complete）不等于客户端还在：客户端早已断开时，宿主常要下一轮 I/O 读才看到 RST。
// 收完后再留一小段安静期，期间看到取消（signal 中止）就不把请求交给处理器。
const REQUEST_QUIET_MS = 30;
export class PluginWakeQueue {
  private active = 0;
  private waiting = new Set<() => void>();

  async run(signal: AbortSignal, start: () => Promise<void>) {
    signal.throwIfAborted();
    if (this.active < maxConcurrentWakes) {
      ++this.active;
    } else {
      await new Promise<void>((resolve, reject) => {
        const admit = () => {
          signal.removeEventListener("abort", cancel);
          resolve();
        };
        const cancel = () => {
          this.waiting.delete(admit);
          reject(signal.reason);
        };
        this.waiting.add(admit);
        signal.addEventListener("abort", cancel, { once: true });
      });
    }
    try {
      signal.throwIfAborted();
      await start();
    } finally {
      // Hand the slot directly to the oldest live waiter before admitting new work.
      const next = this.waiting.values().next().value;
      if (next) {
        this.waiting.delete(next);
        next();
      } else --this.active;
    }
  }
}

const pluginStopped = () => Object.assign(Error("插件已停用"), { status: 503 });
type Handler = (...args: any[]) => any;
type Entry = { signature: unknown; handler?: Handler; dispose: () => void };
type SleepHost = {
  valid(): boolean;
  execution(): PluginProcess | undefined;
  start(): Promise<void>;
  retire(process: PluginProcess): Promise<void>;
  fault(error: Error): void;
  /** 休眠资格变了（例如刚被 pin 成常驻）：宿主据此重算轮询间隔。 */
  changed?(): void;
};

/** Lives for one enabled installation, across multiple isolated process generations.
 * Keep the original authorized registrations in place, never reinsert them at the tail. */
export class PluginHibernation {
  private host: SleepHost;
  private entries: Entry[] = [];
  private stage: "initial" | "running" | "sleeping-pending" | "sleeping" | "waking" = "initial";
  private pinned?: string;
  private checking = false;
  private transition?: Promise<void>;
  private rebound = 0;
  private calls = 0;
  private readonly handlers = new Set<string>();
  private wakeCount = 0;
  private uses = 0;
  private activity = 0;
  private lastUsed = Date.now();

  constructor(host: SleepHost) { this.host = host; }
  get state() { return this.stage === "initial" ? "running" : this.stage; }
  get reason() { return this.pinned ?? (!this.entries.length ? "没有可唤醒的静态入口" : undefined); }
  started() {
    this.stage = "running";
    this.lastUsed = Date.now();
  }
  startupAction() {
    if (this.stage !== "running") this.pin("初始化包含写入或外部动作");
  }
  /**
   * 模型调用（llm.chat）的入口判定，适用于新旧清单。
   * 只放行本插件仍在处理的入口派生的调用。初始化任务与其他请求并发时不能借用它们的身份。
   * 请求之外（初始化、它起的异步任务、定时器）：
   *   首次启动（还没睡过）→ pin「初始化包含写入或外部动作」，整只插件保持常驻（不再醒来重调）；
   *   唤醒之后 → 在请求发出前拦下（每次醒来重跑初始化都会多花一笔钱）。
   */
  declareUse() {
    const id = pluginInvocation.getStore();
    if (id && this.handlers.has(id)) return;
    if (this.wakeCount === 0) { this.pin("初始化包含写入或外部动作"); return; }
    throw Error("唤醒时插件在请求之外调用了模型（初始化？），已拦下、未发出请求");
  }
  /** 模型调用在途时不睡，结束后重新计时。 */
  beginUse() { ++this.uses; ++this.activity; }
  endUse() { if (this.uses > 0) --this.uses; this.lastUsed = Date.now(); }
  pin(reason: string) {
    if (this.stage === "sleeping-pending" || this.stage === "sleeping") throw Error("插件正在休眠");
    const first = this.pinned === undefined;
    this.pinned ??= reason;
    if (first) this.host.changed?.();
    if (this.stage === "waking") throw Error("唤醒时插件契约发生变化：" + reason);
  }

  tool(mode: string, tool: any, install: (tool: any) => () => void) {
    const { run, ...metadata } = tool;
    return this.register([mode, metadata], run, proxy => install({ ...metadata, run: proxy }));
  }
  page(path: string, handler: Handler, entry: unknown, install: (handler: Handler) => () => void) {
    return this.register(["page", path, entry], handler, install);
  }
  api(path: string, handler: Handler, install: (handler: Handler) => () => void) {
    return this.register(["api", path], handler, install);
  }
  /** 声明过、宿主也允许的可唤醒事件：跟页面/写入接口一样是静态入口，睡着时宿主侧的订阅会先唤醒再转发。 */
  event(name: string, handler: Handler, install: (handler: Handler) => () => void) {
    return this.register(["event", name], handler, proxy => install(proxy));
  }
  private register(signature: unknown, handler: Handler, install: (proxy: Handler) => () => void) {
    if (this.stage === "waking") {
      const index = this.rebound++;
      const original = this.entries[index];
      if (!original || !isDeepStrictEqual(signature, original.signature)) this.pin("静态入口或权限不一致");
      original.handler = handler;
      return this.remover(index);
    }
    if (this.stage !== "initial") this.pin("运行中动态注册了入口");
    if (this.pinned) return install(handler);
    let snapshot: unknown;
    try { snapshot = structuredClone(signature); }
    catch {
      this.pin("入口含动态属性");
      return install(handler);
    }
    const index = this.entries.length;
    const dispose = install(this.proxy(index));
    this.entries.push({ signature: snapshot, handler, dispose });
    return this.remover(index);
  }
  private remover(index: number) {
    return () => {
      const entry = this.entries[index];
      if (!entry) return;
      // 正常休眠时进程要退，插件在 ctx.signal 的 abort 里常会调用 ctx.on 返回的解除函数（off()）。
      // 那时候宿主侧的入口必须留着——它同时就是唤醒入口；丢掉以后消息来了也叫不醒。
      // 真正的停用 / 重载 / 失败清理不走这里：由 dispose() 统一把宿主侧入口撤掉归零。
      if (this.stage === "sleeping-pending" || this.stage === "sleeping") return;
      this.pin("运行中撤销了入口");
      entry.dispose();
      entry.handler = undefined;
    };
  }
  /** 停用、重载或失败清理时调用：把宿主侧留着的入口（事件订阅等）一并撤掉、归零。
   * 休眠时入口是留着唤醒用的，但插件真没了就不能留。 */
  dispose() {
    const entries = this.entries;
    this.entries = [];
    for (const entry of entries) {
      entry.handler = undefined;
      try { entry.dispose(); } catch { /* 撤不掉也不能挡住停用 */ }
    }
  }
  private proxy(index: number) {
    return async (...args: any[]) => {
      ++this.calls;
      ++this.activity;
      try {
        const signal = (args.length === 3 ? args[2] : args[1])?.signal;
        signal?.throwIfAborted();
        if (this.stage !== "initial" && this.stage !== "running") await this.waitForWake(signal, args[0]);
        signal?.throwIfAborted();
        if (!this.host.valid()) throw pluginStopped();
        const handler = this.entries[index].handler;
        if (!handler) throw Error("插件入口已失效");
        // Old plugins may first acquire llm inside this handler. Their manifest
        // determines residency, not whether the handler has a live identity.
        // Allocate only after wake. The import/apply chain must never inherit
        // the waiting caller, and work left behind after return must expire.
        const id = randomUUID();
        this.handlers.add(id);
        try { return await pluginInvocation.run(id, handler, ...args); }
        finally { this.handlers.delete(id); }
      } finally {
        this.lastUsed = Date.now();
        --this.calls;
      }
    };
  }

  /**
   * 等待唤醒时让宿主继续读请求体：套接字一停，客户端中途断开主机要等到有人读才看得到，
   * 唤醒完成后会把已取消的请求照常交给处理器。读下的字节留在请求流里，处理器照常读。
   */
  private async waitForWake(signal: AbortSignal | undefined, input: any) {
    const socket = input?.socket;
    if (typeof input?.on !== "function" || typeof socket?.resume !== "function") return await this.resume();
    const probe = () => {
      try { if (!socket.destroyed && socket.isPaused?.()) socket.resume(); } catch {}
    };
    probe();
    const timer = setInterval(probe, 50);
    const stop = () => clearInterval(timer);
    signal?.addEventListener("abort", stop, { once: true });
    try { await this.resume(); } finally { stop(); signal?.removeEventListener("abort", stop); }
    await this.settleRequest(signal, input, probe);
  }

  /**
   * 唤醒等完了，请求体可能还没收完：这时客户端早就断开的话，宿主也要把余下的字节读进来才看得见。
   * 收完或看见断开为止（有上限，慢传照旧交出去流式读）；断开后由调用方 throwIfAborted 拦下。
   * 读缓冲一满、解析器就暂停套接字，所以每来一个 chunk 就马上再 resume 一次：6/8 MiB 待读数据
   * 十几毫秒就收完（5 ms 一次的探测要 1 秒多，到点就会把请求交出去）。没有新字节时按 5 ms 歇着。
   */
  private async settleRequest(signal: AbortSignal | undefined, input: any, probe: () => void) {
    const deadline = Date.now() + REQUEST_SETTLE_MS;
    let waited = false;
    let buffered = -1;
    while (!signal?.aborted && input.complete === false && Date.now() < deadline) {
      waited = true;
      probe();
      const length = typeof input.readableLength === "number" ? input.readableLength : undefined;
      if (length === undefined || length === buffered) await new Promise(resolve => setTimeout(resolve, 5));
      else { buffered = length; await new Promise(resolve => setImmediate(resolve)); }
    }
    // 刚读完最后一字节时客户端早就断开的话，断开要到下一轮 I/O 才会被看到（实测约 2 ms）：
    // 收完后再留一段安静期，期间见到取消就走上面那条 abort 路，不再交给处理器。
    if (!waited || signal?.aborted) return;
    const quiet = Date.now() + REQUEST_QUIET_MS;
    while (!signal?.aborted && Date.now() < quiet) {
      probe();
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  }

  async collect(now: number, allowed: () => boolean, idleMs: number) {
    const execution = this.host.execution();
    if (!execution || this.stage !== "running" || this.checking || this.reason || this.calls || this.uses ||
        now - this.lastUsed < idleMs || !allowed() || !this.host.valid()) return;
    const activity = this.activity;
    this.checking = true;
    try {
      const result = await execution.idleCheck();
      // A request, stop, update or settings change can win the race with the probe.
      if (this.activity !== activity || this.calls || this.reason || !allowed() || !this.host.valid() ||
          this.host.execution() !== execution) return;
      if (result === "resident") return this.pin("持有长期资源或监听器");
      if (result !== "ready") { this.lastUsed = Date.now(); return; }
      this.stage = "sleeping-pending";
      this.transition = this.sleep(execution);
      await this.transition;
    } finally { this.checking = false; }
  }
  private async sleep(execution: PluginProcess) {
    await this.host.retire(execution);
    for (const entry of this.entries) entry.handler = undefined;
    this.stage = "sleeping";
  }
  async resume(): Promise<void> {
    if (this.stage === "sleeping-pending") await this.transition;
    if (!this.host.valid()) throw pluginStopped();
    if (this.stage === "sleeping") {
      this.stage = "waking";
      this.transition = this.wake();
    }
    if (this.stage === "waking") await this.transition;
  }
  private async wake() {
    try {
      this.rebound = 0;
      ++this.wakeCount;
      await this.host.start();
      if (!this.host.valid()) throw pluginStopped();
      if (this.pinned || this.rebound !== this.entries.length)
        throw Error("唤醒时插件入口不一致，请重新加载插件" + (this.pinned ? "（" + this.pinned + "）" : ""));
      this.started();
    } catch (error) {
      if (this.host.valid()) this.host.fault(error instanceof Error ? error : Error(String(error)));
      throw error;
    }
  }
}
