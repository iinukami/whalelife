/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { EventEmitter } from "node:events";
import { writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PluginProcess, type PluginRuntimeOptions } from "../core/plugin-process.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const context = () => ({ signal: new AbortController().signal, logger: { info() {}, warn() {} } });

// Drive the actual monitor without depending on scheduler delays or process startup speed.
function monitor(t: TestContext, options: PluginRuntimeOptions) {
  const errors: Error[] = [];
  const relay = Object.assign(new EventEmitter(), {
    connected: true,
    send(packet: { type: string; key?: string; id: string }) {
      if (packet.type === "request" && packet.key === "start") {
        relay.emit("message", { type: "reply", id: packet.id, ok: true,
          value: { kind: "promise", side: "worker", id: "startup" } });
      }
    },
    kill() { queueMicrotask(() => relay.emit("exit", null, "SIGKILL")); },
  });
  let interval = 0;
  t.mock.timers.enable({ apis: ["Date", "setInterval", "setTimeout"] });
  t.mock.method(performance, "now", () => Date.now());
  t.after(() => { t.mock.timers.reset(); t.mock.restoreAll(); syncBuiltinESMExports(); });
  t.mock.method(childProcess, "fork", (_entry: string, _args: string[], options: childProcess.ForkOptions) => {
    interval = Number(options.env?.WHALE_PLUGIN_HEARTBEAT_MS);
    return relay;
  });
  syncBuiltinESMExports();
  const worker = new PluginProcess("monitor", context(), options, error => errors.push(error));
  t.after(() => worker.close(true));
  return { worker, errors, interval,
    tick: (ms: number) => t.mock.timers.tick(ms),
    send: (type: string) => relay.emit("message", { type }),
    initialized: () => relay.emit("message", { type: "settled", id: "startup", ok: true,
      value: { kind: "data", entries: [["hasEffects", { kind: "scalar", value: true }]] } }),
  };
}

test("a slow cold start gets a fresh five-second heartbeat window only after initialization", async t => {
  const { worker, errors, interval, tick, send, initialized } = monitor(t, {});
  assert.equal(interval, 500);
  const result = worker.start("fixture");
  tick(5500);
  assert.equal(errors.length, 0);
  send("ready");
  await Promise.resolve();
  tick(2000);
  send("pulse");
  tick(7300);
  initialized();
  assert.deepEqual(await result, { hasEffects: true });
  tick(4999);
  assert.equal(errors.length, 0);
  tick(1);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /执行无响应/);
});

test("a running plugin pulse advances the five-second deadline", async t => {
  const { worker, errors, tick, send, initialized } = monitor(t, {});
  const result = worker.start("fixture");
  send("ready");
  await Promise.resolve();
  initialized();
  await result;
  tick(4000);
  send("pulse");
  tick(1000);
  tick(3999);
  assert.equal(errors.length, 0);
  tick(1);
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /执行无响应/);
});

for (const pulsing of [false, true]) {
  test("ready cannot extend the startup deadline " + (pulsing ? "with pulses" : "without pulses"), async t => {
    const { worker, errors, tick, send, initialized } = monitor(t, {});
    const result = assert.rejects(worker.start("fixture"), /初始化超时/);
    tick(2000);
    send("ready");
    await Promise.resolve();
    for (let i = 0; i < 3; i++) {
      tick(4000);
      if (pulsing) send("pulse");
    }
    tick(999);
    const beforeDeadline = errors.length;
    tick(1);
    await result;
    assert.equal(beforeDeadline, 0);
    initialized();
    tick(5000);
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /初始化超时/);
  });
}

test("a process that never becomes ready still has a bounded startup deadline", async t => {
  const { worker, errors, interval, tick } = monitor(t, { startupTimeoutMs: 1500, heartbeatTimeoutMs: 50 });
  assert.equal(interval, 10);
  const result = assert.rejects(worker.start("fixture"), /初始化超时/);
  tick(1499);
  assert.equal(errors.length, 0);
  tick(1);
  await result;
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /初始化超时/);
});

test("closing before worker readiness cannot arm a late monitor", async t => {
  const { worker, errors, tick, send } = monitor(t, {});
  const closed = worker.close(true);
  send("ready");
  await closed;
  tick(15_000);
  assert.deepEqual(errors, []);
});

test("isolated synchronous import and apply may each exceed a heartbeat window", { timeout: 12000 }, async t => {
  const dir = await temporaryDirectory("whale-plugin-cold-start-");
  await writeFile(join(dir, "index.ts"), `
    function block() { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 750); }
    block();
    export function apply() { block(); }
  `);
  const errors: Error[] = [];
  const worker = new PluginProcess("cold", context(), { startupTimeoutMs: 8000, heartbeatTimeoutMs: 400 }, error => errors.push(error));
  t.after(() => worker.close(true));
  assert.deepEqual(await worker.start(dir), { hasEffects: false });
  assert.equal(await worker.idleCheck(), "ready");
  assert.deepEqual(errors, []);
});

test("an isolated plugin stays healthy across short heartbeat deadlines even during async initialization", { timeout: 12000 }, async t => {
  const dir = await temporaryDirectory("whale-plugin-heartbeat-");
  await writeFile(join(dir, "index.ts"), "export async function apply() { await new Promise(r => setTimeout(r, 900)); }");
  const errors: Error[] = [];
  const worker = new PluginProcess("healthy", context(), { heartbeatTimeoutMs: 400 }, error => errors.push(error));
  t.after(() => worker.close());
  await worker.start(dir);
  await delay(600);
  await worker.close();
  assert.deepEqual(errors, []);
});
