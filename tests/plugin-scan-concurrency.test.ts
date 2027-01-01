/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { Runtime } from "../core/runtime.ts";
import { boot, prepareHostTrial } from "../core/index.ts";
import { Tools } from "../core/tools.ts";
import { Logger } from "../core/logger.ts";
import { ModelConfig } from "../core/model-config.ts";
import { startWeb } from "../core/web.ts";
import { PluginProcess, pluginRuntimeOptions } from "../core/plugin-process.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

test("插件加载并发：默认 1，接受 1–16 的整数，越界或非整数拒绝", () => {
  assert.equal(pluginRuntimeOptions().scanConcurrency, 1);
  assert.equal(pluginRuntimeOptions({ scanConcurrency: 4 }).scanConcurrency, 4);
  assert.equal(pluginRuntimeOptions({ scanConcurrency: 16 }).scanConcurrency, 16);
  assert.throws(() => pluginRuntimeOptions({ scanConcurrency: 0 }), /scanConcurrency/);
  assert.throws(() => pluginRuntimeOptions({ scanConcurrency: 17 }), /scanConcurrency/);
  assert.throws(() => pluginRuntimeOptions({ scanConcurrency: 1.5 }), /scanConcurrency/);
});

async function fixture(t: TestContext, scanConcurrency: number) {
  const root = await temporaryDirectory("whale-scan-concurrency-");
  const logger: any = { secrets: [], log() {}, debug() {}, info() {}, warn() {}, error() {} };
  const runtime = new Runtime(root, logger, { scanConcurrency });
  t.after(() => runtime.bus.stop());
  async function plugin(id: string, body = "", depends: string[] = [], optionalDepends: string[] = []) {
    const dir = join(root, "plugins", id.split("/").join("/sub/"));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "plugin.yaml"), JSON.stringify({ id: id.split("/").at(-1), name: id, description: "fixture", version: "1.0.0", depends, optionalDepends }));
    await writeFile(join(dir, "index.ts"), `export async function apply(ctx) { ${body} }`);
  }
  return { runtime, logger, plugin };
}

test("插件加载并发：scanConcurrency 3 时顶层插件照样全部加载，setScanConcurrency 改得动读数", { timeout: 30000 }, async (t) => {
  const { runtime, logger, plugin } = await fixture(t, 3);
  const tools = new Tools(logger);
  await runtime.builtin("tools", tools);
  await runtime.bus.start();
  runtime.setPluginCallTimeouts({ alpha: 12345 });
  runtime.setScanConcurrency(3);
  assert.throws(() => runtime.setScanConcurrency(24), /scanConcurrency/);
  for (const id of ["alpha", "beta", "gamma"]) {
    await plugin(id, `
      ctx.tools.register({ name: "${id}_ping", description: "fixture", schema: { type: "object", properties: {} }, danger: "safe",
        async run() { return "${id}"; } });
    `);
  }
  await runtime.scan();
  for (const id of ["alpha", "beta", "gamma"]) assert.equal(runtime.records.get(id)?.status, "active");
  assert.deepEqual([...tools.entries.keys()].sort(), ["alpha_ping", "beta_ping", "gamma_ping"]);
  assert.equal(runtime.scanConcurrency, 3);
  assert.equal(runtime.activeCallTimeouts().alpha, 12345);
  runtime.setScanConcurrency(1);
  assert.equal(runtime.scanConcurrency, 1);
});

function barrier() {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  return { ready, release };
}

for (const fail of [false, true]) test(`同名服务按目录顺序发布，首个提供者${fail ? "失败" : "成功"}，不重跑初始化`, { timeout: 30000 }, async t => {
  const { runtime, plugin } = await fixture(t, 4);
  const first = barrier(), second = barrier(), optional = barrier();
  const calls: string[] = [], started: string[] = [];
  await runtime.builtin("probe", {
    start(id: string) { started.push(id); },
    async waitFirst() { await first.ready; },
    async waitSecond() { first.release(); await second.ready; },
    attempting() { second.release(); },
    note(value: string) { calls.push(value); if (value.startsWith("optional:")) optional.release(); },
  });
  await runtime.bus.start();
  // Signal before the synchronous call. Waiting for beta to return from
  // provide would make alpha depend on its own registration decision.
  await plugin("alpha", `
    const probe = ctx.get("probe");
    await probe.start("alpha");
    ${fail ? "" : "await probe.waitSecond();"}
    ctx.provide("source", { read: () => "alpha" });
    ${fail ? 'await probe.waitSecond(); throw Error("failed after provide");' : ""}
  `);
  await plugin("beta", `
    const probe = ctx.get("probe");
    await probe.start("beta");
    await probe.waitFirst();
    probe.attempting();
    ctx.provide("extra", {});
    ctx.provide("source", { read: () => "beta" });
  `);
  await plugin("reader", 'await ctx.get("probe").note("required:" + await ctx.get("source").read());', ["source"]);
  await plugin("watcher", `ctx.optional("source", async binding => {
    if (binding) await ctx.get("probe").note("optional:" + await binding.service.read());
  });`, [], ["source"]);
  await runtime.scan();
  const owner = fail ? "beta" : "alpha";
  assert.equal(runtime.services.get("source")?.owner, owner);
  assert.equal(runtime.services.has("extra"), fail);
  assert.deepEqual(started.sort(), ["alpha", "beta"]);
  await optional.ready;
  assert.deepEqual(calls.sort(), ["optional:" + owner, "required:" + owner]);
});

test("并发扫描在注册处抛出重名错误，插件可捕获降级且不会写入成功标记", { timeout: 30000 }, async t => {
  const { runtime, plugin, logger } = await fixture(t, 2);
  const tools = new Tools(logger);
  const ready = barrier();
  await runtime.builtin("probe", { wait: () => ready.ready, start: ready.release });
  await runtime.builtin("tools", tools);
  await runtime.bus.start();
  const tool = 'ctx.tools.register({ name: "source_search", description: "test", schema: {}, danger: "safe", run() {} });';
  await plugin("alpha", 'await ctx.get("probe").wait(); ctx.provide("source", {}); ' + tool);
  await plugin("beta", `
    ctx.get("probe").start();
    try {
      ctx.provide("source", {});
      await ctx.config.save("registered.json", { activated: true });
    } catch (error) {
      if (!error.message.includes("服务重名")) throw error;
      ctx.provide("fallback", {});
    }
    try { ${tool} } catch (error) {
      if (!error.message.includes("工具重名")) throw error;
      ctx.provide("tool_fallback", {});
    }
  `);
  await runtime.scan();
  assert.equal(runtime.services.get("source")?.owner, "alpha");
  assert.equal(tools.entries.get("source_search")?.owner, "alpha");
  assert.equal(runtime.services.get("fallback")?.owner, "beta");
  assert.equal(runtime.services.get("tool_fallback")?.owner, "beta");
  await assert.rejects(readFile(join(runtime.root, "plugins/beta/data/registered.json")), { code: "ENOENT" });
});

for (const fail of [false, true]) test(`先注册工具再提供服务，前序插件${fail ? "失败后接管" : "优先"}`, { timeout: 30000 }, async t => {
  const { runtime, plugin, logger } = await fixture(t, 2);
  const tools = new Tools(logger);
  const ready = barrier();
  await runtime.builtin("tools", tools);
  await runtime.builtin("probe", { wait: () => ready.ready, start: ready.release });
  await runtime.bus.start();
  const install = `
    ctx.tools.register({ name: "source_search", description: "test", schema: {}, danger: "safe", run() {} });
    ctx.provide("source", {});
  `;
  await plugin("alpha", 'await ctx.get("probe").wait();' + install + (fail ? 'throw Error("failed");' : ""));
  await plugin("beta", 'ctx.get("probe").start();' + install);
  await runtime.scan();
  const owner = fail ? "beta" : "alpha";
  assert.equal(tools.entries.get("source_search")?.owner, owner);
  assert.equal(runtime.services.get("source")?.owner, owner);
  assert.equal(runtime.records.get(owner)?.status, "active");
});

test("父插件首次等待子插件时可使用前序目录提供的依赖", { timeout: 30000 }, async t => {
  const { runtime, plugin } = await fixture(t, 2);
  const requested = barrier();
  await runtime.builtin("probe", { wait: () => requested.ready });
  await runtime.bus.start();
  const load = runtime.loadPath.bind(runtime);
  t.mock.method(runtime, "loadPath", (id: string) => {
    if (id === "beta/child") requested.release();
    return load(id);
  });
  await plugin("alpha", 'await ctx.get("probe").wait(); ctx.provide("gate", {});');
  await plugin("beta", 'if ((await ctx.plugin({ id: "child" })).status === "active") ctx.provide("source", {});');
  await plugin("beta/child", 'ctx.get("gate");', ["gate"]);
  await runtime.scan();
  assert.equal(runtime.records.get("beta/child")?.status, "active");
  assert.equal(runtime.services.get("source")?.owner, "beta");
});

test("宿主排队不占注册者的调用预算，恢复后仍累计排队前的耗时", { timeout: 20000 }, async t => {
  const { runtime, plugin } = await fixture(t, 3);
  const ready = barrier();
  const events: string[] = [];
  runtime.setPluginCallTimeouts({ beta: 1500, gamma: 1500 });
  await runtime.builtin("probe", {
    wait: () => ready.ready,
    note(name: string) { events.push(name); if (name === "gamma") ready.release(); },
  });
  await runtime.bus.start();
  await plugin("alpha", 'await ctx.get("probe").wait(); await new Promise(r => setTimeout(r, 1900));');
  await plugin("beta", 'ctx.get("probe").note("beta"); ctx.provide("healthy", {});');
  await plugin("gamma", `
    await new Promise(r => setTimeout(r, 900));
    ctx.get("probe").note("gamma");
    ctx.provide("temporary", {});
    ctx.get("probe").note("registered");
    await new Promise(r => setTimeout(r, 900));
  `);
  await runtime.scan();
  assert.equal(runtime.records.get("alpha")?.status, "active");
  assert.equal(runtime.services.get("healthy")?.owner, "beta");
  assert.deepEqual(events.sort(), ["beta", "gamma", "registered"]);
  assert.match(runtime.records.get("gamma")?.error, /插件调用超时/);
  assert.equal(runtime.services.has("temporary"), false);
});

test("等待扫描顺序可取消、有上限，放行后不会补做失效的注册", { timeout: 10000 }, async t => {
  const errors: Error[] = [];
  const worker = new PluginProcess("queued", { logger: { info() {}, warn() {} } },
    { startupTimeoutMs: 100, stopTimeoutMs: 100, scanConcurrency: 2 }, error => errors.push(error));
  t.after(() => worker.close(true));
  const turn = barrier();
  let installed = 0;
  const abort = new AbortController();
  const first = worker.afterScanTurn(turn.ready, abort.signal, () => installed++);
  abort.abort(Error("cancelled"));
  await assert.rejects(first.reply, /cancelled/);
  assert.equal(errors.length, 0);
  const second = worker.afterScanTurn(turn.ready, new AbortController().signal, () => installed++);
  await assert.rejects(second.reply, /等待前序插件加载超时/);
  turn.release();
  await setImmediate();
  assert.equal(installed, 0);
  assert.equal(errors.length, 1);
});

test("异常手填并发不阻断预检和冷启动，不修改原配置或其他超时设置", async () => {
  const root = await temporaryDirectory("whale-scan-invalid-");
  const file = join(root, "config/config.json");
  await mkdir(join(root, "config"));
  const config = {
    web: { host: "127.0.0.1", port: 0, password: "test-password" }, log: { level: "error" },
    providers: [{ id: "mock", base_url: "http://127.0.0.1:1", api_key: "", model: "unused" }],
    personas: { whale: { name: "测试", provider: "mock", file: "memory/personas/whale.md", permission: "off" } },
    channels: { web: { persona: "whale", permission: "off" } }, memory: { root: "memory", diary_enabled: false },
  };
  for (const scanConcurrency of [24, "4", false, null]) {
    const plugin_runtime = { scanConcurrency, callTimeoutMs: 45000 };
    await writeFile(file, JSON.stringify({ ...config, plugin_runtime }));
    for (const start of [prepareHostTrial, boot]) {
      const app = await start(root);
      try {
        assert.equal(app.runtime.scanConcurrency, 1);
        assert.equal(app.web.server.listening, true);
        assert.equal(app.modelConfig.pluginRuntimeSettings().callTimeoutMs, 45000);
      } finally { await app.close(); }
      assert.deepEqual(JSON.parse(await readFile(file, "utf8")).plugin_runtime, plugin_runtime);
    }
  }
});

test("空目录和多轮取件：同一轮使用固定上限，每个目录只处理一次", async t => {
  const { runtime, plugin } = await fixture(t, 3);
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  const seen: string[] = [];
  let busy = 0, peak = 0;
  // 在目录入口统计并发，避免把异步 readdir 完成顺序当成调度顺序。
  t.mock.method(runtime as any, "scanDirectory", async (id: string) => {
    seen.push(id);
    peak = Math.max(peak, ++busy);
    runtime.setScanConcurrency(1);
    await setImmediate();
    busy--;
  });
  await runtime.scan();
  assert.deepEqual(seen, []);
  for (const id of ids) await plugin(id);
  for (const expected of [3, 1]) {
    await runtime.scan();
    assert.deepEqual(seen.sort(), ids);
    assert.equal(peak, expected);
    seen.length = peak = 0;
  }
});

test("扫描关闭时先等在途目录退出，再拒绝扫描并放行队列", { timeout: 10000 }, async t => {
  const { runtime, plugin } = await fixture(t, 2);
  for (const id of ["a", "b", "c"]) await plugin(id);
  const events: string[] = [];
  const both = barrier();
  let started = 0;
  t.mock.method(runtime, "loadPath", async () => {
    if (++started === 1) {
      await both.ready;
      runtime.beginClose();
      throw Error("scan interrupted");
    }
    both.release();
    await setImmediate();
    events.push("drained");
  });
  const scan = runtime.scan().catch(error => events.push(error.message));
  const queued = runtime.managePackages(async () => {}).catch(error => events.push(error.message));
  await Promise.all([scan, queued]);
  assert.deepEqual(events, ["drained", "scan interrupted", "核心正在关闭"]);
  assert.equal(started, 2);
});

for (const fail of [true, false]) test(`提供者注册后启动${fail ? "失败" : "成功"}，消费者只在服务就绪后启动`, { timeout: 30000 }, async t => {
  const { runtime, plugin } = await fixture(t, 2);
  const checked = barrier();
  const visible: boolean[] = [];
  const hits: string[] = [];
  await runtime.builtin("probe", {
    async wait() {
      await checked.ready;
      visible.push((runtime as any).lookup({}, "connection") !== undefined);
    },
    note(id: string) { hits.push(id); },
  });
  await runtime.bus.start();
  await plugin("provider", `ctx.provide("connection", {});
    await ctx.get("probe").wait();
    ${fail ? 'throw Error("startup failed");' : ''}`);
  await plugin("consumer", 'ctx.get("probe").note("consumer");', ["connection"]);
  const load = runtime.loadPath.bind(runtime);
  const statuses: string[] = [];
  t.mock.method(runtime, "loadPath", async (id: string) => {
    if (id !== "consumer") return load(id);
    // consumer precedes provider and must finish its first attempt before provide returns.
    try {
      const record = await load(id);
      statuses.push(record.status);
      return record;
    } finally { checked.release(); }
  });
  await runtime.scan();
  assert.equal(runtime.records.get("provider").status, fail ? "failed" : "active");
  assert.deepEqual(visible, [false]);
  assert.deepEqual(statuses, fail ? ["blocked"] : ["blocked", "active"]);
  assert.deepEqual(hits, fail ? [] : ["consumer"]);
});

test("加载并发、超时、休眠和商店权限共用弹窗时，迟到的 GET 不能覆盖新草稿", async t => {
  const ui = await import(new URL("../core/ui/plugin-timeouts.js", import.meta.url).href);
  const sleep = await import(new URL("../core/ui/plugin-hibernation.js", import.meta.url).href);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  });
  Object.defineProperty(globalThis, "document", { configurable: true, value: { getElementById: () => null } });
  let delay: ReturnType<typeof barrier> | undefined;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.equal(init.method, undefined);
    const pending = delay;
    delay = undefined;
    if (pending) await pending.ready;
    return Response.json({ plugins: [], idleMinutes: 5, alwaysOn: [], idleMinutesByPlugin: {},
      callTimeoutMs: 600000, activeGlobalMs: 600000, bounds: { min: 50, max: 3600000 } });
  });
  for (const [first, second] of [["scan-concurrency", "timeouts"], ["timeouts", "scan-concurrency"], ["scan-concurrency", "hibernation"], ["scan-concurrency", "marketplace"]]) {
    const buttons: Record<string, any> = {};
    const opens: string[] = [];
    const app = {
      content: { querySelector: (id: string) => buttons[id] ??= {}, querySelectorAll: () => [] },
      state: { status: { plugins: [] } },
      dialogRevision: 0,
      dialog(title: string) { this.dialogRevision++; opens.push(title); },
    };
    ui.bindPluginTimeouts(app);
    ui.bindScanConcurrency(app);
    await sleep.bindPluginHibernation(app);
    const gate = delay = barrier();
    const waiting = buttons["#plugin-" + first + "-open"].onclick();
    if (second === "marketplace") app.dialog("AI 商店权限");
    else await buttons["#plugin-" + second + "-open"].onclick();
    assert.equal(opens.length, 1);
    gate.release();
    await waiting;
    assert.equal(opens.length, 1);
  }
});

test("加载并发 API：等待管理读锁后读同一版配置，兼容旧页面和默认值清理", async t => {
  const root = await temporaryDirectory("whale-scan-api-");
  const logger = new Logger(join(root, "logs"));
  t.mock.method(logger, "error", () => {}); // 下方主动注入管理读取错误。
  const config = {
    web: { host: "127.0.0.1", port: 0, password: "test-password" },
    providers: [{ id: "first", base_url: "https://unused.example/v1", api_key: "k", model: "unused" }],
    personas: { whale: { name: "鲸鲸", provider: "first", file: "memory/personas/whale.md", permission: "ask" } },
    channels: { web: { persona: "whale", permission: "full" } },
    memory: { root: "memory" },
  };
  await mkdir(join(root, "config"));
  const file = join(root, "config/config.json");
  await writeFile(file, JSON.stringify(config));
  const disk = async () => JSON.parse(await readFile(file, "utf8")).plugin_runtime;
  const modelConfig = new ModelConfig(root, config, logger);
  const reloads: string[] = [];
  let beforeRead = async () => {};
  const runtime = {
    scanConcurrency: undefined as number | undefined,
    setScanConcurrency(value: number) { this.scanConcurrency = value; },
    async managePackages(read: () => Promise<unknown>) { await beforeRead(); return read(); },
    list: () => [{ id: "alpha", status: "active" }],
    async action(id: string, action: string) { reloads.push(id + ":" + action); return { status: "active" }; },
  };
  const app = await startWeb(config, { logger, modelConfig }, runtime);
  t.after(() => app.close());
  const base = "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
  const login = await fetch(base + "/api/login", { method: "POST", body: JSON.stringify({ password: config.web.password }) });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  async function request(body?: object, status = 200) {
    const res = await fetch(base + "/api/plugin-runtime", {
      headers: { cookie, "Content-Type": "application/json" },
      method: body ? "POST" : "GET", body: JSON.stringify(body),
    });
    const data = await res.json() as any;
    assert.equal(res.status, status, data.error);
    return data;
  }
  const initial = await request();
  assert.deepEqual(initial.scanConcurrencyBounds, { min: 1, max: 16 });
  assert.equal(initial.activeScanConcurrency, 1);
  for (const value of [0, 24, 1.5, "3", null])
    await request({ revision: initial.revision, scanConcurrency: value }, 400);
  assert.equal(await disk(), undefined);
  const saved = await request({ revision: initial.revision, scanConcurrency: 6, reload: true });
  assert.equal(saved.activeScanConcurrency, 6);
  assert.deepEqual(reloads, []);
  await request({ revision: initial.revision, scanConcurrency: 1 }, 409);
  const old = await request({ revision: saved.revision, overrides: { alpha: 9000 }, reload: true });
  assert.deepEqual(reloads, ["alpha:reload"]);
  assert.equal(old.scanConcurrency, 6);
  assert.equal((await disk()).scanConcurrency, 6);
  const reset = await request({ revision: old.revision, scanConcurrency: 1 });
  assert.deepEqual(await disk(), { callTimeoutMs: 600000, callTimeouts: { alpha: 9000 } });
  const cleared = await request({ revision: reset.revision, overrides: { alpha: null } });
  assert.equal(await disk(), undefined);
  beforeRead = async () => { throw Object.assign(Error("read unavailable"), { status: 503 }); };
  assert.equal((await request(undefined, 503)).error, "read unavailable");
  beforeRead = async () => { await request({ revision: cleared.revision, scanConcurrency: 4 }); };
  const latest = await request();
  assert.deepEqual([latest.scanConcurrency, latest.activeScanConcurrency], [4, 4]);
  assert.equal(latest.revision, modelConfig.pluginRuntimeSettings().revision);
  runtime.scanConcurrency = undefined;
  t.mock.method(runtime, "setScanConcurrency", () => {});
  const fallback = await request({ revision: latest.revision, scanConcurrency: 8 });
  assert.equal(fallback.activeScanConcurrency, 8);
});
