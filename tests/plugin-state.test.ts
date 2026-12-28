import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import fs, { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { Runtime } from "../core/runtime.ts";
import { PluginProcess } from "../core/plugin-process.ts";
import { PluginRPC } from "../core/plugin-rpc.ts";
import type { Context } from "../core/context.ts";
import { boot } from "../core/index.ts";
import { temporaryDirectory } from "./temporary-directory.ts";
import { startWeb } from "../core/web.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "whale-plugin-state-"));
  const logger: any = { info() {}, warn() {}, error() {} };
  const hits: string[] = [], cleanups: string[] = [];
  let runtime: Runtime;
  const plugin = async (id: string, body = "", manifest: any = {}) => {
    const dir = join(root, "plugins", id.split("/").join("/sub/"));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "plugin.yaml"), JSON.stringify({ id: id.split("/").at(-1), name: id, description: "fixture", version: "1.0.0", ...manifest }));
    await writeFile(join(dir, "index.ts"), `export async function apply(ctx) {
      const probe = ctx.get('probe'); probe.hits.push(${JSON.stringify(id)});
      ctx.effect(() => () => probe.cleanups.push(${JSON.stringify(id)}));
      ${body}
    }`);
    return dir;
  };
  const boot = async () => {
    if (runtime) await runtime.bus.stop();
    runtime = new Runtime(root, logger);
    await runtime.builtin("probe", { hits, cleanups });
    await runtime.bus.start();
    await runtime.scan();
    return runtime;
  };
  const state = async () => JSON.parse(await readFile(join(root, "config/plugins.json"), "utf8"));
  t.after(async () => {
    await runtime?.bus.stop();
    assert.equal(dirname(resolve(root)), resolve(tmpdir()));
    await rm(root, { recursive: true, force: true });
  });
  return { root, plugin, boot, state, hits, cleanups };
}

test("an explicit stop survives a cold restart without importing the disabled entry; enabling persists too", async (t) => {
  const f = await fixture(t), dir = await f.plugin("qq");
  let runtime = await f.boot();
  await runtime.action("qq", "stop");
  assert.deepEqual((await f.state()).disabled, ["qq"]);
  assert.deepEqual(f.cleanups, ["qq"]);
  await writeFile(join(dir, "index.ts"), "throw Error('disabled code must not run');");
  runtime = await f.boot();
  assert.equal(runtime.records.get("qq").status, "stopped");
  assert.equal(runtime.list().find(x => x.id === "qq")?.enabled, false);
  assert.deepEqual(f.hits, ["qq"]);
  await f.plugin("qq");
  await runtime.action("qq", "start");
  assert.deepEqual((await f.state()).disabled, []);
  runtime = await f.boot();
  assert.equal(runtime.records.get("qq").status, "active");
  assert.deepEqual(f.hits, ["qq", "qq", "qq"]);
});

test("parent off blocks children; child choices survive explicit loading, parent reload and cold restart", async (t) => {
  const f = await fixture(t);
  await f.plugin("qq", "await ctx.plugin({ id: 'manual' });", { sub: ["manual", "auto"] });
  await f.plugin("qq/manual"); await f.plugin("qq/auto");
  let runtime = await f.boot();
  await runtime.action("qq/manual", "stop");
  await runtime.action("qq", "reload");
  assert.equal(runtime.records.get("qq/manual").status, "stopped");
  assert.equal(runtime.records.get("qq/auto").status, "active");
  await runtime.action("qq", "stop");
  assert.equal(runtime.records.get("qq/auto").status, "blocked");
  runtime = await f.boot();
  assert.equal(runtime.records.get("qq/manual").status, "stopped");
  assert.equal(runtime.records.get("qq/auto").status, "blocked");
  await assert.rejects(runtime.action("qq/manual", "start"), /父插件/);
  assert.deepEqual((await f.state()).disabled, ["qq", "qq/manual"]);
  await runtime.action("qq", "start");
  assert.equal(runtime.records.get("qq/manual").status, "stopped");
  assert.equal(runtime.records.get("qq/auto").status, "active");
  assert.equal(f.hits.filter(x => x === "qq/manual").length, 1);
});

async function childFixture(t: TestContext, gate?: (id: string) => Promise<boolean>) {
  const root = await temporaryDirectory("whale-concurrent-child-");
  let runtime: Runtime;
  // A duplicate process would disappear from runtime.records. Track every start
  // so that even a regression cannot leave the unlisted process behind.
  const processes: PluginProcess[] = [];
  t.after(async () => {
    try { await runtime?.bus.stop(); }
    finally { await Promise.all(processes.map(p => p.close())); }
  });
  runtime = new Runtime(root, { info() {}, warn() {}, error() {} } as any);
  const start = PluginProcess.prototype.start;
  t.mock.method(PluginProcess.prototype, "start", function (this: PluginProcess, dir: string) {
    processes.push(this);
    return start.call(this, dir);
  });
  const events: [string, number][] = [];
  const pids = (event: string) => events.filter(([name]) => name === event).map(([, pid]) => pid);
  await runtime.builtin("probe", { gate, note(name: string, pid: number) { events.push([name, pid]); } });
  await runtime.bus.start();
  async function plugin(id: string, body: string, depends: string[] = []) {
    const dir = join(root, "plugins", id.split("/").join("/sub/"));
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "plugin.yaml"), JSON.stringify({
      id: id.split("/").at(-1), name: id, description: "fixture", version: "1.0.0", depends: ["probe", ...depends],
    }));
    await writeFile(join(dir, "index.ts"), `export async function apply(ctx) {
      const probe = ctx.get("probe"), note = name => probe.note(name, process.pid);
      ${body}
    }`);
    return dir;
  }
  async function update() {
    runtime.events.emit("memory/updated", { session: "fixture" });
    await runtime.events.drain();
  }
  return { runtime, processes, plugin, pids, update };
}

function barrier() {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  return { ready, release };
}

test("starting a child during disabled discovery takes effect on the first request", { timeout: 20000 }, async t => {
  const entered = barrier(), resume = barrier();
  t.after(resume.release);
  const { runtime, plugin, pids, processes, update } = await childFixture(t);
  const id = "parent/child";
  await plugin("parent", 'ctx.on("plugin:parent:discover", () => ctx.plugin({ id: "child" }));');
  const dir = await plugin(id, 'note("apply"); ctx.on("memory/updated", () => note("updated"));');
  await runtime.pluginState.setEnabled(id, false);
  await runtime.scan();
  assert.equal(runtime.records.get(id).status, "stopped");

  // Hold the disabled record open while it scans its own subdirectory.
  const { readdir } = fs;
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  t.mock.method(fs, "readdir", async (path: string, options: any) => {
    if (path === join(dir, "sub")) { entered.release(); await resume.ready; }
    return readdir(path, options);
  });
  syncBuiltinESMExports();
  runtime.events.emit("plugin:parent:discover", {});
  try {
    await Promise.race([entered.ready, runtime.events.drain().then(() => assert.fail("expected child discovery"))]);
    const load = runtime.loadPath.bind(runtime);
    t.mock.method(runtime, "loadPath", (target: string) => {
      const result = load(target);
      if (target === id) resume.release();
      return result;
    });
    const enabled = await runtime.action(id, "start");
    await update();
    assert.equal(enabled.status, "active", enabled.error);
    assert.equal(runtime.records.get(id), enabled);
    assert.equal(runtime.pluginState.enabled(id), true);
    assert.deepEqual(pids("apply"), [enabled.execution.pid]);
    assert.deepEqual(pids("updated"), [enabled.execution.pid]);
    await runtime.action(id, "stop");
    await update();
    assert.equal(enabled.execution.dead, true);
    assert.equal(runtime.pluginState.enabled(id), false);
    assert.deepEqual(pids("updated"), [enabled.execution.pid]);
    assert.equal(processes.length, 2);
  } finally { resume.release(); }
});

for (const outcome of ["success", "failure", "stop"]) {
  test(`startup config reads wait for the previous worker's atomic replacement: ${outcome}`, { timeout: 20000 }, async t => {
    const entered = barrier(), resume = barrier(), reading = barrier(), finished = barrier();
    t.after(resume.release);
    const { runtime, plugin, pids } = await childFixture(t, async () => {
      // The worker has read another file. Its next call is the synchronous
      // config read. Wait for dispatch without racing a timer or the filesystem.
      const receive = PluginRPC.prototype.receive;
      t.mock.method(PluginRPC.prototype, "receive", function (this: PluginRPC, packet: any) {
        receive.call(this, packet);
        if (packet.operation === "apply") reading.release();
      });
      return true;
    });
    const dir = await plugin("writer", `
      await ctx.config.save("pref.json", { value: "confirmed" });
      await ctx.config.save("other.json", { value: "other" });
      ctx.on("memory/updated", () => ctx.config.save("pref.json", { value: "pending" }));
    `);
    await runtime.scan();
    const old = runtime.records.get("writer");
    const target = join(dir, "data", "pref.json");
    const { rename } = fs;
    t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
    t.mock.method(fs, "rename", async (from: string, to: string) => {
      if (to !== target) return rename(from, to);
      entered.release();
      await resume.ready;
      try {
        if (outcome === "failure") throw Error("replacement failed");
        await rename(from, to);
      } finally { finished.release(); }
    });
    syncBuiltinESMExports();
    runtime.events.emit("memory/updated", { session: "old" });
    await Promise.race([entered.ready, runtime.events.drain().then(() => assert.fail("expected old save"))]);
    try {
      await plugin("writer", `
        if (${outcome === "stop"}) void ctx.config.save("pref.json", { value: "queued" }).catch(() => {});
        const pending = ctx.config.read("./pref.json");
        if (ctx.config("other.json").value !== "other" || (await ctx.config.read("other.json")).value !== "other")
          throw Error("unrelated file");
        await probe.gate("reading");
        const snapshot = ctx.config("pref.json");
        if (snapshot instanceof Promise) throw Error("sync config returned a promise");
        note(snapshot.value + ":" + (await pending).value);
      `);
      const reloading = runtime.action("writer", "reload");
      await Promise.race([reading.ready, reloading.then(() => assert.fail("expected startup reads"))]);
      const fresh = runtime.records.get("writer");
      assert.equal(old.execution.dead, true);
      if (outcome === "stop") {
        // The queued write must not hide the old worker's in-flight rename.
        const { readers } = (runtime as any).configWrites.values().next().value.replacing;
        assert.equal(readers.size, 2);
        await runtime.stop("writer");
        assert.equal(fresh.execution.dead, true);
        assert.equal(readers.size, 0, "a cancelled read must detach before the rename finishes");
      }
      resume.release();
      await Promise.all([reloading, finished.ready, runtime.events.drain()]);
      const expected = outcome === "failure" ? "confirmed" : "pending";
      assert.deepEqual(JSON.parse(await readFile(target, "utf8")), { value: expected });
      assert.equal(fresh.status, outcome === "stop" ? "stopped" : "active", fresh.error);
      assert.deepEqual(pids(expected + ":" + expected), outcome === "stop" ? [] : [fresh.execution.pid]);
    } finally { resume.release(); }
  });
}

test("a config replacement retry from an exited worker cannot overwrite its replacement's save", { timeout: 20000 }, async t => {
  const entered = barrier(), resume = barrier(), independent = barrier(), replaced = barrier();
  t.after(resume.release);
  const saved = new Set<string>();
  const { runtime, plugin, pids } = await childFixture(t, async id => {
    saved.add(id);
    if (saved.size === 2) independent.release();
    return true;
  });
  const dir = await plugin("writer", `
    ctx.on("memory/updated", async ({ session }) => {
      const write = ctx.config.save(session === "new" ? "./pref.json" : "pref.json", { value: session });
      if (session === "new") {
        await ctx.config.save("other.json", { value: session });
        await probe.gate("other file");
      }
      await write;
      note("saved-" + session);
    });
  `);
  await plugin("unrelated", `
    ctx.on("memory/updated", async ({ session }) => {
      if (session === "new") {
        await ctx.config.save("pref.json", { value: session });
        await probe.gate("other plugin");
      }
    });
  `);
  await runtime.scan();
  const old = runtime.records.get("writer");
  const target = join(dir, "data", "pref.json");
  const { rename } = fs;
  const attempts: string[] = [];
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  t.mock.method(fs, "rename", async (from: string, to: string) => {
    if (to === target) {
      const { value } = JSON.parse(await readFile(from, "utf8"));
      attempts.push(value);
      if (attempts.length === 1) {
        entered.release();
        await resume.ready;
        throw Object.assign(Error("busy"), { code: "EPERM" });
      }
      if (value === "old") { await rename(from, to); replaced.release(); return; }
    }
    return rename(from, to);
  });
  syncBuiltinESMExports();
  runtime.events.emit("memory/updated", { session: "old" });
  try {
    await Promise.race([entered.ready, runtime.events.drain().then(() => assert.fail("expected old save"))]);
    const fresh = await runtime.action("writer", "reload");
    assert.equal(old.execution.dead, true);
    assert.equal(fresh.status, "active", fresh.error);
    runtime.events.emit("memory/updated", { session: "new" });
    // Wait for independent files, never for the new write queued behind the old one.
    await Promise.race([independent.ready, runtime.events.drain().then(() => assert.fail("expected independent saves"))]);
    resume.release();
    await Promise.all([replaced.ready, runtime.events.drain()]);
    assert.deepEqual(JSON.parse(await readFile(target, "utf8")), { value: "new" });
    assert.deepEqual(attempts, ["old", "old", "new"]);
    assert.deepEqual(pids("saved-new"), [fresh.execution.pid]);
    assert.deepEqual((await fs.readdir(join(dir, "data"))).sort(), ["other.json", "pref.json"]);
  } finally { resume.release(); }
});

test("a failed config save leaves queued writes subject to their own instance lifetime", { timeout: 20000 }, async t => {
  const entered = barrier(), resume = barrier();
  t.after(resume.release);
  const { runtime } = await childFixture(t);
  const writer = async () => {
    let config!: Context["config"];
    await runtime.load("writer", {}, (ctx: Context) => { config = ctx.config; });
    return config;
  };
  const old = await writer();
  const { rename } = fs;
  const attempts: string[] = [];
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  t.mock.method(fs, "rename", async (from: string, to: string) => {
    attempts.push(JSON.parse(await readFile(from, "utf8")).value);
    if (attempts.length === 1) {
      entered.release();
      await resume.ready;
      throw Error("write failed");
    }
    return rename(from, to);
  });
  syncBuiltinESMExports();
  const failed = assert.rejects(old.save("pref.json", { value: "first" }), /write failed/);
  try {
    await entered.ready;
    // Reading without awaiting this worker's own save still sees the last disk state.
    assert.deepEqual(old("pref.json"), {});
    assert.deepEqual(await old.read("pref.json"), {});
    const cancelled = assert.rejects(old.save("./pref.json", { value: "queued" }), /停用/);
    await runtime.stop("writer");
    const fresh = await writer();
    const next = fresh.save("pref.json", { value: "new" });
    resume.release();
    await Promise.all([failed, cancelled, next]);
    assert.deepEqual(attempts, ["first", "new"]);
    assert.deepEqual(await fresh.read("pref.json"), { value: "new" });
    await fresh.save("pref.json", { value: "normal" });
    assert.deepEqual(fresh("pref.json"), { value: "normal" });
  } finally { resume.release(); }
});

test("startup waits for unawaited child registration and then releases the task", { timeout: 20000 }, async t => {
  const entered = barrier(), resume = barrier();
  t.after(resume.release);
  const { runtime, plugin } = await childFixture(t, async () => {
    entered.release();
    await resume.ready;
    return true;
  });
  await plugin("parent/child", 'await probe.gate("child");');
  // No parent directory scan to mask a missing wait for ctx.plugin().
  const starting = runtime.load("parent", {}, (ctx: Context) => {
    void ctx.plugin({ id: "child", apply() {} });
  });
  try {
    await Promise.race([entered.ready, starting.then(() => assert.fail("parent finished before the child"))]);
    assert.equal(runtime.records.get("parent/child").status, "loading");
  } finally { resume.release(); }
  const parent = await starting;
  assert.equal(parent.status, "active", parent.error);
  assert.equal(runtime.records.get("parent/child").status, "active");
  assert.equal(parent.pending.length, 0);
});

test("early child registration rejection fails startup and runtime rejection reaches the caller", async t => {
  const { runtime } = await childFixture(t);
  const failed = await runtime.load("parent", {}, async (ctx: Context) => {
    void ctx.plugin(Promise.reject(Error("bad child module")));
    // Let the rejection occur before apply returns and the host joins startup tasks.
    await new Promise<void>(resolve => setImmediate(resolve));
  });
  assert.equal(failed.status, "failed");
  assert.equal(failed.error, "bad child module");
  assert.equal(failed.pending.length, 0);
  let register!: Context["plugin"];
  const parent = await runtime.load("parent", {}, (ctx: Context) => { register = ctx.plugin; });
  await assert.rejects(register(Promise.reject(Error("late rejection"))), /late rejection/);
  assert.equal(parent.status, "active");
  assert.equal(parent.pending.length, 0);
});

test("a delayed child module cannot register on a replacement parent", async t => {
  const { runtime, plugin, processes } = await childFixture(t);
  await plugin("parent/child", "");
  const resume = barrier();
  let register!: Context["plugin"];
  const old = await runtime.load("parent", {}, (ctx: Context) => { register = ctx.plugin; });
  const late = register(resume.ready.then(() => ({ id: "child", apply() {} })));
  await runtime.stop("parent");
  const fresh = await runtime.load("parent", {}, () => {});
  resume.release();
  await assert.rejects(late, /停用/);
  assert.equal(old.pending.length, 0);
  assert.equal(fresh.status, "active");
  assert.equal(runtime.records.has("parent/child"), false);
  assert.equal(processes.length, 0);
});

test("concurrent child registration owns one worker and one subscription through stop and reload", async t => {
  const { runtime, processes, plugin, pids, update } = await childFixture(t);
  await plugin("parent", `
    const register = () => ctx.plugin({ id: "child", apply() {} });
    const pair = await Promise.all([register(), register()]);
    for (const result of [...pair, await register()]) note(result.id + ":" + result.status);
  `);
  await plugin("parent/child", `
    note("apply");
    ctx.on("whalelife/ready", () => note("ready"));
    ctx.on("memory/updated", () => note("updated"));
    ctx.effect(() => () => note("cleanup"));
  `);
  await runtime.scan();
  const parent = runtime.records.get("parent"), child = runtime.records.get("parent/child");
  assert.equal(parent.status, "active", parent.error);
  assert.equal(child.status, "active", child.error);
  assert.equal(runtime.list().filter(p => p.id === "parent/child").length, 1);
  const pid = child.execution.pid;
  assert.notEqual(pid, process.pid);
  assert.notEqual(pid, parent.execution.pid);
  assert.deepEqual(pids("parent/child:active"), Array(3).fill(parent.execution.pid));
  runtime.events.emit("whalelife/ready", { at: new Date().toISOString() });
  await update();
  await runtime.action("parent/child", "stop");
  await update();
  assert.deepEqual(pids("apply"), [pid]);
  assert.deepEqual(pids("ready"), [pid]);
  assert.deepEqual(pids("updated"), [pid]);
  assert.deepEqual(pids("cleanup"), [pid]);
  assert.equal(child.execution.dead, true);
  assert.equal(processes.length, 2);

  await runtime.action("parent", "reload");
  assert.equal(pids("parent/child:stopped").length, 3);
  assert.deepEqual(pids("apply"), [pid]);
  const restarted = await runtime.action("parent/child", "start");
  await runtime.events.drain();
  await runtime.action("parent", "reload");
  const fresh = runtime.records.get("parent/child");
  assert.equal(restarted.execution.dead, true);
  assert.equal(fresh.parent, runtime.records.get("parent"));
  await update();
  await runtime.action("parent", "stop");
  await update();
  const generations = [pid, restarted.execution.pid, fresh.execution.pid];
  assert.deepEqual(pids("apply"), generations);
  assert.deepEqual(pids("ready"), generations);
  assert.deepEqual(pids("cleanup"), generations);
  assert.deepEqual(pids("updated"), [pid, fresh.execution.pid]);
  assert.equal(fresh.execution.dead, true);
});

test("concurrent child registration shares a failed start, permits a retry and lets siblings start in parallel", async t => {
  let release!: () => void;
  const started = new Set<string>();
  const both = new Promise<void>(resolve => { release = resolve; });
  const { runtime, processes, plugin, pids, update } = await childFixture(t, async id => {
    const first = !started.has(id);
    started.add(id);
    if (started.size === 2) release();
    await both;
    return first;
  });
  await plugin("parent", `
    const register = () => ctx.plugin({ id: "child", apply() {} });
    const first = await Promise.all([register(), register(), ctx.plugin({ id: "sibling", apply() {} })]);
    for (const result of first) note(result.id + ":" + result.status + ":" + (result.error ?? ""));
    for (const result of await Promise.all([register(), register()])) note("retry:" + result.status);
  `);
  await plugin("parent/child", `
    note("apply");
    ctx.on("memory/updated", () => note("updated"));
    ctx.effect(() => () => note("cleanup"));
    if (await probe.gate("child")) throw Error("first attempt");
  `);
  await plugin("parent/sibling", 'await probe.gate("sibling");');
  await runtime.scan();
  const parent = runtime.records.get("parent"), child = runtime.records.get("parent/child");
  assert.equal(parent.status, "active", parent.error);
  assert.equal(child.status, "active", child.error);
  assert.equal(pids("parent/child:failed:first attempt").length, 2);
  assert.equal(pids("parent/sibling:active:").length, 1);
  assert.equal(pids("retry:active").length, 2);
  assert.equal(processes.length, 4);
  await update();
  assert.deepEqual(pids("updated"), [child.execution.pid]);
  assert.deepEqual(pids("cleanup"), [pids("apply")[0]]);
  await runtime.action("parent", "stop");
  assert.deepEqual(pids("cleanup"), pids("apply"));
});

for (const [target, action] of [["parent/child", "stop"], ["parent/child", "reload"], ["parent", "reload"]]) {
  test(`concurrent child registration can be interrupted by ${action} of ${target}`, async t => {
    let enter!: () => void, release!: () => void;
    const entered = new Promise<void>(resolve => { enter = resolve; });
    const held = new Promise<void>(resolve => { release = resolve; });
    let first = true;
    const { runtime, plugin, pids, update } = await childFixture(t, async () => {
      if (first) { first = false; enter(); await held; }
      return false;
    });
    await plugin("parent", `
      ctx.on("plugin:parent:load", async () => {
        const child = { id: "child", apply() {} };
        await Promise.all([ctx.plugin(child), ctx.plugin(child)]);
      });
    `);
    await runtime.scan();
    await plugin("parent/child", `
      note("apply");
      ctx.on("memory/updated", () => note("updated"));
      await probe.gate("child");
    `);
    runtime.events.emit("plugin:parent:load", {});
    try {
      await Promise.race([entered, runtime.events.drain().then(() => assert.fail("expected child start"))]);
      const old = runtime.records.get("parent/child");
      await runtime.action(target, action);
      assert.equal(old.execution.dead, true);
      assert.equal(old.status, target === "parent" ? "blocked" : "stopped");
      if (action === "stop") {
        await update();
        assert.deepEqual(pids("updated"), []);
        await runtime.action("parent/child", "start");
      }
      const fresh = runtime.records.get("parent/child");
      assert.equal(fresh.status, "active", fresh.error);
      assert.notEqual(fresh, old);
      assert.equal(fresh.parent, runtime.records.get("parent"));
      await update();
      assert.deepEqual(pids("apply"), [old.execution.pid, fresh.execution.pid]);
      assert.deepEqual(pids("updated"), [fresh.execution.pid]);
    } finally { release(); }
  });
}

test("a reloaded parent does not inherit a child lookup started by its previous instance", { timeout: 20000 }, async t => {
  const { runtime, plugin, pids } = await childFixture(t);
  await plugin("parent", `
    ctx.on("plugin:parent:load", () => ctx.plugin({ id: "child" }));
  `);
  await runtime.scan();
  await plugin("parent/child", 'note("apply");');
  // Delay discovery before a child record exists for stop() to cancel.
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  const load = runtime.pluginState.load.bind(runtime.pluginState);
  t.mock.method(runtime.pluginState, "load", async () => {
    enter(); await held; await load();
  }, { times: 1 });
  runtime.events.emit("plugin:parent:load", {});
  try {
    await Promise.race([entered, runtime.events.drain().then(() => assert.fail("expected child lookup"))]);
    assert.ok(!runtime.records.has("parent/child"));
    await plugin("parent", `
      const child = await ctx.plugin({ id: "child" });
      if (child.status !== "active") throw Error(child.error ?? child.status);
    `);
    const loadPath = runtime.loadPath.bind(runtime);
    t.mock.method(runtime, "loadPath", (id: string) => {
      const result = loadPath(id);
      if (id === "parent/child") release();
      return result;
    });
    const parent = await runtime.action("parent", "reload");
    assert.equal(parent.status, "active", parent.error);
    const child = runtime.records.get("parent/child");
    assert.equal(child.parent, parent);
    assert.equal(child.status, "active", child.error);
    assert.deepEqual(pids("apply"), [child.execution.pid]);
  } finally { release(); }
});

test("dependency loss can stop a parent while its child is starting", { timeout: 20000 }, async t => {
  let enter!: () => void, release!: () => void;
  const entered = new Promise<void>(resolve => { enter = resolve; });
  const held = new Promise<void>(resolve => { release = resolve; });
  const { runtime, plugin, pids } = await childFixture(t, async () => {
    enter(); await held; return true;
  });
  await plugin("provider", 'ctx.provide("connection", {});');
  await plugin("parent", `
    ctx.on("plugin:parent:load", () => ctx.plugin({ id: "child" }));
  `, ["connection"]);
  await runtime.scan();
  await plugin("parent/child", 'note("apply"); await probe.gate("child");');
  runtime.events.emit("plugin:parent:load", {});
  try {
    await Promise.race([entered, runtime.events.drain().then(() => assert.fail("expected child start"))]);
    const parent = runtime.records.get("parent"), child = runtime.records.get("parent/child");
    assert.equal(child.status, "loading");
    await runtime.action("provider", "stop");
    assert.equal(parent.status, "blocked");
    assert.equal(child.status, "blocked");
    assert.equal(parent.execution.dead, true);
    assert.equal(child.execution.dead, true);
    release();
    await runtime.action("provider", "start");
    const fresh = runtime.records.get("parent/child");
    assert.equal(fresh.parent, runtime.records.get("parent"));
    assert.equal(fresh.status, "active", fresh.error);
    assert.deepEqual(pids("apply"), [child.execution.pid, fresh.execution.pid]);
  } finally { release(); }
});

for (const action of ["stop", "reload"]) {
  test(`parent ${action} immediately revokes resident child routes and tools before sibling cleanup finishes`, async t => {
    const root = await temporaryDirectory("whale-resident-");
    let host: Awaited<ReturnType<typeof boot>> | undefined;
    t.after(async () => { await host?.close(); });
    await mkdir(join(root, "config"));
    await writeFile(join(root, "config/config.json"), JSON.stringify({
      log: { level: "error" }, web: { port: 0, open_browser_on_start: false },
      providers: [], models: [], model_bindings: {}, personas: { a: { name: "A", file: "a.md" } },
      channels: { web: { persona: "a", permission: "full" } }, memory: { root: "memory", budget_tokens: 6000 },
    }));
    async function plugin(id: string, body: string) {
      const dir = join(root, "plugins", id.split("/").join("/sub/"));
      await mkdir(join(dir, "data"), { recursive: true });
      await writeFile(join(dir, "plugin.yaml"), JSON.stringify({
        id: id.split("/").at(-1), name: id, description: "fixture", version: "1.0.0",
      }));
      await writeFile(join(dir, "index.ts"), `import { appendFileSync } from "node:fs";
        export async function apply(ctx) { ${body} }`);
      return dir;
    }
    await plugin("tray", 'await ctx.plugin({ id: "archiver" });');
    await plugin("tray/archiver", "");
    const item = await plugin("tray/item", `
      const save = value => appendFileSync(new URL("./data/writes", import.meta.url), value + "\\n");
      ctx.web.api("/plugins/tray/item/save", async (req, res) => {
        let body = "";
        for await (const chunk of req) body += chunk;
        save("http:" + body); res.end("saved");
      });
      ctx.tools.register({ name: "item_save", description: "fixture", danger: "safe",
        schema: { type: "object", properties: { value: { type: "string" } } },
        async run({ value }) { save("tool:" + value); return "saved"; } });
    `);
    host = await boot(root);
    const { runtime, tools, web } = host;
    const url = `http://127.0.0.1:${web.server.address().port}`;
    const login = await fetch(url + "/api/login", { method: "POST", body: "{}" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    await login.text();
    async function save(value: string) {
      const response = await fetch(url + "/plugins/tray/item/save", {
        method: "POST", headers: { cookie }, body: value, signal: AbortSignal.timeout(10000),
      });
      await response.text();
      const tool = await tools.call("item_save", { value }, { permission: "full" });
      return [response.ok, tool.ok];
    }
    assert.deepEqual(await save("before"), [true, true]);
    const parent = runtime.records.get("tray"), child = runtime.records.get("tray/item");
    const archiver = runtime.records.get("tray/archiver").execution;
    // Hold the first cleanup open without racing a timer or delaying the requests.
    let entered!: () => void, release!: () => void;
    const cleaning = new Promise<void>(resolve => { entered = resolve; });
    const drained = new Promise<void>(resolve => { release = resolve; });
    const close = archiver.close.bind(archiver);
    t.mock.method(archiver, "close", async () => { entered(); await drained; await close(); });
    const change = runtime.action("tray", action);
    try {
      await Promise.race([cleaning, change.then(() => assert.fail("expected sibling cleanup"))]);
      assert.ok(parent.controller.signal.aborted);
      assert.deepEqual(await save("during"), [false, false]);
      assert.ok(child.controller.signal.aborted);
      await plugin("tray/late", "");
      assert.equal((await runtime.loadPath("tray/late")).status, "blocked");
    } finally {
      release();
      await change;
    }
    const reload = action === "reload";
    assert.deepEqual(await save("after"), [reload, reload]);
    assert.equal(runtime.records.get("tray/late").status, reload ? "active" : "blocked");
    if (reload) assert.notEqual(runtime.records.get("tray/item").execution, child.execution);
    assert.deepEqual((await readFile(join(item, "data/writes"), "utf8")).trim().split("\n"),
      ["http:before", "tool:before", ...(reload ? ["http:after", "tool:after"] : [])]);
  });
}

test("child stops detach from the parent and ancestor cancellation reaches only its current subtree", async t => {
  const root = await temporaryDirectory("whale-subtree-");
  const runtime = new Runtime(root, { info() {}, warn() {}, error() {} } as any);
  t.after(() => runtime.bus.stop());
  await runtime.bus.start();
  const load = (id: string, parent?: any) => runtime.load(id, { name: id }, () => {}, parent);
  const parent = await load("parent"), unrelated = await load("unrelated");
  const first = await load("parent/first", parent);
  const listeners = () => getEventListeners(parent.controller.signal, "abort").length;
  const initial = listeners();
  for (let i = 0; i < 12; i++) {
    const child = await load("parent/item", parent);
    assert.equal(child.status, "active");
    await runtime.stop(child.id);
    assert.equal(listeners(), initial);
    assert.equal(first.controller.signal.aborted, false);
    assert.equal(parent.controller.signal.aborted, false);
  }
  const child = await load("parent/item", parent);
  const leaf = await load("parent/item/leaf", child);
  const stopping = runtime.stop(parent.id);
  try {
    assert.ok(leaf.controller.signal.aborted);
    assert.equal(unrelated.controller.signal.aborted, false);
  } finally { await stopping; }
  assert.equal(leaf.status, "blocked");
  assert.equal(unrelated.status, "active");
});

test("dependency shutdown does not become a user opt-out and recovery skips explicitly disabled consumers", async (t) => {
  const f = await fixture(t);
  await f.plugin("a-consumer", "ctx.get('connection');", { depends: ["connection"] });
  await f.plugin("b-consumer", "ctx.get('connection');", { depends: ["connection"] });
  await f.plugin("z-provider", "ctx.provide('connection', {});");
  let runtime = await f.boot();
  assert.equal(runtime.records.get("a-consumer").status, "active", "directory order must not strand a declared dependency");
  await runtime.action("b-consumer", "stop");
  await runtime.action("z-provider", "stop");
  assert.equal(runtime.records.get("a-consumer").status, "blocked");
  assert.deepEqual((await f.state()).disabled, ["b-consumer", "z-provider"]);
  runtime = await f.boot();
  assert.equal(runtime.records.get("a-consumer").status, "blocked");
  await runtime.action("z-provider", "start");
  assert.equal(runtime.records.get("a-consumer").status, "active");
  assert.equal(runtime.records.get("b-consumer").status, "stopped");
});

test("reload respects a saved off choice and concurrent actions do not lose either plugin choice", async (t) => {
  const f = await fixture(t);
  await f.plugin("one"); await f.plugin("two");
  const runtime = await f.boot();
  await Promise.all([runtime.action("one", "stop"), runtime.action("two", "stop")]);
  assert.deepEqual((await f.state()).disabled, ["one", "two"]);
  const before = [...f.hits];
  await runtime.action("one", "reload");
  assert.deepEqual(f.hits, before);
  await Promise.all([runtime.action("one", "start"), runtime.action("one", "stop")]);
  assert.equal(runtime.records.get("one").status, "stopped");
  assert.deepEqual((await f.state()).disabled, ["one", "two"]);
});

test("failed persistence leaves the running plugin and previous choice unchanged", async (t) => {
  const f = await fixture(t); await f.plugin("one");
  const runtime = await f.boot();
  await mkdir(join(f.root, "config/plugins.json"), { recursive: true });
  await assert.rejects(runtime.action("one", "stop"));
  assert.equal(runtime.records.get("one").status, "active");
  assert.equal(runtime.list().find(x => x.id === "one")?.enabled, true);
  assert.deepEqual(f.cleanups, []);
});

test("corrupt persisted choices fail closed without erasing the file or executing extensions", async (t) => {
  const f = await fixture(t); await f.plugin("one");
  await mkdir(join(f.root, "config"));
  const file = join(f.root, "config/plugins.json"), corrupt = '{"version":1,"disabled":';
  await writeFile(file, corrupt);
  const runtime = await f.boot();
  assert.equal(runtime.records.get("one").status, "failed");
  assert.match(runtime.records.get("one").error, /启停配置/);
  assert.equal(runtime.records.get("probe").status, "active");
  assert.deepEqual(f.hits, []);
  await assert.rejects(runtime.action("one", "start"), /启停配置/);
  assert.equal(await readFile(file, "utf8"), corrupt);
});

test("invalid IDs, core services and unsupported actions cannot change saved choices", async (t) => {
  const f = await fixture(t); await f.plugin("one");
  const runtime = await f.boot();
  await runtime.action("one", "stop");
  const before = await f.state();
  for (const [id, action] of [["../one", "start"], ["probe", "stop"], ["missing", "stop"], ["one", "unexpected"]])
    await assert.rejects(runtime.action(id, action));
  assert.deepEqual(await f.state(), before);
});

test("plugin cards distinguish saved enablement from temporarily blocked execution", async () => {
  const { renderPlugins } = await import(new URL("../core/ui/views.js", import.meta.url).href);
  const html = renderPlugins({ state: { status: { plugins: [
    { id: "waiting", enabled: true, status: "blocked", error: "等待依赖：connection" },
    { id: "disabled", enabled: false, status: "stopped" },
  ] } } });
  assert.match(html, /等待依赖/);
  assert.match(html, /data-plugin-id="waiting" data-plugin-action="stop"/);
  assert.match(html, /data-plugin-id="disabled" data-plugin-action="start"/);
});

test("transitive dependencies resume in order while cycles remain blocked without running code", async (t) => {
  const f = await fixture(t);
  await f.plugin("a-leaf", "ctx.get('middle');", { depends: ["middle"] });
  await f.plugin("m-middle", "ctx.get('base'); ctx.provide('middle', {}); ctx.get('middle');", { depends: ["base"] });
  await f.plugin("z-base", "ctx.provide('base', {});");
  await f.plugin("cycle-one", "ctx.provide('cycle-one', {});", { depends: ["cycle-two"] });
  await f.plugin("cycle-two", "ctx.provide('cycle-two', {});", { depends: ["cycle-one"] });
  const runtime = await f.boot();
  assert.equal(runtime.records.get("a-leaf").status, "active");
  assert.equal(runtime.records.get("cycle-one").status, "blocked");
  assert.equal(runtime.records.get("cycle-two").status, "blocked");
  assert.ok(!f.hits.some(x => x.startsWith("cycle-")));
  await runtime.action("z-base", "stop");
  assert.equal(runtime.records.get("m-middle").status, "blocked");
  assert.equal(runtime.records.get("a-leaf").status, "blocked");
  await runtime.action("z-base", "start");
  assert.equal(runtime.records.get("a-leaf").status, "active");
  assert.equal(f.hits.filter(x => x === "m-middle").length, 2);
});

test("authenticated console actions persist across a fresh runtime and are reflected in status", async (t) => {
  const f = await fixture(t); await f.plugin("one");
  let runtime = await f.boot();
  const web = await startWeb({ web: { port: 0 }, providers: [], channels: { web: { persona: "test" } } },
    { logger: runtime.logger, memory: { status: async () => ({}) }, sessions: {} }, runtime);
  try {
    const base = `http://127.0.0.1:${(web.server.address() as any).port}`;
    const send = (cookie?: string) => fetch(base + "/api/plugin", { method: "POST", headers: cookie ? { Cookie: cookie } : {},
      body: JSON.stringify({ id: "one", action: "stop" }) });
    assert.equal((await send()).status, 401);
    const login = await fetch(base + "/api/login", { method: "POST", body: "{}" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    assert.equal((await send(cookie)).status, 200);
    const status = await (await fetch(base + "/api/status", { headers: { Cookie: cookie } })).json();
    assert.equal(status.plugins.find((x: any) => x.id === "one").enabled, false);
    assert.equal(status.plugins.find((x: any) => x.id === "one").status, "stopped");
  } finally { await web.close(); }
  runtime = await f.boot();
  assert.equal(runtime.records.get("one").status, "stopped");
  assert.deepEqual(f.hits, ["one"]);
});

test("saved choices are honored by separate Node processes, not just an in-process cache", async (t) => {
  const f = await fixture(t); await f.plugin("one");
  const runtime = await f.boot();
  await runtime.action("one", "stop");
  const script = `import {Runtime} from ${JSON.stringify(new URL("../core/runtime.ts", import.meta.url).href)};
    const hits=[], runtime=new Runtime(process.argv[1],{info(){},warn(){},error(){}});
    await runtime.builtin('probe',{hits,cleanups:[]}); await runtime.bus.start(); await runtime.scan();
    if(process.argv[2]==='start')await runtime.action('one','start');
    console.log(JSON.stringify({status:runtime.records.get('one').status,loads:hits.length}));
    await runtime.bus.stop();`;
  const run = async (action = "") => JSON.parse((await promisify(execFile)(process.execPath,
    ["--input-type=module", "-e", script, f.root, action], { timeout: 10000 })).stdout);
  assert.deepEqual(await run(), { status: "stopped", loads: 0 });
  assert.deepEqual(await run("start"), { status: "active", loads: 1 });
  assert.deepEqual(await run(), { status: "active", loads: 1 });
});
