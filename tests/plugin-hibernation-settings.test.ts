/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Logger } from "../core/logger.ts";
import { ModelConfig } from "../core/model-config.ts";
import type { HibernationSettings } from "../core/plugin-hibernation.ts";
import { startWeb } from "../core/web.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const defaults = { enabled: false, idleMinutes: 5, alwaysOn: [], idleMinutesByPlugin: {}, idleSecondsByPlugin: {} };
const custom: HibernationSettings = { enabled: true, idleMinutes: 1, alwaysOn: ["test/child"],
  idleMinutesByPlugin: { test: { mode: "plugin" }, "test/child": { mode: "custom", idleMinutes: 30 } }, idleSecondsByPlugin: {} };
const timeouts = { startupTimeoutMs: 5000, callTimeoutMs: 20000, callTimeouts: { test: 1500 } };
// 磁盘上 hibernation 只放旧版认识的三个键，单插件闲置时间与它平级（version 回退时旧版才能启动）。
const stored = (s: HibernationSettings) => ({
  hibernation: { enabled: s.enabled, idleMinutes: s.idleMinutes, alwaysOn: [...s.alwaysOn] },
  ...(Object.keys(s.idleMinutesByPlugin).length ? { idleMinutesByPlugin: s.idleMinutesByPlugin } : {}),
  ...(Object.keys(s.idleSecondsByPlugin ?? {}).length ? { idleSecondsByPlugin: s.idleSecondsByPlugin } : {}),
});

async function fixture(plugin_runtime?: object) {
  const root = await temporaryDirectory("whale-hibernation-settings-");
  await mkdir(join(root, "config"));
  const file = join(root, "config/config.json");
  const config = {
    web: { host: "127.0.0.1", port: 0, password: "test-only" },
    channels: { web: { persona: "test", permission: "off" } },
    personas: { test: { name: "测试", file: "memory/personas/test.md" } },
    providers: [],
    plugin_runtime,
  };
  const raw = JSON.stringify(config);
  await writeFile(file, raw);
  const logger = new Logger(join(root, "logs"));
  const modelConfig = new ModelConfig(root, config, logger);
  const disk = async () => JSON.parse(await readFile(file, "utf8"));
  return { root, file, raw, config, logger, modelConfig, disk };
}

test("旧配置读取默认关闭且不落盘，休眠和超时设置共用版本检查并保留彼此的值", async () => {
  for (const runtime of [undefined, timeouts]) {
    const { modelConfig, root, config, raw, file, logger, disk } = await fixture(runtime);
    const { revision, ...initial } = modelConfig.pluginHibernationSettings();
    assert.deepEqual(initial, defaults);
    assert.equal(await readFile(file, "utf8"), raw);
    const saved = await modelConfig.setPluginHibernationSettings(revision, custom);
    assert.deepEqual(config.plugin_runtime, { ...runtime, ...stored(custom) });
    assert.deepEqual(await disk(), { ...JSON.parse(raw), plugin_runtime: config.plugin_runtime });
    await assert.rejects(modelConfig.setPluginRuntimeSettings(revision, { callTimeoutMs: 1234 }), { status: 409 });
    const updated = await modelConfig.setPluginRuntimeSettings(saved.revision, { callTimeoutMs: 1234 });
    await assert.rejects(modelConfig.setPluginHibernationSettings(saved.revision, defaults), { status: 409 });
    const restarted = new ModelConfig(root, await disk(), logger);
    assert.deepEqual(restarted.pluginHibernationSettings(), { revision: updated.revision, ...custom });
    assert.equal(restarted.pluginRuntimeSettings().callTimeoutMs, 1234);
    await writeFile(file, JSON.stringify({ ...await disk(), changed: true }));
    await assert.rejects(restarted.setPluginHibernationSettings(updated.revision, defaults), { status: 409 });
    assert.equal((await disk()).changed, true);
  }
});

async function apiFixture(t: TestContext, settings?: HibernationSettings, extra: object = {}) {
  const { root, logger, modelConfig, config, disk } = await fixture({ ...timeouts, hibernation: settings, ...extra });
  const applied: HibernationSettings[] = [];
  const actions: string[] = [];
  const plugins = [
    { id: "test", state: "running", eligible: true, rssBytes: 123456 },
    { id: "test/child", state: "inactive", eligible: false, reason: "已停用", rssBytes: null },
  ];
  const runtime = {
    list: () => [...plugins, { id: "web", builtin: true }],
    hibernationSnapshot: () => plugins,
    async setHibernation(value: HibernationSettings) { applied.push(value); },
    async action(id: string) { actions.push(id); },
  };
  const app = await startWeb(config, { logger, memory: { root: join(root, "memory") }, sessions: {}, modelConfig }, runtime);
  t.after(() => app.close());
  const base = "http://127.0.0.1:" + (app.server.address() as { port: number }).port;
  const url = base + "/api/plugin-hibernation";
  assert.equal((await fetch(url)).status, 401);
  const login = await fetch(base + "/api/login", { method: "POST", body: JSON.stringify({ password: config.web.password }) });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const request = async (body?: unknown, type = "application/json") => {
    const response = await fetch(url, { headers: { cookie, "Content-Type": type },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
    return { status: response.status, value: await response.json() as any };
  };
  return { request, applied, actions, plugins, disk, runtime, base, modelConfig };
}

test("控制台读最新内存和休眠状态，保存只热应用一次，保留或移除旧常驻项", async (t) => {
  const original = { ...defaults, alwaysOn: ["uninstalled"] };
  const { request, applied, actions, plugins, disk, base } = await apiFixture(t, original);
  const asset = await fetch(base + "/ui/plugin-hibernation.js");
  assert.equal(asset.status, 200);
  assert.match(await asset.text(), /\/api\/plugin-hibernation/);
  const { value, status } = await request();
  assert.equal(status, 200);
  assert.deepEqual(value, { revision: value.revision, ...original, plugins });
  plugins[0].rssBytes = 654321;
  assert.deepEqual((await request()).value.plugins, plugins);
  assert.equal(applied.length, 0);
  const retained = { ...custom, alwaysOn: [...custom.alwaysOn, "uninstalled"] };
  const saved = await request({ revision: value.revision, ...retained });
  assert.equal(saved.status, 200);
  assert.notEqual(saved.value.revision, value.revision);
  assert.deepEqual(saved.value, { revision: saved.value.revision, ...retained, plugins });
  assert.deepEqual((await disk()).plugin_runtime, { ...timeouts, ...stored(retained) });
  assert.equal((await request({ revision: value.revision, ...defaults })).status, 409);
  const removed = { ...defaults, idleMinutes: 1440 };
  const disabled = await request({ revision: saved.value.revision, ...removed });
  assert.equal(disabled.status, 200);
  assert.equal((await request({ revision: disabled.value.revision, ...original })).status, 404);
  assert.deepEqual(applied, [retained, removed]);
  assert.deepEqual(actions, []);
  assert.deepEqual((await disk()).plugin_runtime, { ...timeouts, ...stored(removed) });
});

test("无效、越界、内置及未安装的常驻选择不保存也不应用，同版本竞争只成功一次", async (t) => {
  const { request, applied, disk } = await apiFixture(t);
  const { revision } = (await request()).value;
  const valid = { revision, ...custom };
  assert.equal((await request(valid, "text/plain")).status, 415);
  for (const body of [null, {}, { revision, enabled: true }, { ...valid, enabled: "true" }, { ...valid, reload: true },
    ...[0, 1441, 1.5, "15"].map(idleMinutes => ({ ...valid, idleMinutes })),
    ...[null, {}, ["../test"], [123], ["test", "test"]].map(alwaysOn => ({ ...valid, alwaysOn })),
    ...["x", [], 1, { test: null }, { test: {} }, { test: { mode: "nope" } }, { test: { mode: "plugin", idleMinutes: 30 } },
      { test: { mode: "custom" } }, { test: { mode: "custom", idleMinutes: 0 } },
      { test: { mode: "custom", idleMinutes: 1441 } }, { test: { mode: "custom", idleMinutes: 1.5 } },
      { test: { mode: "custom", idleMinutes: 30, extra: 1 } }, { "../test": { mode: "plugin" } }]
      .map(idleMinutesByPlugin => ({ ...valid, idleMinutesByPlugin }))])
    assert.equal((await request(body)).status, 400, JSON.stringify(body));
  for (const id of ["web", "missing"]) {
    assert.equal((await request({ ...valid, alwaysOn: [id] })).status, 404);
    assert.equal((await request({ ...valid, idleMinutesByPlugin: { [id]: { mode: "plugin" } } })).status, 404);
  }
  assert.deepEqual((await disk()).plugin_runtime, timeouts);
  assert.equal(applied.length, 0);
  const results = await Promise.all([request(valid), request({ ...valid, idleMinutes: 10 })]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.deepEqual(applied, [custom]);
});

test("保存失败不热应用，热应用返回前不确认成功，后续窗口可按新版本继续保存", { timeout: 10000 }, async (t) => {
  const { request, applied, plugins, disk, runtime, modelConfig } = await apiFixture(t);
  const { revision } = (await request()).value;
  t.mock.method(modelConfig, "setPluginHibernationSettings", async () => {
    throw Object.assign(Error("模拟保存失败"), { status: 500 });
  }, { times: 1 });
  assert.equal((await request({ revision, ...custom })).status, 500);
  assert.equal(applied.length, 0);
  assert.deepEqual((await disk()).plugin_runtime, timeouts);
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const pending = new Promise<void>(resolve => { release = resolve; });
  runtime.setHibernation = async value => {
    if (value.enabled) {
      enter();
      await pending;
      plugins[0].state = "sleeping";
      plugins[0].rssBytes = null;
    }
    applied.push(value);
  };
  const first = request({ revision, ...custom });
  await entered;
  const current = await request();
  const second = request({ revision: current.value.revision, ...defaults });
  try {
    assert.notEqual(current.value.revision, revision);
    assert.deepEqual((await disk()).plugin_runtime, { ...timeouts, ...stored(custom) });
  } finally { release(); }
  assert.equal((await first).value.plugins[0].state, "sleeping");
  assert.equal((await second).status, 200);
  assert.deepEqual(applied, [custom, defaults]);
  assert.deepEqual((await disk()).plugin_runtime, { ...timeouts, ...stored(defaults) });
});

test("单插件闲置时间三档：保存读回、旧页面不带该项也收、自定义分钟要校验", async (t) => {
  const { request, disk, applied } = await apiFixture(t);
  const { revision, ...initial } = (await request()).value;
  assert.deepEqual(initial.idleMinutesByPlugin, {});
  // 旧页面（不带 idleMinutesByPlugin）仍然保存成功（当时还没有覆盖，读回是空表）
  const legacy = await request({ revision, enabled: true, idleMinutes: 5, alwaysOn: [] });
  assert.equal(legacy.status, 200);
  assert.deepEqual(legacy.value.idleMinutesByPlugin, {});
  const next = await request({ revision: legacy.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 30 }, "test/child": { mode: "plugin" } } });
  assert.equal(next.status, 200);
  assert.deepEqual(next.value.idleMinutesByPlugin, { test: { mode: "custom", idleMinutes: 30 }, "test/child": { mode: "plugin" } });
  assert.deepEqual((await disk()).plugin_runtime.idleMinutesByPlugin,
    { test: { mode: "custom", idleMinutes: 30 }, "test/child": { mode: "plugin" } });
  assert.deepEqual((await disk()).plugin_runtime.hibernation, { enabled: true, idleMinutes: 5, alwaysOn: [] });
  assert.deepEqual(applied.at(-1)!.idleMinutesByPlugin, next.value.idleMinutesByPlugin);
  // 旧页面在已有覆盖时保存：沿用现存的覆盖，不被清空
  const legacy2 = await request({ revision: next.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [] });
  assert.equal(legacy2.status, 200);
  assert.deepEqual(legacy2.value.idleMinutesByPlugin, { test: { mode: "custom", idleMinutes: 30 }, "test/child": { mode: "plugin" } });
  // 已停用插件的旧档可以保留或删；只提交一项（没写的插件=跟随全局）
  const back = await request({ revision: legacy2.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [], idleMinutesByPlugin: {} });
  assert.equal(back.status, 200);
  assert.deepEqual(back.value.idleMinutesByPlugin, {});
});

test("全局秒级阈值：保存读回、缺省沿用现存、显式 null 清除、非法值 400", async (t) => {
  const { request, disk, applied } = await apiFixture(t, defaults);
  const { revision, ...initial } = (await request()).value;
  assert.equal("idleSeconds" in initial, false);
  // 不设秒级阈值时，磁盘形状和旧版完全一致
  const plain = await request({ revision, enabled: true, idleMinutes: 5, alwaysOn: [] });
  assert.equal(plain.status, 200);
  assert.deepEqual((await disk()).plugin_runtime.hibernation, { enabled: true, idleMinutes: 5, alwaysOn: [] });
  assert.equal("idleSeconds" in (await disk()).plugin_runtime, false);
  // 设 5 秒：读回带 idleSeconds，磁盘上跟 hibernation 平级
  const seconds = await request({ revision: plain.value.revision, enabled: true, idleMinutes: 5, idleSeconds: 5, alwaysOn: [] });
  assert.equal(seconds.status, 200);
  assert.equal(seconds.value.idleSeconds, 5);
  assert.deepEqual((await disk()).plugin_runtime.hibernation, { enabled: true, idleMinutes: 5, alwaysOn: [] });
  assert.equal((await disk()).plugin_runtime.idleSeconds, 5);
  assert.equal(applied.at(-1)!.idleSeconds, 5);
  // 全局秒数与当时的全局分钟成对落盘：旧版改过 hibernation.idleMinutes 就能看出这份秒数过期
  assert.equal((await disk()).plugin_runtime.idleSecondsCompatMinutes, 5);
  // 旧页面（不带 idleSeconds）只切开关、时间没动：照常 200，沿用现存的秒级阈值
  const legacy = await request({ revision: seconds.value.revision, enabled: false, idleMinutes: 5, alwaysOn: [] });
  assert.equal(legacy.status, 200);
  assert.equal(legacy.value.idleSeconds, 5);
  assert.equal((await disk()).plugin_runtime.idleSeconds, 5);
  // 旧页面明确改了全局分钟（5→10）：那一处的秒数作废，按新选的 10 分钟生效
  const legacyMinutes = await request({ revision: legacy.value.revision, enabled: true, idleMinutes: 10, alwaysOn: [] });
  assert.equal(legacyMinutes.status, 200);
  assert.equal("idleSeconds" in legacyMinutes.value, false);
  assert.equal("idleSeconds" in (await disk()).plugin_runtime, false);
  assert.equal("idleSecondsCompatMinutes" in (await disk()).plugin_runtime, false);
  // 重新设 5 秒，再验显式 null 清除
  const again = await request({ revision: legacyMinutes.value.revision, enabled: true, idleMinutes: 10, idleSeconds: 5, alwaysOn: [] });
  assert.equal(again.status, 200);
  assert.equal(again.value.idleSeconds, 5);
  // 显式 null 表示清除，回落到分钟
  const cleared = await request({ revision: again.value.revision, enabled: true, idleMinutes: 10, idleSeconds: null, alwaysOn: [] });
  assert.equal(cleared.status, 200);
  assert.equal("idleSeconds" in cleared.value, false);
  assert.equal("idleSeconds" in (await disk()).plugin_runtime, false);
  const before = (await disk()).plugin_runtime;
  // 非法秒级阈值一律 400，磁盘不变
  for (const idleSeconds of [0, 86401, 1.5, "5"])
    assert.equal((await request({ revision: cleared.value.revision, enabled: true, idleMinutes: 10, idleSeconds, alwaysOn: [] })).status, 400);
  assert.deepEqual((await disk()).plugin_runtime, before);
});

test("单插件自定义秒级阈值：秒数存平级字段、兼容分钟留在旧表里、非法值 400", async (t) => {
  const { request, disk } = await apiFixture(t, defaults);
  const { revision } = (await request()).value;
  // 旧写法（{ mode: "custom", idleSeconds }）照收：落盘时换成"平级秒数 + 兼容分钟"
  const saved = await request({ revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleSeconds: 45 }, "test/child": { mode: "plugin" } } });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.value.idleMinutesByPlugin, { test: { mode: "custom", idleMinutes: 1 }, "test/child": { mode: "plugin" } });
  assert.deepEqual(saved.value.idleSecondsByPlugin, { test: 45 });
  // 磁盘上 idleMinutesByPlugin 只剩旧版看得懂的形状：秒数绝不塞进那条表里
  assert.deepEqual((await disk()).plugin_runtime.idleMinutesByPlugin,
    { test: { mode: "custom", idleMinutes: 1 }, "test/child": { mode: "plugin" } });
  assert.deepEqual((await disk()).plugin_runtime.idleSecondsByPlugin, { test: 45 });
  assert.deepEqual((await disk()).plugin_runtime.hibernation, { enabled: true, idleMinutes: 5, alwaysOn: [] });
  // 旧版逐条校验 idleMinutesByPlugin：entries 里只认 mode/idleMinutes
  for (const entry of Object.values(((await disk()).plugin_runtime.idleMinutesByPlugin ?? {}) as Record<string, any>))
    assert.deepEqual(Object.keys(entry).sort(), (entry as any).mode === "custom" ? ["idleMinutes", "mode"] : ["mode"]);
  // 也可直接给 idleSecondsByPlugin：兼容分钟由 normalize 补
  const direct = await request({ revision: saved.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: {}, idleSecondsByPlugin: { test: 17 } });
  assert.equal(direct.status, 200);
  assert.deepEqual(direct.value.idleSecondsByPlugin, { test: 17 });
  assert.deepEqual(direct.value.idleMinutesByPlugin, { test: { mode: "custom", idleMinutes: 1 } });
  // 旧页面（不带 idleSecondsByPlugin）保存：沿用现存的单插件秒数，不清空
  const legacy = await request({ revision: direct.value.revision, enabled: true, idleMinutes: 9, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 1 } } });
  assert.equal(legacy.status, 200);
  assert.deepEqual(legacy.value.idleSecondsByPlugin, { test: 17 });
  // 改成自定义分钟：秒数那条要跟着消失
  const minutes = await request({ revision: legacy.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 7 } }, idleSecondsByPlugin: {} });
  assert.equal(minutes.status, 200);
  assert.deepEqual(minutes.value.idleSecondsByPlugin, {});
  assert.deepEqual((await disk()).plugin_runtime.idleSecondsByPlugin, undefined);
  assert.deepEqual(minutes.value.idleMinutesByPlugin, { test: { mode: "custom", idleMinutes: 7 } });
  for (const idleMinutesByPlugin of [{ test: { mode: "custom", idleSeconds: 0 } }, { test: { mode: "custom", idleSeconds: 86401 } },
    { test: { mode: "custom", idleSeconds: 1.5 } }, { test: { mode: "custom", idleSeconds: "45" } },
    { test: { mode: "custom", idleMinutes: 1, idleSeconds: 45 } }])
    assert.equal((await request({ revision: minutes.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [], idleMinutesByPlugin })).status,
      400, JSON.stringify(idleMinutesByPlugin));
  for (const idleSecondsByPlugin of [{ test: 0 }, { test: 86401 }, { test: 1.5 }, { test: "45" }, { "../test": 30 }, { web: 30 }])
    assert.equal((await request({ revision: minutes.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [], idleMinutesByPlugin: {}, idleSecondsByPlugin })).status,
      idleSecondsByPlugin && ("web" in idleSecondsByPlugin) ? 404 : 400, JSON.stringify(idleSecondsByPlugin));
});

test("旧页面改单插件分钟/档位或移除覆盖：那一处的秒数作废，没动的那一处照旧保留", async (t) => {
  const { request } = await apiFixture(t, defaults);
  const { revision } = (await request()).value;
  const two = await request({ revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 1 }, "test/child": { mode: "custom", idleMinutes: 1 } },
    idleSecondsByPlugin: { test: 17, "test/child": 45 } });
  assert.equal(two.status, 200);
  assert.deepEqual(two.value.idleSecondsByPlugin, { test: 17, "test/child": 45 });
  // 旧页面（不带 idleSecondsByPlugin）只动 test 的分钟（1→2）：test 的秒数作废，test/child 没动，45 秒留着
  const partial = await request({ revision: two.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 2 }, "test/child": { mode: "custom", idleMinutes: 1 } } });
  assert.equal(partial.status, 200);
  assert.deepEqual(partial.value.idleSecondsByPlugin, { "test/child": 45 });
  assert.deepEqual(partial.value.idleMinutesByPlugin, { test: { mode: "custom", idleMinutes: 2 }, "test/child": { mode: "custom", idleMinutes: 1 } });
  // 旧页面把 test/child 改成「跟随全局」（移除覆盖）：它的秒数也作废
  const removed = await request({ revision: partial.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 2 } } });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.value.idleSecondsByPlugin, {});
  // 旧页面把 test 改成「出厂默认」（档位变了）：秒数同样作废
  const thirds = await request({ revision: removed.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 1 } }, idleSecondsByPlugin: { test: 17 } });
  assert.equal(thirds.status, 200);
  const pluginMode = await request({ revision: thirds.value.revision, enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "plugin" } } });
  assert.equal(pluginMode.status, 200);
  assert.deepEqual(pluginMode.value.idleSecondsByPlugin, {});
  assert.deepEqual(pluginMode.value.idleMinutesByPlugin, { test: { mode: "plugin" } });
});

test("带 idleSeconds 但没带 idleSecondsByPlugin（新旧混合请求）：单插件改分钟仍以分钟为准", async (t) => {
  const { request } = await apiFixture(t, defaults);
  const { revision } = (await request()).value;
  const set = await request({ revision, enabled: true, idleMinutes: 11, alwaysOn: [],
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 1 } }, idleSecondsByPlugin: { test: 17 } });
  assert.equal(set.status, 200);
  // 对照：只带 idleSeconds（null）、单插件覆盖没动（仍是兼容分钟 1），秒数照旧保留
  const untouched = await request({ revision: set.value.revision, enabled: true, idleMinutes: 11, alwaysOn: [],
    idleSeconds: null, idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 1 } } });
  assert.equal(untouched.status, 200);
  assert.deepEqual(untouched.value.idleSecondsByPlugin, { test: 17 });
  // 同时把 test 改成 12 分钟（仍没带 idleSecondsByPlugin）：不能再让旧秒数把 12 压回 1
  const mixed = await request({ revision: untouched.value.revision, enabled: true, idleMinutes: 11, alwaysOn: [],
    idleSeconds: null, idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 12 } } });
  assert.equal(mixed.status, 200);
  assert.deepEqual(mixed.value.idleMinutesByPlugin, { test: { mode: "custom", idleMinutes: 12 } });
  assert.deepEqual(mixed.value.idleSecondsByPlugin, {});
});

test("回退 0.1.38 改过全局分钟后再升级：残留的全局秒数作废，没改过的照旧认", async (t) => {
  // 旧版只写 hibernation.idleMinutes / idleMinutesByPlugin；平级的 idleSeconds 与配对分钟都对不上
  const afterRollback = { ...timeouts,
    hibernation: { enabled: true, idleMinutes: 9, alwaysOn: [] },
    idleSeconds: 20, idleSecondsCompatMinutes: 5,
    idleMinutesByPlugin: { test: { mode: "custom", idleMinutes: 7 }, "test/child": { mode: "custom", idleMinutes: 1 } },
    idleSecondsByPlugin: { test: 17, "test/child": 45 } };
  const first = await apiFixture(t, undefined, afterRollback);
  const read = (await first.request()).value;
  assert.equal(read.idleMinutes, 9);
  assert.equal("idleSeconds" in read, false);
  assert.deepEqual(read.idleMinutesByPlugin, afterRollback.idleMinutesByPlugin);
  // test 的兼容分钟被旧版改成 7（17 秒过期）；test/child 的兼容分钟还是 1，45 秒仍有效
  assert.deepEqual(read.idleSecondsByPlugin, { "test/child": 45 });
  // 对照：旧版没动全局分钟（还是 5），全局秒数照旧认
  const untouched = await apiFixture(t, undefined, { ...afterRollback, hibernation: { enabled: true, idleMinutes: 5, alwaysOn: [] } });
  const keep = (await untouched.request()).value;
  assert.equal(keep.idleSeconds, 20);
  assert.equal(keep.idleMinutes, 5);
});
