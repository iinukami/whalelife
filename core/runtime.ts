/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { Context as Cordis } from "@cordisjs/core";
import { readFileSync } from "node:fs";
import { readdir, readFile, mkdir, stat } from "node:fs/promises";
import { join, basename, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { parse } from "yaml";
import { atomic } from "./memory.ts";
import type { Logger } from "./logger.ts";
import { PluginState, validPluginId } from "./plugin-state.ts";
import { PackageProgress } from "./package-progress.ts";
import { PluginEvents } from "./plugin-events.ts";
import { PluginProcess, pluginRuntimeOptions, type PluginRuntimeOptions } from "./plugin-process.ts";
import { DeferredSyncReply } from "./plugin-rpc.ts";
import { PluginHibernation, PluginWakeQueue, normalizeHibernation, hibernationFromRuntime, effectiveIdleMs, idleThresholdFields, pluginHibernationDeclaration, pluginHibernationUses, pluginHibernationEvents, type HibernationSettings } from "./plugin-hibernation.ts";
import { assertPluginCompatibility, PLUGIN_API_VERSION } from "./plugin-compatibility.ts";
import { OptionalServices } from "./optional-services.ts";
import { PersonaTransferRegistry } from "./persona-transfer.ts";
import { normalizeModelPreset } from "./model-config.ts";
import type { MarketplaceAPI, ModelPreset, ModelPresetsAPI } from "./plugin-api.ts";

/**
 * 休眠插件可以调用的只读查询：按「服务 → 方法」列明。
 * 不在表里的方法一被调用就把插件 pin 成常驻（「使用其他服务或依赖」）。
 */
const HIBERNATION_QUERY_METHODS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  models: ["list", "visionBinding"],
  personas: ["list"],
  sessions: ["list", "queueState"],
});

/**
 * 插件在清单顶层声明（hibernationUses: ["llm.chat"]）后可以放行的「服务.方法」：
 * 只列验证过的。声明只影响休眠资格，不增加调用权限；不在本表里的声明一律忽略（照旧 pin）。
 */
const HIBERNATION_DECLARABLE_METHODS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  llm: ["chat"],
});

/** 本插件的放行方法表：内置只读查询 + 清单里声明过且宿主允许的方法。 */
function hibernationQueriesFor(declared: Record<string, string[]>): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const [service, methods] of Object.entries(HIBERNATION_QUERY_METHODS)) result[service] = [...methods];
  for (const [service, methods] of Object.entries(declared)) {
    const allowed = HIBERNATION_DECLARABLE_METHODS[service];
    if (!allowed) continue;
    for (const method of methods) {
      if (!allowed.includes(method)) continue;
      result[service] ??= [];
      if (!result[service].includes(method)) result[service].push(method);
    }
  }
  return result;
}

/** 声明后睡着仍能收到、并以此唤醒插件的事件（宿主白名单：先只放渠道消息/回复两条）。 */
const HIBERNATION_WAKE_EVENTS: readonly string[] = Object.freeze(["channel/message", "channel/reply"]);

/** 本插件可唤醒的事件：清单声明过且在宿主白名单里的。 */
function hibernationEventsFor(declared: string[]): string[] {
  return declared.filter(name => HIBERNATION_WAKE_EVENTS.includes(name));
}

type MarketplaceHost = { plugin(id: string, signal: AbortSignal): MarketplaceAPI };
type ConfigWrites = {
  tail?: Promise<void>;
  replacing?: { owner: AbortSignal; readers: Set<() => void> };
};
const configKey = (target: string) => process.platform === "win32" ? target.toLowerCase() : target;

export class Runtime {
  readonly personaTransfers = new PersonaTransferRegistry();
  bus = new Cordis();
  records = new Map<string, any>();
  services = new Map<string, any>();
  root: string;
  logger: Logger;
  pluginState: PluginState;
  readonly packageRecoveryBlocks = new Map<string, string>();
  events: PluginEvents;
  private actions: Promise<unknown> = Promise.resolve();
  // Parallel apply() may finish out of order. Order global registrations by top-level directory.
  private scanTurns?: Map<string, Promise<void>>;
  private readonly loadingPaths = new Map<string, Promise<any>>();
  private readonly configWrites = new Map<string, ConfigWrites>();
  private closing = false;
  private managementLifetime = new AbortController();
  get packageSignal() { return this.managementLifetime.signal; }
  private packageCommit?: Promise<void>;
  readonly packageProgress = new PackageProgress();
  private packageReaders = new Set<Promise<unknown>>();
  private changingPlugins?: Promise<void>;
  get pendingPackageCommit() { return this.packageCommit; }
  private processOptions: ReturnType<typeof pluginRuntimeOptions>;
  private hibernation: HibernationSettings;
  private readonly wakeQueue = new PluginWakeQueue();
  private idleTimer?: NodeJS.Timeout;
  private idlePollInterval = 0;
  private optionalServices: OptionalServices;
  private marketplace?: MarketplaceHost;
  // Keep the host out of the named service registry: plugins may already provide
  // their own "marketplace" service, and must never receive the approval API.
  setMarketplace(host: MarketplaceHost) {
    if (this.marketplace) throw Error("插件商店已接入");
    this.marketplace = host;
  }
  beginClose() {
    this.closing = true;
    clearInterval(this.idleTimer);
    for (const record of this.records.values()) record.controller?.abort(Error("核心正在关闭"));
  }
  constructor(root: string, logger: Logger, options: PluginRuntimeOptions = {}) {
    this.root = root;
    this.logger = logger;
    this.processOptions = pluginRuntimeOptions(options);
    this.hibernation = hibernationFromRuntime(options);
    this.optionalServices = new OptionalServices((record, name) => {
      let at = record;
      while (at && !at.local?.has(name)) at = at.parent;
      at ??= this.records.get(this.services.get(name)?.owner);
      if (!at || at.manifest.builtin || at.status !== "active" || at.controller?.signal.aborted) return;
      const value = at.local.get(name);
      return value === undefined ? undefined : { owner: at, value };
    }, this.processOptions.callTimeoutMs, this.processOptions.stopTimeoutMs);
    this.pluginState = new PluginState(root);
    this.events = new PluginEvents(logger);
    this.bus.on("internal/error", (...args: any[]) =>
      logger.error("cordis 错误", args.map(String)),
    );
    const stop = this.bus.stop.bind(this.bus);
    this.bus.stop = async () => {
      this.beginClose();
      await stop();
      await Promise.allSettled([...this.records.values()].map((record) => record.execution?.close()));
    };
    this.scheduleIdle();
  }
  /**
   * 闲置轮询间隔：取「实际生效的最小阈值」的一半，夹在 1s–15s；没有生效的秒级阈值时保持旧的 15s。
   * 只算真能睡（有 hibernator、没被 pin、没设常驻）且正在跑的插件：清单声明 1 秒但用户选了全局 5 分钟，
   * 就按 5 分钟算——停用、重载、改选之后重新排（load / stop / setHibernation 都调 scheduleIdle）。
   */
  private idlePollMs() {
    if (!this.hibernation.enabled) return 15_000;
    let minimum = Infinity;
    for (const record of this.records.values()) {
      if (!record.hibernator || record.status !== "active" || record.hibernator.reason) continue;
      if (this.hibernation.alwaysOn.includes(record.id)) continue;
      const ms = effectiveIdleMs(this.hibernation, record.id as string,
        { idleMinutes: record.hibernationIdleMinutes, idleSeconds: record.hibernationIdleSeconds });
      if (ms < minimum) minimum = ms;
    }
    if (!Number.isFinite(minimum) || minimum >= 60_000) return 15_000;
    return Math.min(15_000, Math.max(1_000, Math.round(minimum / 2)));
  }
  private scheduleIdle() {
    clearInterval(this.idleTimer);
    this.idlePollInterval = this.idlePollMs();
    if (!this.closing && this.hibernation.enabled)
      this.idleTimer = setInterval(() => void this.collectIdle(), this.idlePollInterval).unref();
  }
  /** 休眠资格变了（刚被 pin 成常驻、撤销入口等）：重算间隔，真变了才重排定时器。 */
  private refreshIdlePoll() {
    if (this.closing || !this.hibernation.enabled) return;
    if (this.idlePollMs() === this.idlePollInterval) return;
    this.scheduleIdle();
  }
  hibernationSnapshot() {
    return [...this.records.values()].filter(r => !r.manifest.builtin).map(record => {
      const active = record.status === "active" && !record.controller?.signal.aborted;
      const sleep: PluginHibernation | undefined = record.hibernator;
      const reason = !active ? "插件未运行" : !sleep ? "插件未声明支持休眠" : sleep.reason;
      const id = record.id as string;
      const pluginIdleMinutes = Number.isSafeInteger(record.hibernationIdleMinutes) ? record.hibernationIdleMinutes as number : null;
      const pluginIdleSeconds = Number.isSafeInteger(record.hibernationIdleSeconds) ? record.hibernationIdleSeconds as number : null;
      // 阈值与快照来自同一份最终生效时间：出厂声明被撤掉后，这里跟着回落到全局。
      const threshold = idleThresholdFields(effectiveIdleMs(this.hibernation, id,
        { idleMinutes: pluginIdleMinutes ?? undefined, idleSeconds: pluginIdleSeconds ?? undefined }));
      return { id, state: active ? (sleep?.state ?? "running") : "inactive",
        eligible: !reason, reason, rssBytes: active ? (record.execution?.rssBytes ?? null) as number | null : null,
        parent: (record.parent?.id as string | undefined) ?? null,
        idleMinutes: threshold.idleMinutes,
        idleSeconds: threshold.idleSeconds,
        idleMode: this.hibernation.idleMinutesByPlugin[id]?.mode ?? "global",
        pluginIdleMinutes, pluginIdleSeconds };
    });
  }
  async setHibernation(settings: HibernationSettings) {
    this.hibernation = normalizeHibernation(settings);
    this.scheduleIdle();
    // Waking one broken extension must not block the rest or undo a saved choice.
    await Promise.allSettled([...this.records.values()].map(record => {
      if (record.status === "active" && (!settings.enabled || settings.alwaysOn.includes(record.id)))
        return record.hibernator?.resume();
    }));
  }
  async collectIdle(now = Date.now()) {
    const settings = this.hibernation;
    if (!settings.enabled || this.closing || this.packageCommit) return;
    await Promise.all([...this.records.values()].map(async record => {
      if (!record.hibernator || record.status !== "active" || settings.alwaysOn.includes(record.id)) return;
      try {
        const idleMs = effectiveIdleMs(settings, record.id as string,
          { idleMinutes: record.hibernationIdleMinutes, idleSeconds: record.hibernationIdleSeconds });
        await record.hibernator.collect(now, () => settings === this.hibernation && !this.packageCommit &&
          !this.closing && record.status === "active", idleMs);
      } catch (error) {
        if (!record.controller.signal.aborted) this.logger.warn("插件休眠检查失败", { id: record.id, error });
      }
    }));
  }
  get globalCallTimeoutMs() { return this.processOptions.callTimeoutMs; }
  /** 单插件的调用时长覆盖（毫秒）：只影响之后 reload 起来的插件进程，已运行的不变。 */
  setPluginCallTimeouts(callTimeouts: Record<string, number>) {
    this.processOptions = pluginRuntimeOptions({ ...this.processOptions, callTimeouts: { ...callTimeouts } });
  }
  /** 顶层插件的加载并发（下一次 scan 起生效；默认 1）。 */
  setScanConcurrency(concurrency: number) {
    this.processOptions = pluginRuntimeOptions({ ...this.processOptions, scanConcurrency: concurrency });
  }
  get scanConcurrency() { return this.processOptions.scanConcurrency ?? 1; }
  /** 各插件进程当前实际使用的调用时长（毫秒）：只在活动中的扩展插件上存在。 */
  activeCallTimeouts(): Record<string, number> {
    const result: Record<string, number> = {};
    for (const record of this.records.values())
      if (!record.manifest.builtin && record.status === "active" && typeof record.callTimeoutMs === "number")
        result[record.id] = record.callTimeoutMs;
    return result;
  }
  list() {
    return [...this.records.values()].map(
      ({ id, manifest, status, error }) => ({ ...manifest, id, status, error,
        enabled: manifest.builtin || this.pluginState.enabled(id), apiVersion: manifest.apiVersion ?? "1.x" }),
    );
  }
  listModelPresets(): (ModelPreset & { owner: string })[] {
    const result: (ModelPreset & { owner: string })[] = [];
    for (const record of this.records.values()) {
      if (record.status !== "active" || record.controller?.signal.aborted || !record.modelPresets) continue;
      for (const preset of record.modelPresets.values())
        result.push({ ...preset, types: [...preset.types], owner: record.id });
    }
    return result;
  }
  async builtin(id: string, value: any, setup?: (ctx: any) => any) {
    return this.load(
      id,
      {
        id,
        name: id,
        description: "核心服务",
        version: "0.1.0",
        builtin: true,
      },
      async (ctx: any) => {
        ctx.provide(id, value);
        await setup?.(ctx);
      },
    );
  }
  async scan() {
    return this.serial(async () => {
      const root = join(this.root, "plugins");
      await mkdir(root, { recursive: true });
      const dirs = (await readdir(root, { withFileTypes: true })).filter((dir) => dir.isDirectory());
      // Independent plugins still run in parallel. A failed directory must
      // release its turn without retrying anyone's initialization.
      const scanConcurrency = Math.max(1, Math.min(this.processOptions.scanConcurrency ?? 1, dirs.length || 1));
      if (scanConcurrency <= 1) {
        for (const dir of dirs) await this.scanDirectory(dir.name, join(root, dir.name));
      } else {
        let next = 0;
        let failure: { error: unknown } | undefined;
        const turns = this.scanTurns = new Map<string, Promise<void>>();
        let preceding = Promise.resolve();
        await Promise.all(Array.from({ length: scanConcurrency }, async () => {
          try {
            while (!failure && next < dirs.length) {
              const dir = dirs[next++];
              let release!: () => void;
              const done = new Promise<void>(resolve => { release = resolve; });
              turns.set(dir.name, preceding);
              void preceding.then(() => { turns.delete(dir.name); });
              preceding = Promise.all([preceding, done]).then(() => {});
              try {
                await this.scanDirectory(dir.name, join(root, dir.name));
              } finally {
                release();
              }
            }
          } catch (error) {
            // 停止取件，等其他在途目录退出后再让 serial 释放管理队列。
            failure ??= { error };
          }
        })).finally(() => { this.scanTurns = undefined; });
        if (failure) throw failure.error;
      }
      await this.resumeBlocked(scanConcurrency > 1 ? new Map(dirs.map((dir, i) => [dir.name, i])) : undefined);
    });
  }
  private serial<T>(task: () => Promise<T>, preparing = false): Promise<T> {
    const result = this.actions.then(async () => {
      // Package acquisition is still exclusive with all other writes. Only its
      // file/record switch needs to exclude readers. Other mutations do so immediately.
      if (preparing) {
        try { return await task(); }
        finally { this.packageProgress.clear(); }
      }
      let release!: () => void;
      this.changingPlugins = new Promise<void>(resolve => { release = resolve; });
      try {
        await this.drainPackageReaders();
        return await task();
      } finally {
        this.changingPlugins = undefined;
        release();
      }
    });
    this.actions = result.catch(() => {});
    return result;
  }
  private async scanDirectory(id: string, dir: string) {
    try {
      // Uninstall keeps the data directory. Only a directory with a program is a plugin.
      const entries = await readdir(dir);
      if (entries.includes("plugin.yaml") || entries.includes("index.ts")) await this.loadPath(id);
    } catch (error) {
      // Shutdown and a package transaction must still see failures and stop or roll back.
      if (this.closing || this.packageCommit) throw error;
      this.logger.error("插件目录加载失败，已跳过", { id, error });
    }
  }
  // Inspect only the files of previously active plugins. Importing even a module's
  // top level could perform an irreversible external action during a reversible trial.
  async checkInstalledPlugins(ids: string[]) {
    await this.pluginState.load();
    for (const id of ids) {
      try {
        if (!validPluginId(id) || !this.pluginState.enabled(id)) throw Error("无效或已停用");
        const dir = join(this.root, "plugins", id.split("/").join("/sub/"));
        this.validateManifest(parse(await readFile(join(dir, "plugin.yaml"), "utf8")), dir, id);
        if (!(await stat(join(dir, "index.ts"))).isFile()) throw Error("缺少插件入口文件");
      } catch (error: any) { throw Error(`插件 ${id} 预检失败：${error.message}`); }
    }
  }
  private validateManifest(manifest: any, dir: string, id: string) {
    for (const key of ["id", "name", "description", "version"])
      if (typeof manifest?.[key] !== "string") throw Error("manifest 缺少 " + key);
    if (manifest.id !== basename(dir)) throw Error("manifest ID 必须匹配目录");
    manifest.builtin = false;
    for (const [target, reason] of this.packageRecoveryBlocks)
      if (target === id || id.startsWith(target + "/")) throw Error(reason);
    assertPluginCompatibility(manifest);
    if (manifest.console?.groupChildren !== undefined && typeof manifest.console.groupChildren !== "boolean")
      throw Error("console.groupChildren 必须是布尔值");
    pluginHibernationDeclaration(manifest.hibernation);
    pluginHibernationUses(manifest.hibernationUses);
    pluginHibernationEvents(manifest.hibernationEvents);
    if (manifest.depends !== undefined && (!Array.isArray(manifest.depends) || manifest.depends.some((name: any) => typeof name !== "string")))
      throw Error("插件依赖必须是服务名称数组");
    if (manifest.optionalDepends !== undefined && (!Array.isArray(manifest.optionalDepends) || manifest.optionalDepends.some((name: any) =>
      typeof name !== "string" || !name.trim() || name.length > 200 || manifest.depends?.includes(name))))
      throw Error("optionalDepends 必须是非空服务名称数组，不能重复声明必需依赖");
  }
  async managePackages<T>(task: () => Promise<T>, mode: "read" | "prepare" | "write" = "write"): Promise<T> {
    this.packageSignal.throwIfAborted();
    if (mode === "read") {
      while (this.packageCommit || this.changingPlugins) await (this.packageCommit ?? this.changingPlugins);
      this.packageSignal.throwIfAborted();
      if (this.closing) throw Error("核心正在关闭");
      const result = Promise.resolve().then(task);
      this.packageReaders.add(result);
      try { return await result; }
      finally { this.packageReaders.delete(result); }
    }
    return this.serial(async () => {
      if (this.closing) throw Error("核心正在关闭");
      return task();
    }, mode === "prepare");
  }
  async drainPackageReaders() {
    await Promise.allSettled(this.packageReaders);
  }
  async finishManagement() {
    this.managementLifetime.abort(Error("核心正在关闭"));
    await this.actions;
    await this.drainPackageReaders();
  }
  // managePackages serializes callers. Protect the entire multi-plugin commit, including its rollback.
  beginPackageCommit() {
    let finish!: () => void;
    this.packageCommit = new Promise<void>(resolve => { finish = resolve; });
    return () => { this.packageCommit = undefined; finish(); };
  }
  private lookup(record: any, name: string) {
    let at = record;
    while (at) {
      if (at.local?.has(name)) return at.local.get(name);
      at = at.parent;
    }
    // 同一插件树仍可读取自己和父级的服务。跨树依赖要等提供者完成启动，
    // 否则 apply 在 provide 之后失败会留下已启动的消费者。
    const service = this.services.get(name);
    if (this.scanTurns && service && this.loadingPaths.has(service.owner)) return undefined;
    return service?.value;
  }
  private async children(record: any) {
    let dirs;
    try { dirs = await readdir(join(record.dir, "sub"), { withFileTypes: true }); }
    catch (error: any) { if (error.code === "ENOENT") return; throw error; }
    for (const child of dirs) {
      if (!child.isDirectory() || (Array.isArray(record.manifest.sub) && !record.manifest.sub.includes(child.name))) continue;
      const id = record.id + "/" + child.name;
      if (this.records.get(id)?.parent !== record) await this.scanDirectory(id, join(record.dir, "sub", child.name));
    }
  }
  async resumeBlocked(scanOrder?: ReadonlyMap<string, number>) {
    const rank = (id: string) => scanOrder?.get(id.split("/")[0]) ?? -1;
    let progress = true;
    while (progress) {
      progress = false;
      const records = [...this.records.values()];
      if (scanOrder) records.sort((a, b) => rank(a.id) - rank(b.id));
      for (const record of records) {
        if (record.status !== "blocked" || !record.dir || !this.pluginState.enabled(record.id)) continue;
        const parent = record.parent ? this.records.get(record.parent.id) : undefined;
        if (parent && parent.status !== "active") continue;
        const dependencies = new Set([...(record.manifest.depends ?? []),
          ...[...(record.dependencies ?? [])].filter((name) => !record.provided?.has(name)), ...(record.missingDependencies ?? [])]);
        if ([...dependencies].some((name) => this.lookup({ parent }, name as string) === undefined)) continue;
        const loaded = await this.loadPath(record.id);
        if (loaded.status === "active") progress = true;
      }
    }
  }
  async loadPath(id: string): Promise<any> {
    if (this.closing) throw Error("核心正在关闭");
    if (!validPluginId(id)) throw Error("插件 ID 无效");
    // Parallel ctx.plugin calls and directory discovery must share the entire
    // load, from manifest lookup through cleanup on failure. Siblings can run
    // independently, including when their parent is still in apply().
    const pending = this.loadingPaths.get(id);
    if (pending) {
      // A parent can reload before its first child lookup creates a record.
      // Finish that lookup, then let the new parent load its own child.
      const parent = id.includes("/") && this.records.get(id.slice(0, id.lastIndexOf("/")));
      const loaded = await pending;
      if (parent && loaded.parent !== parent && this.records.get(parent.id) === parent)
        return this.loadPath(id);
      return loaded;
    }
    if (this.records.get(id)?.status === "active") return this.records.get(id);
    const loading = this.loadInstalled(id);
    this.loadingPaths.set(id, loading);
    try { return await loading; }
    finally { this.loadingPaths.delete(id); }
  }
  private async loadInstalled(id: string) {
    const parts = id.split("/");
    const parent =
      parts.length > 1
        ? this.records.get(parts.slice(0, -1).join("/"))
        : undefined;
    const dir = join(this.root, "plugins", parts.join("/sub/"));
    let manifest: any;
    try {
      await this.pluginState.load();
      manifest = parse(await readFile(join(dir, "plugin.yaml"), "utf8"));
      this.validateManifest(manifest, dir, id);
      const enabled = this.pluginState.enabled(id);
      // ctx.plugin() exposes the child's initial status to its parent. Wait for
      // earlier trees only, never the parent itself or a later provider.
      if (enabled && this.scanTurns && manifest.depends?.some((name: string) =>
        this.lookup({ parent }, name) === undefined)) await this.scanTurns.get(parts[0]);
      const missing = (manifest.depends ?? []).filter((name: string) => this.lookup({ parent }, name) === undefined);
      const blocked = parts.length > 1 && (parent?.controller?.signal.aborted || !["active", "loading"].includes(parent?.status))
        ? "父插件未启用：" + parts.slice(0, -1).join("/")
        : missing.length ? "等待依赖：" + missing.join("、") : undefined;
      if (!enabled || blocked) {
        const record = { id, manifest, dir, parent, status: enabled ? "blocked" : "stopped",
          error: enabled ? blocked : undefined, dependencies: new Set(manifest.depends ?? []), local: new Map() };
        this.records.set(id, record);
        await this.children(record);
        return record;
      }
      if (parent?.hibernator) {
        // A separately installed child may arrive after the parent's first scan.
        await parent.hibernator.resume();
        if (this.records.get(parent.id) !== parent || parent.controller.signal.aborted)
          throw Error("父插件已停用");
        parent.hibernator.pin("需要管理子插件");
      }
      return await this.load(id, manifest, undefined, parent, dir, true);
    } catch (error: any) {
      this.logger.error("插件加载失败", { id, error });
      this.records.set(id, {
        id,
        manifest: manifest && typeof manifest === "object" ? { ...manifest, builtin: false } : { name: id },
        status: "failed",
        error: error?.message ?? String(error),
        dir,
        parent,
      });
      return this.records.get(id);
    }
  }
  async load(
    id: string,
    manifest: any,
    apply: any,
    parent?: any,
    dir?: string,
    isolated = false,
  ) {
    if (this.closing) throw Error("核心正在关闭");
    if (this.records.get(id)?.status === "active") return this.records.get(id);
    const tree = id.split("/")[0];
    const { callTimeouts, ...options } = this.processOptions;
    const callTimeoutMs = Object.hasOwn(callTimeouts, id) ? callTimeouts[id] : options.callTimeoutMs;
    const record: any = {
      id,
      callTimeoutMs,
      manifest,
      parent,
      dir,
      status: "loading",
      local: new Map(),
      dependencies: new Set(),
      missingDependencies: new Set(),
      provided: new Set(),
      pending: [],
    };
    this.records.set(id, record);
    const fail = (error: any) => {
      record.status = record.missingDependencies.size ? "blocked" : "failed";
      record.error = error?.message ?? String(error);
      this.logger.error("插件失败", { id, error });
    };
    let finish!: () => void;
    const complete = new Promise<void>((r) => (finish = r));
    record.fork = (parent?.cordis ?? this.bus).plugin(async (native: any) => {
      record.cordis = native;
      const controller = new AbortController();
      let generation: AbortController | undefined;
      record.controller = controller;
      controller.signal.addEventListener("abort", () => this.optionalServices.refresh(), { once: true });
      const alive = () => controller.signal.throwIfAborted();
      // Keep the worker's synchronous API: conflicts must throw at the call
      // site, before the plugin acts on success or chooses a fallback. Only
      // this worker waits, until earlier trees have finished or cleaned up.
      const registerInOrder = (install: () => unknown, local = false) => {
        const turn = isolated && !local && this.scanTurns?.get(tree);
        return turn ? record.execution.afterScanTurn(turn, controller.signal, install) : install();
      };
      const log = Object.freeze(Object.fromEntries(["log", "debug", "info", "warn", "error"].map((name) => [name, (...args: any[]) => (this.logger as any)[name](...args)])));
      native.effect(() => () => controller.abort(Error("插件已停用")));
      let pluginMemory: any;
      let pluginChannels: any;
      const facades = new Map<string, any>();
      const pin = (reason: string) => record.hibernator?.pin(reason);
      const hibernationQueries = hibernationQueriesFor(pluginHibernationUses(manifest.hibernationUses));
      const hibernationEvents = hibernationEventsFor(pluginHibernationEvents(manifest.hibernationEvents));
      const get = (name: string, strict = true) => {
        alive();
        // 只有明确列出的只读查询和声明放行的方法不让插件常驻。
        // 同一个服务既能查列表、也能注册长期回调（上下文提供器、人格转换器、渠道账号、游戏大厅），
        // 睡着后回调跟着进程一起没了，所以按服务和具体方法列明，不整组放开、不按方法名推断。
        if (!["web", "tools", "logger"].includes(name) && !hibernationQueries[name]) pin("使用其他服务或依赖");
        const value = this.lookup(record, name);
        if (value === undefined && strict) {
          record.missingDependencies.add(name);
          throw Error("依赖缺失：" + name);
        }
        if (value !== undefined) record.dependencies.add(name);
        if (name === "logger" && !manifest.builtin) return log;
        if (name === "approval" && !manifest.builtin) {
          if (!facades.has(name) && value) facades.set(name, Object.freeze({ request: (...args: any[]) => { alive(); return value.request(...args); } }));
          return facades.get(name);
        }
        if (name === "channels" && value?.plugin) {
          pluginChannels ??= value.plugin(id, (dispose: any) =>
            native.effect(() => dispose),
          );
          return pluginChannels;
        }
        if (name === "memory" && !manifest.builtin && value?.engine) {
          pluginMemory ??= value.engine.plugin(id, (dispose: any) =>
            native.effect(() => dispose),
          );
          return pluginMemory;
        }
        if (name === "facts" && !manifest.builtin)
          throw Error("事实管理服务仅供核心使用；插件使用memory接口");
        if (name === "chat" && !manifest.builtin)
          throw Error("请使用 ctx.sessions 调用带人格和记忆的会话");
        if (!manifest.builtin && ["web", "tools", "llm", "models", "personas", "sessions"].includes(name) && value) {
          if (facades.has(name)) return facades.get(name);
          let facade: any;
          const sleep: PluginHibernation | undefined = record.hibernator;
          if (name === "web") facade = {
            page: (path: string, handler: any, entry?: any) => {
              alive();
              const install = (run: any) => {
                const dispose = value.registerPlugin(id, controller.signal, "GET", path, run, entry);
                return native.effect(() => dispose);
              };
              return sleep ? sleep.page(path, handler, entry, install) : install(handler);
            },
            api: (path: string, handler: any) => {
              alive();
              const install = (run: any) => {
                const dispose = value.registerPlugin(id, controller.signal, "POST", path, run);
                return native.effect(() => dispose);
              };
              return sleep ? sleep.api(path, handler, install) : install(handler);
            },
          };
          const register = (mode: string) => (tool: any) => registerInOrder(() => {
            alive();
            const install = (input: any) => {
              const dispose = value[mode]({ ...input, owner: id, hostBuiltin: false }, controller.signal);
              return native.effect(() => dispose);
            };
            return sleep ? sleep.tool(mode, tool, install) : install(tool);
          });
          if (name === "tools") facade = {
            register: register("register"),
            registerTransient: register("registerTransient"),
            registerMultimodal: register("registerMultimodal"),
            list: () => { alive(); return structuredClone(value.list()); },
            call: (name: string, args: any, session: any, ...rest: any[]) => { alive(); sleep?.startupAction(); return value.call(name, args, { ...session, signal: AbortSignal.any([controller.signal, ...(session?.signal ? [session.signal] : [])]) }, ...rest); },
          };
          if (name === "llm") facade = { chat: (options: any) => {
            alive();
            const hud = record.hibernator;
            // 请求处理里的调用放行；请求之外的（初始化 / 异步回调）：首次启动保持常驻，唤醒后在请求发出前拦下。
            hud?.declareUse();
            hud?.beginUse();
            const run = () => value.chat({ ...options, signal: AbortSignal.any([controller.signal, ...(options.signal ? [options.signal] : [])]) });
            try {
              const pending = value.diagnostics?.enabled ? value.diagnostics.run({ plugin_id: id, purpose: "plugin_chat" }, run) : run();
              return Promise.resolve(pending).finally(() => hud?.endUse());
            } catch (error) { hud?.endUse(); throw error; }
          } };
          if (name === "models" || name === "personas") facade = { list: (...args: any[]) => { alive(); return value.list(...args); },
            ...(name === "models" ? { connection: (selected: string) => { alive(); return value.connection(selected); },
              visionBinding: () => { alive(); return value.visionBinding(); } } : {
              registerTransfer: (adapter: any) => {
                alive();
                const dispose = this.personaTransfers.register(id, manifest.name, controller.signal, adapter,
                  () => record.status === "active" && this.records.get(id) === record);
                return native.effect(() => dispose);
              },
            }) };
          if (name === "sessions") facade = value.plugin(id, controller.signal, callTimeoutMs);
          const queries = hibernationQueries[name];
          if (queries) {
            const guarded: any = {};
            for (const key of Object.keys(facade)) {
              const member = facade[key];
              guarded[key] = typeof member === "function"
                ? (...args: any[]) => {
                    if (!queries.includes(key)) { alive(); pin("使用其他服务或依赖"); }
                    return member.apply(facade, args);
                  }
                : member;
            }
            facade = guarded;
          }
          Object.freeze(facade); facades.set(name, facade); return facade;
        }
        return value;
      };
      // Only an atomic replacement already in progress can outlive its worker.
      // A queued save from the new worker must not hide that replacement.
      const pendingConfig = (target: string) => {
        const active = this.configWrites.get(configKey(target))?.replacing;
        if (!active || active.owner === (generation?.signal ?? controller.signal)) return;
        const signal = generation ? AbortSignal.any([controller.signal, generation.signal]) : controller.signal;
        return new Promise<void>((resolve, reject) => {
          const done = () => {
            active.readers.delete(done);
            signal.removeEventListener("abort", done);
            if (signal.aborted) reject(signal.reason);
            else resolve();
          };
          signal.throwIfAborted();
          active.readers.add(done);
          signal.addEventListener("abort", done, { once: true });
        });
      };
      const readConfigSync = (target: string) => {
        try {
          return JSON.parse(requireRead(target));
        } catch (error: any) {
          if (error.code !== "ENOENT")
            this.logger.warn("插件配置损坏，使用默认值", { id, error });
          return {};
        }
      };
      const config: any = (file = manifest.config ?? "config.json") => {
        alive();
        const target = configPath(file);
        const pending = isolated && pendingConfig(target);
        if (pending) return new DeferredSyncReply(pending.then(() => readConfigSync(target)));
        return readConfigSync(target);
      };
      const configPath = (file: string) => {
        const base = join(dir ?? join(this.root, "config"), "data");
        const target = resolve(base, file);
        if (!target.startsWith(base + "\\") && !target.startsWith(base + "/"))
          throw Error("配置路径越界");
        return target;
      };
      const requireRead = (file: string) => {
        try {
          return readFileSync(file, "utf8");
        } catch (error: any) {
          if (error.code !== "ENOENT")
            this.logger.warn("插件配置读取失败，使用默认值", { id, error });
          throw error;
        }
      };
      config.read = async (file = manifest.config ?? "config.json") => {
        alive();
        const worker = generation?.signal;
        try {
          const target = configPath(file);
          const pending = pendingConfig(target);
          if (pending) await pending;
          return JSON.parse(await readFile(target, "utf8"));
        } catch (error: any) {
          alive();
          worker?.throwIfAborted();
          if (error.code !== "ENOENT")
            this.logger.warn("插件配置损坏，使用默认值", { id, error });
          return {};
        }
      };
      config.save = async (file: string, value: any) => {
        alive();
        record.hibernator?.startupAction();
        const target = configPath(file);
        const key = configKey(target);
        const data = JSON.stringify(value, null, 2);
        const worker = generation?.signal;
        const queue: ConfigWrites = this.configWrites.get(key) ?? {};
        // A host-side rename (including its retries) can outlive the worker.
        // Order saves to this file across reloads without holding up stop or other files.
        const save = async () => {
          alive();
          worker?.throwIfAborted();
          await mkdir(join(target, ".."), { recursive: true });
          alive();
          worker?.throwIfAborted();
          const readers = new Set<() => void>();
          queue.replacing = { owner: worker ?? controller.signal, readers };
          try { await atomic(target, data); }
          finally {
            queue.replacing = undefined;
            // Success or failure: let the new worker read the actual file.
            for (const done of readers) done();
          }
        };
        const write = queue.tail ? queue.tail.then(save, save) : save();
        queue.tail = write;
        this.configWrites.set(key, queue);
        try { await write; }
        finally { if (queue.tail === write) this.configWrites.delete(key); }
      };
      // Each instance owns its entries, even across reloads of the same plugin ID.
      const modelPresets: ModelPresetsAPI = {
        register(input) {
          alive();
          pin("注册了模型预设");
          const preset = normalizeModelPreset(input);
          if (!record.modelPresets) {
            record.modelPresets = new Map<string, ModelPreset>();
            controller.signal.addEventListener("abort", () => record.modelPresets.clear(), { once: true });
          }
          const entries: Map<string, ModelPreset> = record.modelPresets;
          if (entries.has(preset.id)) throw Error("本插件已注册同名模型预设 ID");
          if (entries.size >= 32) throw Error("每个插件最多同时注册 32 个模型预设");
          entries.set(preset.id, preset);
          return () => { if (entries.get(preset.id) === preset) entries.delete(preset.id); };
        },
      };
      const ctx: any = {
        get,
        modelPresets: Object.freeze(modelPresets),
        optional: (name: string, listener: any) => {
          alive();
          pin("使用可选服务");
          return native.effect(() => this.optionalServices.watch(record, name, listener, (error) => {
            if (controller.signal.aborted || this.records.get(id) !== record) return;
            fail(error);
            void this.stop(id, true).catch((cleanup) => this.logger.error("可选服务消费者清理失败", { id, error: cleanup }));
          }));
        },
        logger: manifest.builtin ? this.logger : log,
        apiVersion: PLUGIN_API_VERSION,
        signal: controller.signal,
        config,
        provide: (name: string, value: any) => registerInOrder(() => {
          alive();
          pin("提供服务");
          if (record.local.has(name) || (!parent && this.services.has(name)))
            throw Error("服务重名：" + name);
          record.local.set(name, value);
          record.provided.add(name);
          if (!parent) this.services.set(name, { value, owner: id });
          native.effect(() => () => {
            record.local.delete(name);
            if (!parent && this.services.get(name)?.owner === id)
              this.services.delete(name);
            this.optionalServices.refresh();
          });
          this.optionalServices.refresh();
        }, !!parent),
        effect: (fn: any) => { alive(); return native.effect(fn); },
        on: (event: string, fn: any) => {
          alive();
          const guarded = async (...args: any[]) => {
            if (controller.signal.aborted) return;
            try {
              await fn(...args);
            } catch (error) {
              if (controller.signal.aborted || this.records.get(id) !== record) return;
              fail(error);
              await this.stop(id, true);
            }
          };
          // 清单里声明过、宿主也允许的事件（如 channel/message）：跟页面和写入接口一样当静态入口，
          // 睡着时宿主侧的订阅还在，事件来了先唤醒插件（重新 apply 接上 handler）再转发。
          if (record.hibernator && hibernationEvents.includes(event)) {
            const hibernator = record.hibernator;
            // native.effect 放进 install 里（跟页面 / 工具同一个写法）：只有首次安装入口时登记一次清理，
            // 醒来重绑只换 handler，不再每次多留一份清理回调（PR #187 复审：12 轮唤醒后 4→16）。
            const install = (proxy: any) => native.effect(() => this.events.on(event, proxy));
            return hibernator.event(event, guarded, install);
          }
          pin("需要持续接收事件");
          const dispose = this.events.on(event, guarded);
          return native.effect(() => dispose);
        },
        emit: (event: string, payload: any) => { alive();
          record.hibernator?.startupAction();
          if (!event.startsWith(`plugin:${id}:`) || event.length > 200) throw Error("插件只能发布 plugin:<自身ID>:<事件>，不能伪造核心事件");
          this.events.emit(event, payload);
        },
        plugin: (module: any) => {
          alive();
          pin("需要管理子插件");
          const task = Promise.resolve(module).then(async (mod) => {
            let target = mod.id;
            if (!target && dir) {
              for (const child of await readdir(join(dir, "sub"), {
                withFileTypes: true,
              })) {
                if (!child.isDirectory()) continue;
                const candidate = await import(
                  pathToFileURL(join(dir, "sub", child.name, "index.ts")).href
                );
                if (candidate.apply === mod.apply) {
                  target = child.name;
                  break;
                }
              }
            }
            if (!target) throw Error("无法确定子插件目录，请导出 id");
            alive(); // A delayed module must not register on a replacement parent.
            const child = await this.loadPath(id + "/" + target);
            return { id: child.id, status: child.status, error: child.error };
          });
          // A task can reject before apply returns. Observe it immediately, but
          // keep the original rejection for the caller and the startup wait.
          void task.catch(() => {});
          if (record.status === "loading") record.pending.push(task);
          // A child may be waiting for a dependency in an earlier tree.
          return registerInOrder(() => task);
        },
      };
      const market = this.marketplace;
      if (market && !manifest.builtin) {
        let facade: MarketplaceAPI | undefined;
        const active = () => {
          alive();
          // Both listing and applying packages can enter the same management
          // queue that is currently awaiting this plugin's apply() callback.
          if (record.status !== "active" || this.records.get(id) !== record)
            throw Error("请等待插件启用后再使用插件商店");
        };
        Object.defineProperty(ctx, "marketplace", { get: () => {
          alive();
          pin("使用插件商店");
          if (facade) return facade;
          const scoped = market.plugin(id, controller.signal);
          facade = Object.freeze<MarketplaceAPI>({
            async list(input) { active(); return scoped.list(input); },
            async status(requestId) { active(); return scoped.status(requestId); },
            async request(input) { active(); return scoped.request(input); },
          });
          return facade;
        } });
      }
      for (const name of [
        "tools",
        "llm",
        "memory",
        "approval",
        "channels",
        "web",
        "models",
        "personas",
        "sessions",
      ])
        Object.defineProperty(ctx, name, {
          get: () => {
            const service = get(name);
            if (!manifest.builtin) return service;
            if (name === "web")
              return {
                ...service,
                page: (...args: any[]) => {
                  const dispose = service.page(...args);
                  return native.effect(() => dispose);
                },
                api: (...args: any[]) => {
                  const dispose = service.api(...args);
                  return native.effect(() => dispose);
                },
              };
            if (name !== "tools") return service;
            return {
              register: (tool: any) => {
                const dispose = service.register({ ...tool, owner: id, hostBuiltin: true });
                return native.effect(() => dispose);
              },
              registerTransient: (tool: any) => {
                const dispose = service.registerTransient({ ...tool, owner: id, hostBuiltin: true });
                return native.effect(() => dispose);
              },
              registerMultimodal: (tool: any) => {
                const dispose = service.registerMultimodal({ ...tool, owner: id, hostBuiltin: true });
                return native.effect(() => dispose);
              },
              list: () => service.list(),
              call: (...args: any[]) => service.call(...args),
            };
          },
        });
      try {
        // Revoke the whole instance tree synchronously. Process cleanup still runs
        // in order, and stopping a child first detaches it from this parent.
        const parentSignal: AbortSignal | undefined = parent?.controller?.signal;
        if (parentSignal?.aborted) throw Error("父插件已停用");
        parentSignal?.addEventListener("abort", () => controller.abort(Error("父插件已停用")), {
          once: true, signal: controller.signal,
        });
        const hibernationDeclaration = pluginHibernationDeclaration(manifest.hibernation);
        if (isolated && hibernationDeclaration) {
          if (hibernationDeclaration.idleMinutes !== undefined) record.hibernationIdleMinutes = hibernationDeclaration.idleMinutes;
          if (hibernationDeclaration.idleSeconds !== undefined) record.hibernationIdleSeconds = hibernationDeclaration.idleSeconds;

          // 父插件开始停用或重载后（父级 controller 已取消），等待唤醒的子插件请求不再分发；
          // 慢兄弟在清理时也不能例外。
          const ancestorsValid = () => {
            for (let at = (record as any).parent; at; at = at.parent)
              if (at.controller?.signal.aborted || this.records.get(at.id) !== at) return false;
            return true;
          };
          const valid = () => !this.closing && !controller.signal.aborted && this.records.get(id) === record &&
            this.pluginState.enabled(id) && ancestorsValid();
          record.hibernator = new PluginHibernation({
            valid,
            execution: () => record.execution,
            start: () => this.wakeQueue.run(controller.signal, async () => {
              if (!valid()) throw Object.assign(Error("插件已停用"), { status: 503 });
              const current = parse(await readFile(join(dir!, "plugin.yaml"), "utf8"));
              this.validateManifest(current, dir!, id);
              if (!isDeepStrictEqual(manifest, current)) throw Error("插件清单已变化，请重新加载插件");
              if (!valid()) throw Object.assign(Error("插件已停用"), { status: 503 });
              await startProcess();
            }),
            retire: async execution => {
              generation?.abort(Error("插件进入休眠"));
              await execution.close();
              if (record.execution === execution) record.execution = undefined;
            },
            fault: error => fault(error),
            changed: () => this.refreshIdlePoll(),
          });
          if (manifest.sub !== undefined) pin("声明了子插件");
          if (manifest.optionalDepends?.length) pin("声明了可选服务");
        }
        const fault = (error: Error) => {
          if (this.records.get(id) !== record || controller.signal.aborted) return;
          fail(error);
          void this.stop(id, true).catch((cleanup) => this.logger.error("故障插件清理失败", { id, error: cleanup }));
        };
        const startProcess = async () => {
          alive();
          // The instance owns the host registrations. Only this worker's signal
          // expires on sleep, so the next worker receives a fresh one.
          let context = ctx;
          if (record.hibernator) {
            generation = new AbortController();
            context = Object.create(ctx, { signal: { value: AbortSignal.any([controller.signal, generation.signal]) } });
          }
          const execution = new PluginProcess(id, context, { ...options, callTimeoutMs }, error => {
            if (record.execution === execution) fault(error);
          });
          record.execution = execution;
          const startup = await execution.start(dir!);
          if (startup?.hasEffects) pin("持有需要清理的长期资源");
        };
        for (const name of manifest.depends ?? []) get(name);
        if (isolated) {
          native.effect(() => () => { void record.execution?.close(); });
          await startProcess();
          record.hibernator?.started();
        } else {
          if (typeof apply !== "function") throw Error("插件缺少 apply");
          await apply(ctx);
        }
        alive();
        record.status = "active";
        this.optionalServices.refresh();
        await Promise.all(record.pending);
        if (dir) await this.children(record);
        // 插件装上/重载后可按实际生效的阈值再排一次轮询（声明撤掉、改选都要回到 15 秒）
        this.scheduleIdle();
        this.logger.info("插件加载", { id });
      } catch (error) {
        fail(error);
        controller.abort(error);
      } finally {
        record.pending.length = 0;
        finish();
      }
    });
    await complete;
    if (["failed", "blocked"].includes(record.status)) {
      for (const child of this.records.values())
        if (child.parent === record && child.status === "active")
          await this.stop(child.id, true);
      record.hibernator?.dispose();
      await record.fork.dispose();
      await record.execution?.close();
    }
    return record;
  }
  async stop(id: string, internal = false, reason?: string) {
    const record = this.records.get(id);
    if (!record) throw Error("插件不存在");
    if (record.manifest.builtin && !internal) throw Error("内置插件不可卸载");
    if (record.stopping) return record.stopping;
    const loading = this.loadingPaths.get(id);
    const interrupted = record.status === "loading";
    record.stopping = (async () => {
    record.controller?.abort(Error("插件已停用"));
    record.hibernator?.dispose();
    for (const child of this.records.values())
      if (child.parent === record && (child.status === "active" || child.status === "loading"))
        await this.stop(child.id, true, "父插件未启用：" + id);
    await record.fork?.dispose();
    await record.execution?.close();
    // Closing the worker interrupts a pending start. Finish that attempt before
    // a reload can join it or its failure can overwrite the requested stop.
    if (loading) await loading;
    if (interrupted || record.status !== "failed") { record.status = "stopped"; record.error = undefined; }
    if (reason && this.pluginState.enabled(id)) { record.status = "blocked"; record.error = reason; }
    this.scheduleIdle();
    this.logger.info("插件卸载", { id });
    for (const other of this.records.values())
      if (
        // An ancestor may already be waiting for this child's cleanup.
        other.status === "active" && !other.stopping &&
        [...other.dependencies].some((n: any) => {
          let at = other;
          while (at) {
            if (at.local.has(n)) return false;
            at = at.parent;
          }
          return !this.services.has(n);
        })
      )
        await this.stop(other.id, true, "等待依赖恢复");
    })();
    return record.stopping;
  }
  async action(id: string, action: string, options?: { onlyIfActive?: boolean }) {
    this.packageSignal.throwIfAborted();
    return this.serial(async () => {
      if (this.closing) throw Error("核心正在关闭");
      if (!validPluginId(id)) throw Error("插件 ID 无效");
      const record = this.records.get(id);
      if (!record) throw Error("插件不存在");
      if (record?.manifest.builtin) throw Error("内置插件不可管理");
      if (!["stop", "start", "reload"].includes(action)) throw Error("操作无效");
      await this.pluginState.load();
      // 排队时看到的活动状态可能已被先执行的停用操作改变。
      if (action === "reload" && options?.onlyIfActive &&
          (record.status !== "active" || !this.pluginState.enabled(id))) return;
      if (action === "stop") {
        await this.pluginState.setEnabled(id, false);
        return this.stop(id);
      }
      if (action === "start") {
        if (record.parent && this.records.get(record.parent.id)?.status !== "active")
          throw Error("请先启用父插件：" + record.parent.id);
        await this.pluginState.setEnabled(id, true);
      }
      if (action === "reload" && record) await this.stop(id);
      let loaded = await this.loadPath(id);
      // A concurrent parent scan may have read the old disabled choice before
      // this start. Retry only that discovery, never a failed or interrupted start.
      const parent = loaded.parent;
      if (action === "start" && loaded.status === "stopped" && !loaded.stopping &&
          this.records.get(id) === loaded && this.pluginState.enabled(id) &&
          parent?.status === "active" && !parent.controller.signal.aborted && this.records.get(parent.id) === parent)
        loaded = await this.loadPath(id);
      await this.resumeBlocked();
      return loaded;
    });
  }
}
