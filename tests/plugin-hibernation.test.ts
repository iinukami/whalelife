/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { boot } from "../core/index.ts";
import { maxConcurrentWakes, PluginHibernation, PluginWakeQueue, effectiveIdleMs, idleThresholdFields, hibernationFromRuntime, hibernationToRuntime,
  normalizeHibernation, normalizeIdleOverrides, pluginHibernationDeclaration, pluginHibernationUses, pluginHibernationEvents,
  type HibernationSettings } from "../core/plugin-hibernation.ts";
import type { Runtime } from "../core/runtime.ts";
import type { Tools } from "../core/tools.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const settings = { enabled: true, idleMinutes: 1, alwaysOn: [] as string[], idleMinutesByPlugin: {}, idleSecondsByPlugin: {} };
const full = { permission: "full" };
type Fixture = { id: string; setup: string; manifest?: Record<string, unknown> };

async function until(check: () => boolean, label: string) {
  const deadline = Date.now() + 10000;
  while (!check()) {
    assert.ok(Date.now() < deadline, label);
    await delay(20);
  }
}

function tool(name: string, body = "return process.pid;", danger = "safe") {
  return `ctx.tools.register({
    name: "${name}", description: "读取测试数据", danger: "${danger}",
    schema: { type: "object", properties: { key: { type: "string" } } },
    async run(args) { note("${name}"); ${body} }
  });`;
}

// Every activation and invocation leaves a separate mark, including failed starts.
async function fixture(t: TestContext, plugins: Fixture[], enable = true, hibernation: HibernationSettings = settings) {
  const root = await temporaryDirectory("whale-hibernation-");
  let host: Awaited<ReturnType<typeof boot>> | undefined;
  t.after(async () => { await host?.close(); });
  await mkdir(join(root, "config"));
  await writeFile(join(root, "config", "config.json"), JSON.stringify({
    log: { level: "error" }, web: { port: 0, open_browser_on_start: false },
    plugin_runtime: enable ? hibernationToRuntime(hibernation) : {},
    providers: [], models: [], model_bindings: {},
    personas: { a: { name: "A", file: "a.md" } },
    channels: { web: { persona: "a", permission: "full" } }, memory: { root: "memory", budget_tokens: 6000 },
  }));
  const directory = (id: string) => join(root, "plugins", id.split("/").join("/sub/"));
  const data = (id: string, file: string) => join(directory(id), "data", file);
  for (const { id, setup, manifest } of plugins) {
    const dir = directory(id);
    await mkdir(join(dir, "data"), { recursive: true });
    await writeFile(join(dir, "plugin.yaml"), JSON.stringify({
      id: id.split("/").at(-1), name: id, description: "hibernation fixture", version: "1.0.0", hibernation: true, ...manifest,
    }));
    await writeFile(join(dir, "index.ts"), `
      import { appendFileSync, existsSync, writeFileSync } from "node:fs";
      const file = name => new URL("./data/" + name, import.meta.url);
      const note = value => appendFileSync(file("trace"), value + "\\n");
      export async function apply(ctx) {
        note("start");
        ${setup}
      }`);
  }
  host = await boot(root);
  const app = host;
  const runtime = app.runtime as Runtime, tools = app.tools as Tools;
  for (const { id } of plugins) {
    const record = runtime.records.get(id);
    assert.equal(record?.status, "active", record?.error ?? id);
    assert.ok(record.execution?.pid && record.execution.pid !== process.pid);
  }
  const snapshot = (id: string) => {
    const row = runtime.hibernationSnapshot().find(item => item.id === id);
    assert.ok(row, id);
    return row;
  };
  const idle = () => runtime.collectIdle(Date.now() + 61000);
  const trace = async (id: string) => (await readFile(data(id, "trace"), "utf8")).trim().split("\n");
  return { app, runtime, tools, snapshot, idle, trace, data, directory };
}

test("sleep is off by default and opt-in only; pinning or disabling wakes a sleeping plugin", async t => {
  const f = await fixture(t, [
    { id: "opted", setup: tool("opted_ping") },
    { id: "legacy", setup: tool("legacy_ping"), manifest: { hibernation: undefined } },
  ], false);
  const { runtime, snapshot } = f;
  await until(() => (snapshot("opted").rssBytes ?? 0) > 0 && (snapshot("legacy").rssBytes ?? 0) > 0, "等待插件内存采样");
  await runtime.collectIdle(Date.now() + 86400000);
  for (const id of ["legacy", "opted"]) assert.equal(snapshot(id).state, "running");
  await runtime.setHibernation(settings);
  await runtime.collectIdle(Date.now() + 1000);
  assert.equal(snapshot("opted").state, "running");
  await f.idle();
  assert.equal(snapshot("opted").state, "sleeping");
  assert.equal(snapshot("legacy").state, "running");
  assert.equal(snapshot("legacy").eligible, false);
  await runtime.setHibernation({ ...settings, alwaysOn: ["opted"] });
  await f.idle();
  assert.equal(snapshot("opted").state, "running");
  await runtime.setHibernation(settings);
  await f.idle();
  assert.equal(snapshot("opted").state, "sleeping");
  await runtime.setHibernation({ ...settings, enabled: false });
  await f.idle();
  assert.equal(snapshot("opted").state, "running");
  assert.deepEqual(await f.trace("opted"), ["start", "start", "start"]);
  assert.deepEqual(await f.trace("legacy"), ["start"]);
});

test("sleep and concurrent wake preserve model request bytes, permissions and isolated task entries", async t => {
  const { runtime, app, tools, idle, trace, snapshot } = await fixture(t, [
    { id: "sample", setup: tool("z_read", "ctx.signal.throwIfAborted(); return process.pid;") + tool("a_write", "return 1;", "ask"), manifest: { depends: ["tools"] } },
    { id: "resident", setup: tool("middle"), manifest: { hibernation: false } },
  ]);
  const bodies: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: URL, init: RequestInit) => {
    bodies.push(String(init.body));
    return new Response("data: [DONE]\n\n");
  });
  const providers = [
    { model: "synthetic", base_url: "http://127.0.0.1:1/v1" },
    { model: "deepseek-flash", base_url: "https://api.deepseek.com/v1" },
    { model: "gemini-test", base_url: "https://generativelanguage.googleapis.com/v1beta/openai/" },
  ];
  const send = async () => {
    for (const provider of providers) await app.llm.chat({
      provider, tools: tools.list(),
      messages: [{ role: "system", content: "合成人格" }, { role: "user", content: "相同输入".repeat(10000) }],
    }, app.toolOrder);
  };
  const scope = tools.openIsolatedContext("one", ["z_read"]);
  t.after(() => tools.closeIsolatedContext(scope.id));
  const isolated = { id: "one", permission: "ask", contextScope: "isolated", contextScopeId: scope.id };
  const before = runtime.records.get("sample").execution;
  const names = [...tools.entries.keys()];
  await send();
  assert.deepEqual(JSON.parse(bodies[0]).tools.map((x: any) => x.function.name)
    .filter((name: string) => ["z_read", "middle", "a_write"].includes(name)), ["a_write", "middle", "z_read"]);
  await idle();
  assert.equal(snapshot("sample").state, "sleeping");
  assert.equal(snapshot("sample").rssBytes ?? 0, 0);
  assert.equal(runtime.records.get("sample").execution, undefined);
  assert.equal(runtime.list().find(p => p.id === "sample")?.status, "active");
  assert.equal(runtime.pluginState.enabled("sample"), true);
  await send();
  assert.equal((await tools.call("z_read", {}, { permission: "off" })).ok, false);
  assert.equal((await tools.call("a_write", {}, { permission: "ask" })).ok, false);
  assert.equal((await tools.call("a_write", {}, { ...isolated, ...full })).ok, false);
  assert.equal(snapshot("sample").state, "sleeping");
  assert.deepEqual(await trace("sample"), ["start"]);
  const calls = await Promise.all([isolated, full, full].map(session => tools.call("z_read", {}, session)));
  const after = runtime.records.get("sample").execution;
  assert.notEqual(after, before);
  for (const call of calls) assert.deepEqual(call, { ok: true, result: after.pid });
  assert.equal(snapshot("sample").state, "running");
  assert.deepEqual(await trace("sample"), ["start", "start", "z_read", "z_read", "z_read"]);
  assert.equal((await tools.call("a_write", {}, { permission: "ask" })).ok, false);
  assert.deepEqual([...tools.entries.keys()], names);
  await send();
  assert.equal(bodies.length, providers.length * 3);
  for (const [index, body] of bodies.entries()) {
    const provider = index % providers.length;
    assert.equal(JSON.parse(body).model, providers[provider].model);
    assert.ok(body === bodies[provider], "工具顺序和定义变化会破坏请求前缀缓存");
  }
});

test("busy work cannot be collected; stop removes sleeping entries without another activation", async t => {
  const { runtime, tools, idle, trace, data, snapshot } = await fixture(t, [
    { id: "busy", setup: `
      let finish;
      const pending = new Promise(resolve => { finish = resolve; });
      ${tool("busy_wait", 'writeFileSync(file("entered"), ""); await pending; return "finished";')}
      ${tool("busy_finish", "finish(); return true;")}` },
  ]);
  const pending = tools.call("busy_wait", {}, full);
  try {
    await until(() => existsSync(data("busy", "entered")), "等待工具开始");
    await idle();
    assert.equal(snapshot("busy").state, "running");
  } finally {
    await tools.call("busy_finish", {}, full);
  }
  assert.deepEqual(await pending, { ok: true, result: "finished" });
  await idle();
  assert.equal(snapshot("busy").state, "sleeping");
  await runtime.action("busy", "stop");
  assert.equal(runtime.pluginState.enabled("busy"), false);
  assert.equal(snapshot("busy").state, "inactive");
  assert.equal(tools.entries.has("busy_wait"), false);
  assert.equal((await tools.call("busy_wait", {}, full)).ok, false);
  await runtime.setHibernation({ ...settings, enabled: false });
  assert.deepEqual(await trace("busy"), ["start", "busy_wait", "busy_finish"]);
});

test("reading a sleeping page wakes its plugin, browsing the list does not; stop removes its route", async t => {
  const path = "/plugins/view/report";
  const { runtime, app, snapshot, idle, trace } = await fixture(t, [
    { id: "view", manifest: { depends: ["web"] }, setup: `
      ctx.web.page("${path}", (_req, res) => {
        note("view");
        res.end("page " + process.pid);
      }, { title: "报告", navigation: true });` },
  ]);
  const url = "http://127.0.0.1:" + app.web.server.address().port;
  const login = await fetch(url + "/api/login", { method: "POST", body: "{}" });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const visit = () => fetch(url + path, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(10000) });
  const pages = app.web.pages();
  assert.ok(pages.some((row: any) => row.owner === "view" && row.path === path));
  await idle();
  assert.deepEqual(app.web.pages(), pages);
  assert.equal(snapshot("view").state, "sleeping");
  const page = await visit();
  assert.equal(page.status, 200);
  assert.equal(await page.text(), "page " + runtime.records.get("view").execution.pid);
  assert.deepEqual(app.web.pages(), pages);
  await idle();
  assert.equal(snapshot("view").state, "sleeping");
  await runtime.action("view", "stop");
  assert.equal((await visit()).status, 404);
  assert.deepEqual(await trace("view"), ["start", "start", "view"]);
});

test("event consumers and service providers remain resident even with opt-in", async t => {
  const { runtime, tools, snapshot, idle, trace } = await fixture(t, [
    { id: "listener", setup: `ctx.on("tool/called", event => note(event.name));` + tool("events_ping") },
    { id: "provider", setup: `ctx.provide("voice.tone", { value() { return "ok"; } });` + tool("provider_ping") },
    { id: "consumer", manifest: { depends: ["voice.tone"] },
      setup: `const service = ctx.get("voice.tone");` + tool("consume", "return service.value();") },
  ]);
  await idle();
  for (const id of ["listener", "provider", "consumer"]) {
    assert.equal(snapshot(id).eligible, false, id);
    assert.equal(snapshot(id).state, "running", id);
    assert.equal(runtime.records.get(id).status, "active");
  }
  assert.deepEqual(await tools.call("consume", {}, full), { ok: true, result: "ok" });
  await runtime.events.drain();
  assert.deepEqual(await trace("listener"), ["start", "consume"]);
});

test("a sleeping POST route wakes its plugin on demand; stop removes the route", async t => {
  const path = "/plugins/writer/save";
  const { runtime, app, snapshot, idle, trace } = await fixture(t, [
    { id: "writer", manifest: { depends: ["web"] }, setup: `
      ctx.web.api("${path}", (req, res) => {
        note("save");
        let data = "";
        req.on("data", chunk => { data += chunk; });
        req.on("end", () => res.end("saved " + process.pid + " " + data));
      });` },
  ]);
  const url = "http://127.0.0.1:" + app.web.server.address().port;
  const login = await fetch(url + "/api/login", { method: "POST", body: "{}" });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const save = (body = "x") => fetch(url + path, { method: "POST", body, headers: { Cookie: cookie }, signal: AbortSignal.timeout(10000) });
  assert.equal(snapshot("writer").eligible, true);
  await idle();
  assert.equal(snapshot("writer").state, "sleeping");
  const response = await save("payload");
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "saved " + runtime.records.get("writer").execution.pid + " payload");
  assert.equal(snapshot("writer").state, "running");
  await idle();
  assert.equal(snapshot("writer").state, "sleeping");
  await runtime.action("writer", "stop");
  assert.equal((await save()).status, 404);
  assert.deepEqual(await trace("writer"), ["start", "start", "save"]);
});

for (const failure of ["startup", "changed permission", "after effect"] as const) {
  test("wake failure is isolated and never replays a call: " + failure, async t => {
    const setup = failure === "changed permission"
      ? `if (existsSync(file("fail"))) { ${tool("fragile", "return 1;", "ask")} } else { ${tool("fragile")} }`
      : failure === "startup" ? `if (existsSync(file("fail"))) throw Error("cannot restart");` + tool("fragile")
      : tool("fragile", 'throw Error("effect already happened");');
    const { runtime, tools, snapshot, idle, trace, data } = await fixture(t, [
      { id: "fragile", setup }, { id: "other", manifest: { hibernation: false }, setup: tool("other_ping") },
    ]);
    await idle();
    assert.equal(snapshot("fragile").state, "sleeping");
    await writeFile(data("fragile", "fail"), "");
    assert.equal((await tools.call("fragile", {}, { permission: "ask" })).ok, false);
    await until(() => runtime.records.get("fragile").status === "failed", "唤醒异常后应切割故障插件");
    assert.equal(runtime.pluginState.enabled("fragile"), true);
    assert.equal(tools.entries.has("fragile"), false);
    assert.equal((await tools.call("fragile", {}, full)).ok, false);
    assert.equal((await tools.call("other_ping", {}, full)).ok, true);
    assert.deepEqual(await trace("fragile"), failure === "after effect"
      ? ["start", "start", "fragile"] : ["start", "start"]);
  });
}

for (const action of ["stop", "reload", "disable sleep"] as const) {
  test("a call waiting for wake is never delivered to a new instance after " + action, async t => {
    const { runtime, tools, idle, trace, data, snapshot } = await fixture(t, [
      { id: "gated", setup: `
        if (existsSync(file("gate")) && !existsSync(file("entered"))) {
          writeFileSync(file("entered"), "");
          while (!existsSync(file("release"))) await new Promise(resolve => setTimeout(resolve, 20));
        }
        ${tool("gated_call", 'note(args.key); return args.key;')}` },
    ]);
    await idle();
    assert.equal(snapshot("gated").state, "sleeping");
    await writeFile(data("gated", "gate"), "");
    const cancel = new AbortController();
    const pending = tools.call("gated_call", { key: "old" }, { ...full, signal: cancel.signal });
    await until(() => existsSync(data("gated", "entered")), "等待唤醒进入 apply");
    assert.equal(snapshot("gated").state, "waking");
    if (action === "disable sleep") {
      // Setting changes must share this activation and respect a cancelled caller.
      const switched = runtime.setHibernation({ ...settings, enabled: false });
      cancel.abort();
      await writeFile(data("gated", "release"), "");
      await switched;
    } else {
      await runtime.action("gated", action);
    }
    assert.equal((await pending).ok, false);
    if (action === "stop") {
      assert.equal(snapshot("gated").state, "inactive");
      assert.equal(tools.entries.has("gated_call"), false);
      assert.deepEqual(await trace("gated"), ["start", "start"]);
    } else {
      assert.equal(snapshot("gated").state, "running");
      assert.deepEqual(await tools.call("gated_call", { key: "new" }, full), { ok: true, result: "new" });
      const starts = action === "reload" ? ["start", "start", "start"] : ["start", "start"];
      assert.deepEqual(await trace("gated"), [...starts, "gated_call", "new"]);
    }
  });
}

test("wake slots pass to live waiters in order, even if a grant races with cancellation", async () => {
  const queue = new PluginWakeQueue();
  const signal = new AbortController().signal;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const busy = Array.from({ length: maxConcurrentWakes }, () => queue.run(signal, () => gate));
  const started: number[] = [];
  const owners = Array.from({ length: maxConcurrentWakes + 3 }, () => new AbortController());
  const calls = owners.map((owner, i) => queue.run(owner.signal, async () => { started.push(i); }));
  assert.equal(started.length, 0);
  owners[1].abort();
  release();
  // The first waiter has a slot but has not resumed its continuation yet.
  await Promise.resolve();
  owners[0].abort();
  const settled = await Promise.allSettled(calls);
  await Promise.all(busy);
  assert.deepEqual(settled.slice(0, 2).map(r => r.status), ["rejected", "rejected"]);
  assert.deepEqual(started, owners.slice(2).map((_, i) => i + 2));
  let available = 0;
  const reuse = busy.map(() => queue.run(signal, async () => { ++available; }));
  assert.equal(available, maxConcurrentWakes);
  await Promise.all(reuse);
});

test("queued wakes share slots across settings and tools; stopping and failed starts do not block others", async t => {
  const holders = Array.from({ length: maxConcurrentWakes }, (_, i) => "hold" + i);
  const { runtime, tools, snapshot, idle, trace, data } = await fixture(t, [
    ...holders.map(id => ({ id, setup: `
      if (existsSync(file("gate"))) {
        writeFileSync(file("entered"), "");
        while (!existsSync(file("release"))) await new Promise(resolve => setTimeout(resolve, 20));
        if (existsSync(file("fail"))) throw Error("failed wake");
      }
      ${tool(id + "_read")}` })),
    ...["stopped", "reloaded", "queued", "pinned"].map(id => ({ id, setup: tool(id + "_read") })),
    { id: "resident", manifest: { hibernation: false }, setup: tool("resident_read") },
  ]);
  await idle();
  const call = (id: string, signal?: AbortSignal) => tools.call(id + "_read", {}, { ...full, signal });
  const pid = (id: string) => runtime.records.get(id).execution?.pid;
  const resident = pid("resident");
  await Promise.all(holders.map(id => writeFile(data(id, "gate"), "")));
  await writeFile(data(holders[0], "fail"), "");
  const busy = holders.map(id => call(id));
  try {
    await until(() => holders.every(id => existsSync(data(id, "entered"))), "等待唤醒占满名额");
    const cancel = new AbortController();
    const stopped = call("stopped"), reloaded = call("reloaded");
    const cancelled = call("queued", cancel.signal), shared = call("queued");
    await until(() => ["stopped", "reloaded", "queued"].every(id => snapshot(id).state === "waking"), "等待进入队列");
    const pin = runtime.setHibernation({ ...settings, alwaysOn: ["pinned"] });
    cancel.abort();
    assert.deepEqual(await call("resident"), { ok: true, result: resident });
    for (const id of ["stopped", "reloaded", "queued", "pinned"]) {
      assert.equal(pid(id), undefined, id);
      assert.deepEqual(await trace(id), ["start"]);
    }
    await runtime.action("stopped", "stop");
    await runtime.action("reloaded", "reload");
    assert.equal((await stopped).ok, false);
    assert.equal((await reloaded).ok, false);
    await writeFile(data(holders[0], "release"), "");
    assert.equal((await busy[0]).ok, false);
    assert.equal((await cancelled).ok, false);
    assert.deepEqual(await shared, { ok: true, result: pid("queued") });
    await pin;
    assert.equal(snapshot("pinned").state, "running");
    assert.deepEqual(await trace("queued"), ["start", "start", "queued_read"]);
    assert.deepEqual(await trace("pinned"), ["start", "start"]);
  } finally {
    await Promise.all(holders.map(id => writeFile(data(id, "release"), "")));
  }
  for (const reply of await Promise.all(busy.slice(1))) assert.equal(reply.ok, true);
  assert.deepEqual(await trace("stopped"), ["start"]);
  assert.deepEqual(await trace("reloaded"), ["start", "start"]);
  assert.equal(pid("resident"), resident);
});

test("dynamic tools, effects and live timers prevent idle shutdown", async t => {
  const { tools, snapshot, idle, trace } = await fixture(t, [
    { id: "dynamic", setup: tool("install_tool", tool("late_tool") + "return true;") },
    { id: "effect", setup: 'ctx.effect(() => () => note("disposed"));' + tool("effect_ping") },
    { id: "timer", setup: "setInterval(() => {}, 60000);" + tool("timer_ping") },
  ]);
  assert.equal((await tools.call("install_tool", {}, full)).ok, true);
  await idle();
  for (const id of ["dynamic", "effect", "timer"]) assert.equal(snapshot(id).state, "running", id);
  assert.equal((await tools.call("late_tool", {}, full)).ok, true);
  assert.deepEqual(await trace("dynamic"), ["start", "install_tool", "late_tool"]);
  assert.deepEqual(await trace("effect"), ["start"]);
});

test("a parent managing its children stays resident; a child sleeps by its own opt-in and wakes on call", async t => {
  const { snapshot, idle, tools } = await fixture(t, [
    { id: "parent", setup: tool("parent_ping") },
    { id: "parent/child", setup: tool("child_ping") },
  ]);
  await idle();
  assert.equal(snapshot("parent").eligible, false);
  assert.equal(snapshot("parent").reason, "需要管理子插件");
  assert.equal(snapshot("parent").state, "running");
  assert.equal(snapshot("parent/child").parent, "parent");
  assert.equal(snapshot("parent/child").eligible, true);
  assert.equal(snapshot("parent/child").state, "sleeping");
  assert.equal((await tools.call("child_ping", {}, full)).ok, true);
  assert.equal(snapshot("parent/child").state, "running");
});

test("repeated child registration after startup neither retains tasks nor wakes the sleeping child", async t => {
  const { runtime, snapshot, idle, tools, trace } = await fixture(t, [
    { id: "parent", setup: tool("discover_child", `
      const results = await Promise.all(Array.from({ length: 25 }, () => ctx.plugin({ id: "child" })));
      return results.filter(row => row.id === "parent/child" && row.status === "active").length;
    `) },
    { id: "parent/child", setup: tool("child_ping") },
  ]);
  await idle();
  const parent = runtime.records.get("parent");
  for (let i = 0; i < 4; i++) {
    assert.equal((await tools.call("discover_child", {}, full)).result, 25);
    assert.equal(parent.pending.length, 0);
    assert.equal(snapshot("parent/child").state, "sleeping");
  }
  assert.deepEqual(await trace("parent/child"), ["start"]);
  assert.ok((await tools.call("child_ping", {}, full)).ok);
  await runtime.action("parent", "stop");
  assert.equal(parent.pending.length, 0);
});

test("a startup config write pins the plugin, and a newly introduced write is refused on wake", async t => {
  const save = 'await ctx.config.save("config.json", { value: "startup" });';
  const { snapshot, runtime, data, idle, tools, trace } = await fixture(t, [
    { id: "initial", setup: save + tool("initial_ping") },
    { id: "later", setup: 'if (existsSync(file("change"))) ' + save + tool("later_ping") },
  ]);
  const read = async (id: string) => JSON.parse(await readFile(data(id, "config.json"), "utf8"));
  await idle();
  assert.equal(snapshot("initial").eligible, false);
  assert.equal(snapshot("initial").state, "running");
  assert.deepEqual(await read("initial"), { value: "startup" });
  assert.equal(snapshot("later").state, "sleeping");
  await writeFile(data("later", "config.json"), JSON.stringify({ value: "keep" }));
  await writeFile(data("later", "change"), "");
  assert.equal((await tools.call("later_ping", {}, full)).ok, false);
  await until(() => runtime.records.get("later").status === "failed", "拒绝唤醒时新增的初始化写入");
  assert.deepEqual(await read("later"), { value: "keep" });
  assert.deepEqual(await trace("later"), ["start", "start"]);
  assert.deepEqual(await trace("initial"), ["start"]);
});

test("new children wake their parent and keep it resident; the child sleeps on its own", async t => {
  const { idle, directory, runtime, trace, snapshot, tools } = await fixture(t, [
    { id: "parent", setup: tool("parent_ping") },
  ]);
  await idle();
  assert.equal(snapshot("parent").state, "sleeping");
  const child = directory("parent/late");
  await mkdir(child, { recursive: true });
  await writeFile(join(child, "plugin.yaml"), JSON.stringify({
    id: "late", name: "late", description: "child", version: "1.0.0", hibernation: true,
  }));
  await writeFile(join(child, "index.ts"), 'export function apply(ctx) { const note = () => {}; ' + tool("late_ping") + ' }');
  assert.equal((await runtime.loadPath("parent/late")).status, "active");
  await idle();
  assert.equal(snapshot("parent").eligible, false);
  assert.equal(snapshot("parent").state, "running");
  assert.equal(snapshot("parent/late").eligible, true);
  assert.equal(snapshot("parent/late").state, "sleeping");
  assert.deepEqual(await trace("parent"), ["start", "start"]);
  assert.ok((await tools.call("late_ping", {}, full)).ok);
});

test("changes to a sleeping manifest fail before import, file listeners stay live", async t => {
  const { idle, directory, runtime, trace, snapshot, tools } = await fixture(t, [
    { id: "edit", setup: tool("edit_ping") },
    { id: "watch", setup: 'const { watch } = await import("node:fs"); watch(file("trace"), () => {});' + tool("watch_ping") },
  ]);
  await idle();
  assert.equal(snapshot("watch").state, "running");
  assert.equal(snapshot("watch").eligible, false);
  assert.equal(snapshot("edit").state, "sleeping");
  const manifest = join(directory("edit"), "plugin.yaml");
  await writeFile(manifest, JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), apiVersion: "2" }));
  assert.equal((await tools.call("edit_ping", {}, full)).ok, false);
  assert.equal(runtime.records.get("edit").status, "failed");
  assert.deepEqual(await trace("edit"), ["start"]);
  assert.ok((await tools.call("watch_ping", {}, full)).ok);
});

test("单插件闲置时间三档：跟随全局 / 出厂默认 / 自定义，出厂值来自 plugin.yaml 的 hibernation.idleMinutes", async t => {
  const f = await fixture(t, [
    { id: "factory", setup: tool("factory_ping"), manifest: { hibernation: { idleMinutes: 30 } } },
    { id: "plain", setup: tool("plain_ping") },
  ]);
  const { runtime, snapshot } = f;
  assert.equal(snapshot("factory").pluginIdleMinutes, 30);
  assert.equal(snapshot("plain").pluginIdleMinutes, null);
  // 没配置时算跟随全局（1 分钟），出厂默认只是选项
  assert.equal(snapshot("factory").idleMode, "global");
  assert.equal(snapshot("factory").idleMinutes, 1);
  // 选「出厂默认」：30 分钟没到，这次 1 分钟的空闲检查不动它，别的插件照睡
  await runtime.setHibernation({ ...settings, idleMinutesByPlugin: { factory: { mode: "plugin" } } });
  assert.equal(snapshot("factory").idleMode, "plugin");
  assert.equal(snapshot("factory").idleMinutes, 30);
  await f.idle();
  assert.equal(snapshot("factory").state, "running");
  assert.equal(snapshot("plain").state, "sleeping");
  // 自定义 5 分钟：同样 1 分钟不动它
  await runtime.setHibernation({ ...settings, idleMinutesByPlugin: { factory: { mode: "custom", idleMinutes: 5 } } });
  assert.equal(snapshot("factory").idleMode, "custom");
  assert.equal(snapshot("factory").idleMinutes, 5);
  await f.idle();
  assert.equal(snapshot("factory").state, "running");
  // 自定义 1 分钟：到点就睡
  await runtime.setHibernation({ ...settings, idleMinutesByPlugin: { factory: { mode: "custom", idleMinutes: 1 } } });
  await f.idle();
  assert.equal(snapshot("factory").state, "sleeping");
  // 跟随全局且全局改成 1 分钟（没覆盖）：能睡
  await runtime.setHibernation({ ...settings, idleMinutesByPlugin: {} });
  await f.idle();
  assert.equal(snapshot("factory").state, "sleeping");
});

test("秒级阈值 normalize：合法 idleSeconds 通过，0 / 86401 / 1.5 / 字符串拒，缺省不出现该键", () => {
  assert.deepEqual(normalizeHibernation({ enabled: true, idleMinutes: 5, idleSeconds: 30, alwaysOn: [] }),
    { enabled: true, idleMinutes: 5, idleSeconds: 30, alwaysOn: [], idleMinutesByPlugin: {}, idleSecondsByPlugin: {} });
  // 缺省与 null 都不设秒级阈值，配置形状跟旧版完全一致
  assert.equal("idleSeconds" in normalizeHibernation({ enabled: true, idleMinutes: 5 }), false);
  assert.equal("idleSeconds" in normalizeHibernation({ enabled: true, idleMinutes: 5, idleSeconds: null }), false);
  for (const idleSeconds of [0, 86401, 1.5, "30"])
    assert.throws(() => normalizeHibernation({ enabled: true, alwaysOn: [], idleSeconds }), /空闲秒数（1–86400）须为整数/);
  // 单插件自定义：秒与分钟二选一；秒数存到平级的 idleSecondsByPlugin，分钟表里留向上取整的兼容值
  assert.deepEqual(normalizeIdleOverrides({ "a/b": { mode: "custom", idleSeconds: 45 } }),
    { idleMinutesByPlugin: { "a/b": { mode: "custom", idleMinutes: 1 } }, idleSecondsByPlugin: { "a/b": 45 } });
  assert.deepEqual(normalizeIdleOverrides({ "a/b": { mode: "custom", idleMinutes: 2 } }),
    { idleMinutesByPlugin: { "a/b": { mode: "custom", idleMinutes: 2 } }, idleSecondsByPlugin: {} });
  // 显式 idleSecondsByPlugin：兼容分钟自动补齐（向上取整，至少 1）
  assert.deepEqual(normalizeHibernation({ enabled: true, idleMinutes: 5, alwaysOn: [], idleSecondsByPlugin: { "a/b": 90 } }),
    { enabled: true, idleMinutes: 5, alwaysOn: [], idleMinutesByPlugin: { "a/b": { mode: "custom", idleMinutes: 2 } }, idleSecondsByPlugin: { "a/b": 90 } });
  assert.deepEqual(normalizeHibernation({ enabled: true, idleMinutes: 5, alwaysOn: [], idleSecondsByPlugin: { "a/b": 17 } }).idleMinutesByPlugin,
    { "a/b": { mode: "custom", idleMinutes: 1 } });
  for (const idleSecondsByPlugin of [{ "a/b": 0 }, { "a/b": 86401 }, { "a/b": 1.5 }, { "a/b": "45" }, { "../a": 30 }, [], "x"])
    assert.throws(() => normalizeHibernation({ enabled: true, idleMinutes: 5, alwaysOn: [], idleSecondsByPlugin }), /插件休眠设置无效/);
  for (const idleSeconds of [0, 86401, 1.5, "45"])
    assert.throws(() => normalizeIdleOverrides({ "a/b": { mode: "custom", idleSeconds } }), /插件休眠设置无效/);
  assert.throws(() => normalizeIdleOverrides({ "a/b": { mode: "custom", idleMinutes: 1, idleSeconds: 45 } }), /插件休眠设置无效/);
  // plugin.yaml 的出厂声明
  assert.deepEqual(pluginHibernationDeclaration({ idleSeconds: 30 }), { idleSeconds: 30 });
  assert.deepEqual(pluginHibernationDeclaration({ idleMinutes: 2 }), { idleMinutes: 2 });
  for (const idleSeconds of [0, 86401, 1.5, "30"])
    assert.throws(() => pluginHibernationDeclaration({ idleSeconds }), /hibernation\.idleSeconds 须为 1–86400 的整数/);
  assert.throws(() => pluginHibernationDeclaration({ idleMinutes: 1, extra: 2 }), /只支持 idleMinutes \/ idleSeconds/);
  // effectiveIdleMs 优先级：custom 覆盖 > 出厂声明 > 全局，每一档秒优先于分钟
  const globalMinutes = normalizeHibernation({ enabled: true, idleMinutes: 5, alwaysOn: [] });
  assert.equal(effectiveIdleMs(globalMinutes, "a/b"), 300_000);
  assert.equal(effectiveIdleMs(normalizeHibernation({ enabled: true, idleMinutes: 5, idleSeconds: 45, alwaysOn: [] }), "a/b"), 45_000);
  assert.equal(effectiveIdleMs(globalMinutes, "a/b", { idleSeconds: 20 }), 300_000, "没选出厂默认时出厂声明不生效");
  const factory = normalizeHibernation({ enabled: true, idleMinutes: 5, alwaysOn: [], idleMinutesByPlugin: { "a/b": { mode: "plugin" } } });
  assert.equal(effectiveIdleMs(factory, "a/b", { idleMinutes: 10, idleSeconds: 20 }), 20_000, "出厂档秒优先于分钟");
  assert.equal(effectiveIdleMs(factory, "a/b", { idleMinutes: 10 }), 600_000, "没有出厂秒时回退出厂分钟");
  const customSeconds = normalizeHibernation({ enabled: true, idleMinutes: 5, idleSeconds: 45, alwaysOn: [],
    idleMinutesByPlugin: { "a/b": { mode: "custom", idleSeconds: 3 } } });
  assert.equal(effectiveIdleMs(customSeconds, "a/b", { idleSeconds: 20 }), 3_000, "自定义秒压过出厂与全局");
  const customMinutes = normalizeHibernation({ enabled: true, idleMinutes: 5, alwaysOn: [],
    idleMinutesByPlugin: { "a/b": { mode: "custom", idleMinutes: 2 } } });
  assert.equal(effectiveIdleMs(customMinutes, "a/b", { idleSeconds: 20 }), 120_000, "自定义分钟同样压过出厂");
  // 快照的两个兼容字段都从同一份最终生效时间算：不足整分钟的给秒，分钟向上取整
  assert.deepEqual(idleThresholdFields(effectiveIdleMs(customSeconds, "a/b")), { idleMinutes: 1, idleSeconds: 3 });
  assert.deepEqual(idleThresholdFields(effectiveIdleMs(normalizeHibernation({ enabled: true, idleMinutes: 5, idleSeconds: 45, alwaysOn: [] }), "a/b")),
    { idleMinutes: 1, idleSeconds: 45 });
  assert.deepEqual(idleThresholdFields(effectiveIdleMs(globalMinutes, "a/b")), { idleMinutes: 5, idleSeconds: null });
  assert.deepEqual(idleThresholdFields(effectiveIdleMs(customMinutes, "a/b")), { idleMinutes: 2, idleSeconds: null });
  // 磁盘形状：秒级阈值与 hibernation 平级，hibernation 里永远只有旧版认识的三个键
  const stored = hibernationToRuntime(normalizeHibernation({ enabled: true, idleMinutes: 5, idleSeconds: 45, alwaysOn: [] }));
  assert.deepEqual(stored, { hibernation: { enabled: true, idleMinutes: 5, alwaysOn: [] }, idleSeconds: 45, idleSecondsCompatMinutes: 5 });
  assert.deepEqual(hibernationFromRuntime(stored),
    { enabled: true, idleMinutes: 5, idleSeconds: 45, alwaysOn: [], idleMinutesByPlugin: {}, idleSecondsByPlugin: {} });
  assert.equal("idleSeconds" in hibernationFromRuntime({ hibernation: { enabled: true, idleMinutes: 5, alwaysOn: [] } }), false);
  assert.equal("idleSeconds" in hibernationToRuntime(normalizeHibernation({ enabled: true, idleMinutes: 5 })), false);
});

test("单插件秒数存平级：旧版改过分钟或清掉覆盖后，秒数作废（旧版为准）；仍对得上才沿用", () => {
  const hibernation = { enabled: true, idleMinutes: 5, alwaysOn: [] };
  // 新版写下的形状：idleMinutesByPlugin 里是兼容分钟 1，秒数在平级字段 17
  const saved = { hibernation, idleMinutesByPlugin: { probe: { mode: "custom", idleMinutes: 1 } }, idleSecondsByPlugin: { probe: 17 } };
  assert.deepEqual(hibernationFromRuntime(saved).idleSecondsByPlugin, { probe: 17 });
  assert.equal(effectiveIdleMs(hibernationFromRuntime(saved), "probe"), 17_000);
  // 旧版（0.1.38）读得懂的只有这两张表里的旧形状：hibernation 三个键、单插件只有 mode/idleMinutes
  assert.deepEqual(Object.keys(saved.hibernation).sort(), ["alwaysOn", "enabled", "idleMinutes"]);
  assert.deepEqual(saved.idleMinutesByPlugin.probe, { mode: "custom", idleMinutes: 1 });
  // 旧版把它改成 12 分钟（idleSecondsByPlugin 原样留着）→ 重新升级后以 12 分钟为准，旧秒数作废
  const oldEdited = { hibernation, idleMinutesByPlugin: { probe: { mode: "custom", idleMinutes: 12 } }, idleSecondsByPlugin: { probe: 17 } };
  assert.deepEqual(hibernationFromRuntime(oldEdited).idleSecondsByPlugin, {});
  assert.equal(effectiveIdleMs(hibernationFromRuntime(oldEdited), "probe"), 12 * 60_000);
  // 旧版把它改回跟随全局（删掉覆盖）→ 秒数同样作废，回落到全局
  const oldCleared = { hibernation, idleMinutesByPlugin: {}, idleSecondsByPlugin: { probe: 17 } };
  assert.deepEqual(hibernationFromRuntime(oldCleared).idleSecondsByPlugin, {});
  assert.equal(effectiveIdleMs(hibernationFromRuntime(oldCleared), "probe"), 5 * 60_000);
  // 旧版改成"出厂默认"档 → 秒数作废
  const oldPlugin = { hibernation, idleMinutesByPlugin: { probe: { mode: "plugin" } }, idleSecondsByPlugin: { probe: 17 } };
  assert.deepEqual(hibernationFromRuntime(oldPlugin).idleSecondsByPlugin, {});
  // 旧版不动它、只是改了别的插件 → 秒数照旧生效
  const untouched = { hibernation, idleMinutesByPlugin: { probe: { mode: "custom", idleMinutes: 1 }, other: { mode: "plugin" } },
    idleSecondsByPlugin: { probe: 17 } };
  assert.deepEqual(hibernationFromRuntime(untouched).idleSecondsByPlugin, { probe: 17 });
  // 上一次版本（ea6f93e）写下的旧形状也能读：秒数在 idleMinutesByPlugin 里
  const legacyDisk = { hibernation, idleMinutesByPlugin: { probe: { mode: "custom", idleSeconds: 17 } } };
  assert.deepEqual(hibernationFromRuntime(legacyDisk).idleSecondsByPlugin, { probe: 17 });
  assert.deepEqual(hibernationFromRuntime(legacyDisk).idleMinutesByPlugin, { probe: { mode: "custom", idleMinutes: 1 } });
});

test("秒级阈值：轮询间隔自适应，1 秒配置把 500ms 夹到 1000ms，没有秒级配置仍是 15000ms", async t => {
  const f = await fixture(t, [{ id: "quick", setup: tool("quick_ping") }]);
  const { runtime, snapshot } = f;
  const poll = () => (runtime as unknown as { idlePollMs(): number }).idlePollMs();
  assert.equal(poll(), 15_000, "只配了分钟（全局 1 分钟）时保持旧的 15 秒");
  await runtime.setHibernation({ ...settings, idleSeconds: 1 });
  assert.equal(poll(), 1_000, "1 秒 / 2 = 500ms，被夹到 1000ms");
  assert.equal(snapshot("quick").idleSeconds, 1);
  await runtime.collectIdle(Date.now() + 2000);
  assert.equal(snapshot("quick").state, "sleeping", "1 秒阈值到点就睡");
  // 去掉秒级配置：间隔回到 15 秒
  await runtime.setHibernation({ ...settings, idleMinutesByPlugin: { quick: { mode: "custom", idleMinutes: 1 } } });
  assert.equal(poll(), 15_000);
  assert.equal(snapshot("quick").idleSeconds, null);
});

test("出厂秒级阈值：plugin.yaml 的 hibernation.idleSeconds 进快照、只在选「出厂默认」时生效", async t => {
  const f = await fixture(t, [
    { id: "factory", setup: tool("factory_ping"), manifest: { hibernation: { idleSeconds: 40 } } },
    { id: "plain", setup: tool("plain_ping") },
  ]);
  const { runtime, snapshot } = f;
  assert.equal(snapshot("factory").pluginIdleSeconds, 40);
  assert.equal(snapshot("factory").pluginIdleMinutes, null);
  // 出厂秒也参与最小阈值：40 秒 / 2 = 20 秒，仍被 15 秒封顶
  assert.equal((runtime as unknown as { idlePollMs(): number }).idlePollMs(), 15_000);
  // 跟随全局时用全局 1 分钟，不上出厂 40 秒
  assert.equal(snapshot("factory").idleSeconds, null);
  await runtime.setHibernation({ ...settings, idleMinutesByPlugin: { factory: { mode: "plugin" } } });
  assert.equal(snapshot("factory").idleSeconds, 40);
  await f.idle();
  assert.equal(snapshot("factory").state, "sleeping", "出厂 40 秒生效");
  assert.equal(snapshot("plain").state, "sleeping");
});

test("轮询按实际生效的阈值安排：清单声明 2 秒但选的是全局 1 分钟 → 15 秒；改选出厂档才收紧到 1 秒", async t => {
  const f = await fixture(t, [{ id: "boot", setup: tool("boot_ping"), manifest: { hibernation: { idleSeconds: 2 } } }]);
  const timer = () => (f.runtime as unknown as { idleTimer?: { _idleTimeout?: number } }).idleTimer;
  assert.equal(timer()?._idleTimeout, 15_000, "跟随全局（1 分钟）：出厂 2 秒没被选中就不收紧轮询");
  await f.runtime.setHibernation({ ...settings, idleMinutesByPlugin: { boot: { mode: "plugin" } } });
  assert.equal(timer()?._idleTimeout, 1_000, "选出厂档：2 秒 / 2 = 1000ms");
  assert.equal(f.snapshot("boot").idleSeconds, 2);
  await f.runtime.setHibernation({ ...settings, idleMinutesByPlugin: {} });
  assert.equal(timer()?._idleTimeout, 15_000, "改回全局：回到 15 秒");
});

test("休眠资格变化后轮询间隔跟着重算：最后一个短间隔插件被 pin 成常驻，定时器回到 15 秒", async t => {
  const f = await fixture(t, [
    // 只在工具被调用时才去拿 models.connection：apply 时干净，所以一开始能睡、轮询也收紧。
    { id: "later", manifest: { hibernation: { idleSeconds: 1 } },
      setup: tool("later_ping", `const models = ctx.get("models"); try { models.connection("nope"); } catch {} return "ok";`) },
  ]);
  const timer = () => (f.runtime as unknown as { idleTimer?: { _idleTimeout?: number } }).idleTimer;
  await f.runtime.setHibernation({ ...settings, idleMinutesByPlugin: { later: { mode: "plugin" } } });
  assert.equal(timer()?._idleTimeout, 1_000, "选出厂 1 秒：轮询收紧到 1000ms");
  assert.equal(f.snapshot("later").eligible, true);
  assert.equal((await f.tools.call("later_ping", {}, full)).ok, true);
  assert.equal(f.snapshot("later").eligible, false, "调了 models.connection → pin 成常驻");
  assert.equal(timer()?._idleTimeout, 15_000, "没有可睡的短间隔插件了，轮询回到 15 秒");
});

test("秒级阈值从 config.json 读回：plugin_runtime.idleSeconds 平级、出厂秒生效", async t => {
  const f = await fixture(t, [{ id: "warm", setup: tool("warm_ping") }], true,
    { enabled: true, idleMinutes: 5, idleSeconds: 2, alwaysOn: [], idleMinutesByPlugin: {}, idleSecondsByPlugin: {} });
  const { runtime, snapshot } = f;
  assert.equal(snapshot("warm").idleSeconds, 2);
  // 2 秒 / 2 = 1000ms，正好落在下限
  assert.equal((runtime as unknown as { idlePollMs(): number }).idlePollMs(), 1_000);
  await runtime.setHibernation({ enabled: true, idleMinutes: 5, idleSeconds: 2, alwaysOn: [], idleMinutesByPlugin: {}, idleSecondsByPlugin: {} });
  await runtime.collectIdle(Date.now() + 2500);
  assert.equal(snapshot("warm").state, "sleeping");
});

test("只读查询放行：models.list / models.visionBinding / personas.list / sessions.list / sessions.queueState 不常驻，其余服务方法一调就 pin", async t => {
  const { snapshot, idle, tools } = await fixture(t, [
    { id: "reader", setup: `
      const models = ctx.get("models");
      const personas = ctx.get("personas");
      const sessions = ctx.get("sessions");
      models.list(); models.visionBinding(); personas.list(); await sessions.list(); await sessions.queueState("probe");
      note("listed");
      ` + tool("reader_ping", `return "ok";`) },
    { id: "connector", setup: `
      const models = ctx.get("models");
      try { models.connection("nope"); } catch {}
      ` + tool("connector_ping", `return "ok";`) },
    { id: "contextor", setup: `
      const sessions = ctx.get("sessions");
      try { sessions.context("nope", "a"); } catch {}
      ` + tool("contextor_ping", `return "ok";`) },
    { id: "provider", setup: `ctx.provide("voice.tone", { value() { return "ok"; } });` + tool("provider_ping") },
    { id: "consumer", manifest: { depends: ["voice.tone"] }, setup: `ctx.get("voice.tone");` + tool("consumer_ping") },
  ]);
  await idle();
  // 放行表里的只读查询：不 pin，睡着后唤醒照常可用
  assert.equal(snapshot("reader").eligible, true);
  assert.equal(snapshot("reader").state, "sleeping");
  assert.ok((await tools.call("reader_ping", {}, full)).ok);
  assert.equal(snapshot("reader").state, "running");
  assert.equal(snapshot("reader").eligible, true);
  // 同一个服务里不在表上的方法（models.connection / sessions.context）：一调就 pin
  assert.equal(snapshot("connector").eligible, false);
  assert.equal(snapshot("contextor").eligible, false);
  // 提供者仍被「提供服务」pin；第三方服务的消费者按原样 pin
  assert.equal(snapshot("provider").eligible, false);
  assert.equal(snapshot("consumer").eligible, false);
});

test("子进程算 busy 不算 resident：子进程还在就不睡，退出后照常休眠", async t => {
  const { snapshot, idle, trace } = await fixture(t, [
    { id: "spawner", setup: `
      const { spawn } = await import("node:child_process");
      const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 2500)"], { stdio: "ignore" });
      note("child " + child.pid);
      ` + tool("spawner_ping") },
  ]);
  await idle();
  // 子进程还活着：这次空闲检查判 busy，插件不睡，也没有被 pin 成常驻
  assert.equal(snapshot("spawner").state, "running");
  assert.equal(snapshot("spawner").eligible, true);
  assert.equal((await trace("spawner")).filter(line => line === "start").length, 1);
  await delay(3000);
  await idle();
  assert.equal(snapshot("spawner").state, "sleeping");
  assert.equal(snapshot("spawner").eligible, true);
});

test("hibernationUses 声明解析：只收「服务.方法」，去重，格式不对或超长拒", () => {
  assert.deepEqual(pluginHibernationUses(undefined), {});
  assert.deepEqual(pluginHibernationUses([]), {});
  assert.deepEqual(pluginHibernationUses(["llm.chat", "llm.chat", "models.list"]), { llm: ["chat"], models: ["list"] });
  for (const bad of ["llm.chat", [1], ["llm"], ["llm.*"], ["llm.chat()"], Array(17).fill("llm.chat")])
    assert.throws(() => pluginHibernationUses(bad as any), /hibernationUses/);
});

test("hibernationUses 声明 llm.chat：工具执行时调模型不常驻，结束后照常睡；未声明与宿主未放行的仍 pin", async t => {
  const { snapshot, idle, tools, trace } = await fixture(t, [
    { id: "declared", manifest: { hibernationUses: ["llm.chat"] }, setup: `ctx.get("llm"); ` +
      tool("declared_ping", `try { await ctx.get("llm").chat({ model: "nope", messages: [] }); } catch { note("chat-error"); } return "ok";`) },
    { id: "plain", setup: `ctx.get("llm"); ` + tool("plain_ping", `return "ok";`) },
    { id: "unlisted", manifest: { hibernationUses: ["sessions.context"] }, setup: `
      const sessions = ctx.get("sessions");
      try { sessions.context("nope", "a"); } catch {}
      ` + tool("unlisted_ping", `return "ok";`) },
  ]);
  await idle();
  assert.equal(snapshot("declared").eligible, true);
  assert.equal(snapshot("declared").state, "sleeping");
  assert.ok((await tools.call("declared_ping", {}, full)).ok);
  assert.ok((await trace("declared")).includes("chat-error"));
  assert.equal(snapshot("declared").eligible, true);
  assert.equal(snapshot("declared").state, "running");
  // 未声明 llm：一取就 pin；声明了但宿主没放行（sessions.context）：调用即 pin
  assert.equal(snapshot("plain").eligible, false);
  assert.equal(snapshot("unlisted").eligible, false);
  await idle();
  assert.equal(snapshot("declared").state, "sleeping");
  assert.equal(snapshot("declared").eligible, true);
});

test("旧清单插件休眠后首次取模型服务可正常调用并转常驻，后续调用仍可用", async t => {
  const { app, idle, tools, snapshot, trace } = await fixture(t, [{
    id: "legacychat", setup: tool("legacy_chat", `
      const llm = args.key === "one" ? ctx.get("llm") : ctx.llm;
      return (await llm.chat({ model: args.key, messages: [] })).text;
    `),
  }]);
  const calls: string[] = [];
  t.mock.method(app.llm, "chat", async ({ model }: any) => {
    calls.push(model);
    return { text: "done-" + model };
  });
  await idle();
  assert.equal(snapshot("legacychat").state, "sleeping");
  for (const key of ["one", "two"]) {
    const reply = await tools.call("legacy_chat", { key }, full);
    assert.ok(reply.ok);
    assert.equal(reply.result, "done-" + key);
    await idle();
    assert.equal(snapshot("legacychat").eligible, false);
    assert.equal(snapshot("legacychat").state, "running");
  }
  assert.deepEqual(calls, ["one", "two"]);
  assert.equal((await trace("legacychat")).filter(line => line === "start").length, 2);
});

test("旧清单唤醒并转常驻后，延迟初始化和已返回工具仍不能借用新请求", async t => {
  const { app, idle, tools, snapshot, trace } = await fixture(t, [{
    id: "legacydelay", setup: `
      const invoke = model => ctx.llm.chat({ model, messages: [] });
      let initReady, oldReady, old;
      const pending = (name, register) => new Promise(register).then(async () => {
        try { await invoke(name); } catch { note("denied-" + name); }
      });
      const init = pending("init", resolve => initReady = resolve);
    ` + tool("legacy_delay", `
      if (args.key === "one") old = pending("old", resolve => oldReady = resolve);
      else {
        initReady(); oldReady();
        await Promise.all([init, old]);
      }
      await invoke(args.key);
      return "ok";
    `),
  }]);
  const calls: string[] = [];
  t.mock.method(app.llm, "chat", async ({ model }: any) => { calls.push(model); return { text: "ok" }; });
  await idle();
  assert.equal(snapshot("legacydelay").state, "sleeping");
  for (const key of ["one", "two"]) assert.ok((await tools.call("legacy_delay", { key }, full)).ok);
  assert.deepEqual(calls, ["one", "two"]);
  const denied = (await trace("legacydelay")).filter(line => line.startsWith("denied-"));
  assert.deepEqual(denied.sort(), ["denied-init", "denied-old"]);
});

test("hibernationUses 声明了 llm.chat 但初始化（apply）时就调模型：保持常驻", async t => {
  const { snapshot } = await fixture(t, [
    { id: "inite", manifest: { hibernationUses: ["llm.chat"] }, setup: `
      try { await ctx.get("llm").chat({ model: "nope", messages: [] }); } catch {}
      ` + tool("inite_ping") },
  ]);
  assert.equal(snapshot("inite").eligible, false);
  assert.match(String(snapshot("inite").reason), /初始化/);
});

test("唤醒后的初始化和已结束工具不能借用另一个处理器发起模型请求", async t => {
  const { app, tools, idle, snapshot, trace } = await fixture(t, [{
    id: "overlap", manifest: { hibernationUses: ["llm.chat"] }, setup: `
      const llm = ctx.get("llm");
      const invoke = model => llm.chat({ model, messages: [] });
      // Register the continuations in their original contexts. Release them
      // inside the second handler without relying on timer ordering.
      let releaseInit, releaseOld, old;
      const defer = (key, register) => new Promise(register).then(async () => {
        try { await invoke(key); } catch { note("denied-" + key); }
      });
      const init = defer("init", resolve => releaseInit = resolve);
    ` + tool("overlap_call", `
      if (args.key === "first") {
        old = defer("old", resolve => releaseOld = resolve);
      } else {
        releaseInit(); releaseOld();
        await Promise.all([init, old]);
        if (args.key === "model") await invoke("handler");
      }
      return "ok";
    `),
  }]);
  const calls: string[] = [];
  t.mock.method(app.llm, "chat", async ({ model }: any) => { calls.push(model); return { text: "ok" }; });
  for (const key of ["local", "model"]) {
    await idle();
    assert.equal(snapshot("overlap").state, "sleeping");
    assert.ok((await tools.call("overlap_call", { key: "first" }, full)).ok);
    assert.ok((await tools.call("overlap_call", { key }, full)).ok);
    assert.equal(snapshot("overlap").state, "running");
    assert.deepEqual(calls, key === "local" ? [] : ["handler"]);
  }
  const denied = (await trace("overlap")).filter(line => line.startsWith("denied-"));
  assert.deepEqual(denied.sort(), ["denied-init", "denied-init", "denied-old", "denied-old"]);
});

test("事件、页面和接口唤醒后只有当前入口可以调用模型", async t => {
  const { app, runtime, idle, snapshot, trace } = await fixture(t, [{
    id: "modelentry", manifest: {
      hibernationEvents: ["channel/message", "channel/reply"], hibernationUses: ["llm.chat"],
    }, setup: `
      let release;
      const chat = model => ctx.llm.chat({ model, messages: [] });
      const pending = new Promise(resolve => release = resolve).then(async () => {
        try { await chat("init"); } catch { note("denied"); }
      });
      async function handle(name) {
        release();
        await pending;
        await chat(name);
      }
      for (const name of ["channel/message", "channel/reply"]) ctx.on(name, () => handle(name));
      ctx.web.page("/plugins/modelentry/page", async (req, res) => {
        if (req.rawHeaders.some(item => item.toLowerCase() === "x-whalelife-plugin-invocation")) return res.end("leaked");
        await handle("page");
        res.end("ok");
      });
      ctx.web.api("/plugins/modelentry/api", (req, res) => {
        req.on("end", () => handle("api").then(() => res.end("ok"), e => res.end(e.message)));
        req.resume();
      });
    `,
  }]);
  const calls: string[] = [];
  t.mock.method(app.llm, "chat", async ({ model }: any) => { calls.push(model); return { text: "ok" }; });
  const url = "http://127.0.0.1:" + app.web.server.address().port;
  const login = await fetch(url + "/api/login", { method: "POST", body: "{}" });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const entries = ["channel/message", "channel/reply", "page", "api"];
  for (const entry of entries) {
    await idle();
    // The previous HTTP response can reach fetch before the worker socket closes.
    for (let i = 0; i < 50 && snapshot("modelentry").state === "running"; i++) {
      await delay(20);
      await idle();
    }
    assert.equal(snapshot("modelentry").state, "sleeping", entry);
    if (entry === "page" || entry === "api") {
      const response = await fetch(url + "/plugins/modelentry/" + entry, {
        ...(entry === "api" ? { method: "POST", body: "test" } : {}),
        headers: { Cookie: cookie, "x-whalelife-plugin-invocation": "client" }, signal: AbortSignal.timeout(10000),
      });
      assert.equal(await response.text(), "ok");
    } else {
      runtime.events.emit(entry, {});
      await runtime.events.drain();
    }
    assert.equal(snapshot("modelentry").state, "running");
  }
  assert.deepEqual(calls, entries);
  assert.equal((await trace("modelentry")).filter(line => line === "denied").length, entries.length);
});

test("beginUse/endUse：声明放行的调用在飞时不算空闲，结束后重新计时", async () => {
  let retired = 0;
  const execution = { idleCheck: async () => "ready" };
  const host = { valid: () => true, execution: () => execution as any,
    start: async () => {}, retire: async () => { retired++; }, fault: () => {} };
  const hud = new PluginHibernation(host as any);
  hud.page("p", () => "ok", null, () => () => {});
  hud.started();
  hud.beginUse();
  await hud.collect(Date.now() + 61_000, () => true, 60_000);
  assert.equal(hud.state, "running");
  assert.equal(retired, 0);
  hud.endUse();
  await hud.collect(Date.now() + 61_000, () => true, 60_000);
  assert.equal(hud.state, "sleeping");
  assert.equal(retired, 1);
});

test("hibernationEvents 声明解析：事件名数组，去重，格式不对或超长拒", () => {
  assert.deepEqual(pluginHibernationEvents(undefined), []);
  assert.deepEqual(pluginHibernationEvents([]), []);
  assert.deepEqual(pluginHibernationEvents(["channel/message", "channel/message", "channel/reply"]), ["channel/message", "channel/reply"]);
  for (const bad of ["channel/message", [1], [""], ["a b"], Array(17).fill("channel/message"), ["x".repeat(101)]])
    assert.throws(() => pluginHibernationEvents(bad as any), /hibernationEvents/);
});

test("hibernationEvents 声明 channel/message：睡着后事件来到先唤醒再处理；未声明或宿主未放行的事件仍 pin", async t => {
  const { runtime, snapshot, idle, trace } = await fixture(t, [
    { id: "woken", manifest: { hibernationEvents: ["channel/message"] }, setup:
      `ctx.on("channel/message", event => note("msg:" + event.type));` },
    { id: "unlisted", manifest: { hibernationEvents: ["tool/called"] }, setup:
      `ctx.on("tool/called", event => note("called:" + event.name));` },
  ]);
  assert.equal(snapshot("woken").eligible, true);
  assert.equal(snapshot("unlisted").eligible, false);
  assert.match(String(snapshot("unlisted").reason), /持续接收事件/);
  await idle();
  assert.equal(snapshot("woken").state, "sleeping");
  runtime.events.emit("channel/message", { type: "message" });
  await runtime.events.drain();
  assert.equal(snapshot("woken").state, "running");
  assert.deepEqual(await trace("woken"), ["start", "start", "msg:message"]);
  // 再闲下来还能睡，再收到事件还能醒
  await idle();
  assert.equal(snapshot("woken").state, "sleeping");
  runtime.events.emit("channel/message", { type: "reply" });
  await runtime.events.drain();
  assert.deepEqual(await trace("woken"), ["start", "start", "msg:message", "start", "msg:reply"]);
});

test("并发事件只唤醒一次、每条各送一次；只声明一部分事件时照旧 pin", async t => {
  const { runtime, snapshot, idle, trace } = await fixture(t, [
    { id: "both", manifest: { hibernationEvents: ["channel/message", "channel/reply"] }, setup:
      `ctx.on("channel/message", event => note("msg:" + event.n)); ctx.on("channel/reply", event => note("reply:" + event.n));` },
    { id: "partial", manifest: { hibernationEvents: ["channel/message"] }, setup:
      `ctx.on("channel/message", event => note("msg:" + event.n)); ctx.on("channel/reply", event => note("reply:" + event.n));` },
  ]);
  assert.equal(snapshot("both").eligible, true);
  assert.equal(snapshot("partial").eligible, false);
  assert.match(String(snapshot("partial").reason), /持续接收事件/);
  await idle();
  assert.equal(snapshot("both").state, "sleeping");
  runtime.events.emit("channel/message", { n: 1 });
  runtime.events.emit("channel/reply", { n: 2 });
  await runtime.events.drain();
  assert.equal(snapshot("both").state, "running");
  assert.deepEqual((await trace("both")).filter(line => line === "start"), ["start", "start"]);
  assert.deepEqual(await trace("both"), ["start", "start", "msg:1", "reply:2"]);
});


test("hibernationEvents 监听清理：休眠中停用、重载、唤醒失败后旧订阅都不残留", async t => {
  const { runtime, snapshot, idle, trace, data } = await fixture(t, [
    { id: "ev", manifest: { hibernationEvents: ["channel/message"] }, setup:
      `ctx.on("channel/message", event => note("msg:" + event.n));
      if (existsSync(file("fail"))) throw Error("wake boom");` },
  ]);
  const errors: any[] = [];
  t.mock.method(runtime.logger, "error", (...args: any[]) => { errors.push(args[0]); });
  const emit = async (n: number) => { runtime.events.emit("channel/message", { n }); await runtime.events.drain(); };

  // 休眠中停用：监听撤掉；事件不再转发，也不产生「插件事件处理失败」
  await idle();
  assert.equal(snapshot("ev").state, "sleeping");
  await runtime.action("ev", "stop");
  await emit(1);
  assert.deepEqual(await trace("ev"), ["start"]);
  assert.deepEqual(errors, []);

  // 连续三次「休眠 → 重载」：每次只留一份订阅（发一次只处理一次）；最后停用后归零
  await runtime.action("ev", "start");
  assert.equal(snapshot("ev").eligible, true);
  for (let i = 0; i < 3; i++) {
    await idle();
    assert.equal(snapshot("ev").state, "sleeping");
    await runtime.action("ev", "reload");
    assert.equal(snapshot("ev").eligible, true);
  }
  await emit(5);
  assert.equal((await trace("ev")).filter(line => line === "msg:5").length, 1);
  await runtime.action("ev", "stop");
  await emit(6);
  assert.equal((await trace("ev")).filter(line => line === "msg:6").length, 0);
  assert.deepEqual(errors, []);

  // 唤醒失败后：旧监听清掉；再发事件不会多出失败日志
  await runtime.action("ev", "start");
  assert.equal(snapshot("ev").eligible, true);
  await idle();
  assert.equal(snapshot("ev").state, "sleeping");
  await writeFile(data("ev", "fail"), "");
  await emit(7);
  assert.ok(errors.length >= 1, "唤醒失败要留下日志");
  const afterFail = errors.length;
  await emit(8);
  assert.equal(errors.length, afterFail);
  assert.equal((await trace("ev")).filter(line => line === "msg:8").length, 0);
});

test("休眠时插件在 abort 里调 off() 不会撤掉唤醒入口：睡着后事件照样叫醒、逐条送达", async t => {
  const { runtime, snapshot, idle, trace } = await fixture(t, [
    { id: "off", manifest: { hibernationEvents: ["channel/message"] }, setup:
      `const off = ctx.on("channel/message", event => note("msg:" + event.n));
      ctx.signal.addEventListener("abort", () => off(), { once: true });` },
  ]);
  const listeners = () => (runtime.events as any).listeners.get("channel/message")?.size ?? 0;
  const emit = async (n: number) => { runtime.events.emit("channel/message", { n }); await runtime.events.drain(); };
  assert.equal(snapshot("off").eligible, true);
  assert.equal(listeners(), 1);
  await idle();
  assert.equal(snapshot("off").state, "sleeping");
  assert.equal(listeners(), 1);
  for (const n of [1, 2, 3]) {
    await emit(n);
    assert.equal(snapshot("off").state, "running");
  }
  assert.deepEqual((await trace("off")).filter(line => line.startsWith("msg:")), ["msg:1", "msg:2", "msg:3"]);
  await runtime.action("off", "stop");
  assert.equal(listeners(), 0);
});

test("反复唤醒不累积宿主清理回调：订阅每轮只换 handler，停用后归零", async t => {
  const { runtime, snapshot, idle, trace } = await fixture(t, [
    { id: "cycle", manifest: { hibernationEvents: ["channel/message", "channel/reply"] }, setup:
      `ctx.on("channel/message", event => note("msg:" + event.n));
      ctx.on("channel/reply", event => note("reply:" + event.n));` },
  ]);
  const scope = () => (runtime.records.get("cycle") as any).cordis.scope;
  const disposables = () => scope().disposables.length;
  const listeners = () => ["channel/message", "channel/reply"].map(name => (runtime.events as any).listeners.get(name)?.size ?? 0);
  const base = disposables();
  for (let i = 1; i <= 6; i++) {
    await idle();
    assert.equal(snapshot("cycle").state, "sleeping");
    runtime.events.emit("channel/message", { n: i });
    runtime.events.emit("channel/reply", { n: i });
    await runtime.events.drain();
    assert.equal(snapshot("cycle").state, "running");
    assert.equal(disposables(), base);
    assert.deepEqual(listeners(), [1, 1]);
  }
  const events = (await trace("cycle")).filter(line => line.startsWith("msg:") || line.startsWith("reply:"));
  assert.deepEqual(events, [1, 2, 3, 4, 5, 6].flatMap(n => ["msg:" + n, "reply:" + n]));
  await runtime.action("cycle", "stop");
  assert.equal(disposables(), 0);
  assert.deepEqual(listeners(), [0, 0]);
});
