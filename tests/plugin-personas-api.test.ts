/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ModelConfig } from "../core/model-config.ts";
import { PersonaFiles } from "../core/persona-config.ts";
import { pluginServices } from "../core/plugin-services.ts";
import { Runtime } from "../core/runtime.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function fixture(options: { withPersonaFiles?: boolean; root?: string } = {}) {
  const root = options.root ?? await temporaryDirectory("whale-personas-api-");
  await mkdir(join(root, "config"), { recursive: true });
  await mkdir(join(root, "memory", "personas"), { recursive: true });
  await writeFile(join(root, "memory", "personas", "a.md"), "你是 A。");
  const config: any = {
    providers: [], models: [], model_bindings: { chat: null },
    personas: { a: { name: "A", model: null, file: "memory/personas/a.md", permission: "ask" } },
    channels: { web: { persona: "a" } }, memory: { root: "memory" },
  };
  await writeFile(join(root, "config", "config.json"), JSON.stringify(config, null, 2));
  const logger: any = { secrets: [], info() {}, warn() {}, error() {} };
  const manager = new ModelConfig(root, config, logger);
  const personaFiles = new PersonaFiles(root, config, logger);
  const sessions: any = { memoryMaintenance: false };
  const memory: any = { serial: <T>(fn: () => Promise<T>) => fn() };
  const services: any = pluginServices(config, manager, sessions, memory, options.withPersonaFiles === false ? undefined : personaFiles);
  return { root, config, manager, personaFiles, services, personas: services.personas };
}

async function defaultAvatarBase64() {
  return (await readFile(new URL("../core/ui/default-avatar.png", import.meta.url))).toString("base64");
}

test("personas.get 只返回最小字段：id/name/prompt/avatarPngBase64（无自定义头像时返回默认头像）；不存在时报错", async () => {
  const f = await fixture();
  const def = await defaultAvatarBase64();
  assert.deepEqual(f.personas.list(), [{ id: "a", name: "A", model: null }]);
  const detail = await f.personas.get("a");
  assert.deepEqual(detail, { id: "a", name: "A", prompt: "你是 A。", avatarPngBase64: def });
  assert.deepEqual(Object.keys(detail).sort(), ["avatarPngBase64", "id", "name", "prompt"]);
  await assert.rejects(() => f.personas.get("nope"), /人格不存在/);
  await assert.rejects(() => f.personas.get(""), /人格 ID 无效/);
});

test("personas.create 创建人格（含头像 PNG），返回最小结构且不切换当前人格", async () => {
  const f = await fixture();
  const created = await f.personas.create({ name: "小助手", prompt: "你是一位严谨的助手。", avatarPngBase64: PNG_1X1 });
  assert.match(created.id, /^persona_[a-f0-9]{32}$/);
  assert.equal(created.name, "小助手");
  assert.equal(created.prompt, "你是一位严谨的助手。");
  assert.equal(created.avatarPngBase64, PNG_1X1);
  assert.deepEqual(Object.keys(created).sort(), ["avatarPngBase64", "id", "name", "prompt"]);
  assert.equal(await readFile(join(f.root, "memory", "personas", created.id + ".md"), "utf8"), "你是一位严谨的助手。");

  const listed = f.personas.list();
  assert.ok(listed.some((p: any) => p.id === created.id && p.name === "小助手"));
  assert.ok(!listed.some((p: any) => Object.hasOwn(p, "prompt")), "list 不返回提示词");
  assert.equal(f.manager.snapshot().activePersona, "a", "新建人设不切换当前人格");
  const snap: any = f.manager.snapshot().personas.find((p: any) => p.id === created.id);
  assert.ok(snap);
  assert.match(String(snap.avatar), new RegExp("^/api/persona/avatar\\?id=" + created.id + "&v=[a-f0-9]{64}$"));
  const avatar = await f.personaFiles.avatar(created.id);
  assert.equal(avatar?.bytes.toString("base64"), PNG_1X1);
  // 再次 get 能读回提示词与头像
  assert.deepEqual(await f.personas.get(created.id), created);
});

test("没有自定义头像的人格不落头像文件，但 get 返回默认头像；快照不带头像地址", async () => {
  const f = await fixture();
  const def = await defaultAvatarBase64();
  const created = await f.personas.create({ name: "无头像", prompt: "随便说点什么" });
  assert.equal(created.avatarPngBase64, def);
  assert.equal((f.manager.snapshot().personas.find((p: any) => p.id === created.id) as any)?.avatar, undefined);
  assert.equal(await f.personaFiles.avatar(created.id), null);
});

test("头像写入托管目录：未绑定头像时移除/替换不碰同名文件，只清理托管目录里的旧头像", async () => {
  const f = await fixture();
  const adjacent = join(f.root, "memory", "personas", "a.png");
  await writeFile(adjacent, "user-file");
  const detail = await f.personaFiles.get("a");

  // 未绑定头像时提交移除：无操作，不能删掉旁边无关的同名 a.png
  const removedNoop = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: f.manager.snapshot().revision, activate: false, avatarPngBase64: null,
  });
  assert.equal(await readFile(adjacent, "utf8"), "user-file");
  assert.equal(removedNoop.config.personas.find((p: any) => p.id === "a")?.avatar, undefined);

  // 首次保存头像：写入专用托管目录，不覆盖旁边无关的 a.png
  const saved = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: removedNoop.config.revision, activate: false, avatarPngBase64: PNG_1X1,
  });
  assert.equal(await readFile(adjacent, "utf8"), "user-file");
  assert.equal((await f.personaFiles.avatar("a"))?.bytes.toString("base64"), PNG_1X1);
  const disk1 = JSON.parse(await readFile(join(f.root, "config", "config.json"), "utf8"));
  const firstAvatar = disk1.personas.a.avatar;
  assert.match(firstAvatar, /^memory\/personas\/avatars\/a\.[a-f0-9]{64}\.png$/);
  await access(join(f.root, firstAvatar));

  // 替换头像：旧托管文件被清理，新托管文件生效，旁边 a.png 仍不动
  const altBase64 = Buffer.concat([Buffer.from(PNG_1X1, "base64"), Buffer.from("alt")]).toString("base64");
  const replaced = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: saved.persona.revision,
    configRevision: saved.config.revision, activate: false, avatarPngBase64: altBase64,
  });
  const disk2 = JSON.parse(await readFile(join(f.root, "config", "config.json"), "utf8"));
  assert.notEqual(disk2.personas.a.avatar, firstAvatar);
  await assert.rejects(access(join(f.root, firstAvatar)));
  assert.equal((await f.personaFiles.avatar("a"))?.bytes.toString("base64"), altBase64);
  assert.equal(await readFile(adjacent, "utf8"), "user-file");

  // 移除头像：只删托管文件，旁边 a.png 仍保留
  const removed = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: replaced.persona.revision,
    configRevision: replaced.config.revision, activate: false, avatarPngBase64: null,
  });
  assert.equal(removed.config.personas.find((p: any) => p.id === "a")?.avatar, undefined);
  await assert.rejects(access(join(f.root, disk2.personas.a.avatar)));
  assert.equal(await readFile(adjacent, "utf8"), "user-file");
  assert.equal(await f.personaFiles.avatar("a"), null);
});

test("旧配置绑定的非托管头像文件：替换和移除都不覆盖也不删除它", async () => {
  const f = await fixture();
  const adjacent = join(f.root, "memory", "personas", "a.png");
  await writeFile(adjacent, "legacy-user-avatar");
  const configFile = join(f.root, "config", "config.json");
  const disk: any = JSON.parse(await readFile(configFile, "utf8"));
  disk.personas.a.avatar = "memory/personas/a.png";
  disk.personas.a.avatarRevision = "legacy";
  await writeFile(configFile, JSON.stringify(disk, null, 2) + "\n");
  f.manager.snapshot();
  const detail = await f.personaFiles.get("a");

  const saved = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: f.manager.snapshot().revision, activate: false, avatarPngBase64: PNG_1X1,
  });
  assert.equal(saved.persona.id, "a");
  assert.equal(await readFile(adjacent, "utf8"), "legacy-user-avatar", "不能覆盖旧的非托管头像文件");
  assert.equal((await f.personaFiles.avatar("a"))?.bytes.toString("base64"), PNG_1X1);

  const removed = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: saved.persona.revision,
    configRevision: saved.config.revision, activate: false, avatarPngBase64: null,
  });
  assert.equal(removed.config.personas.find((p: any) => p.id === "a")?.avatar, undefined);
  assert.equal(await readFile(adjacent, "utf8"), "legacy-user-avatar", "移除只清配置，不能删除非托管文件");
});

test("已绑定头像但图片文件缺失时（如恢复旧备份后）回退默认头像", async () => {
  const f = await fixture();
  const created = await f.personas.create({ name: "会缺图", prompt: "内容", avatarPngBase64: PNG_1X1 });
  const disk = JSON.parse(await readFile(join(f.root, "config", "config.json"), "utf8"));
  await unlink(join(f.root, disk.personas[created.id].avatar));
  const fallback = await f.personaFiles.avatar(created.id);
  const def = await defaultAvatarBase64();
  assert.equal(fallback?.bytes.toString("base64"), def);
  assert.deepEqual(await f.personas.get(created.id), {
    id: created.id, name: "会缺图", prompt: "内容", avatarPngBase64: def,
  });
});

test("头像必须是 PNG 且不超过 2 MiB；提示词不能为空；不接受调用方指定模型或权限", async () => {
  const f = await fixture();
  await assert.rejects(() => f.personas.create({ name: "坏", prompt: "内容", avatarPngBase64: Buffer.from("not a png").toString("base64") }), /头像必须是 PNG/);
  const big = Buffer.alloc(2 * 1024 * 1024 + 1);
  Buffer.from(PNG_1X1, "base64").copy(big, 0);
  await assert.rejects(() => f.personas.create({ name: "大", prompt: "内容", avatarPngBase64: big.toString("base64") }), /不超过 2 MiB/);
  await assert.rejects(() => f.personas.create({ name: "空", prompt: "  " }), /人格内容不能为空/);

  const sneaky: any = await f.personas.create({ name: "正常", prompt: "内容", model: "some-model", permission: "full" });
  assert.deepEqual(Object.keys(sneaky).sort(), ["avatarPngBase64", "id", "name", "prompt"]);
  const disk = JSON.parse(await readFile(join(f.root, "config", "config.json"), "utf8"));
  assert.equal(disk.personas[sneaky.id].model, null, "插件新建人格不能指定模型");
  assert.equal(disk.personas[sneaky.id].permission, "ask", "插件新建人格不能提权");
});

test("没有 PersonaFiles 时只暴露旧的 list()（向后兼容）", async () => {
  const f = await fixture({ withPersonaFiles: false });
  assert.deepEqual(Object.keys(f.personas), ["list"]);
  assert.equal(f.personas.get, undefined);
  assert.equal(f.personas.create, undefined);
});

test("普通插件（独立进程）的 ctx.personas 通过运行时门面拿到 list/get/create 并真实读写人格", async (t: TestContext) => {
  const root = await temporaryDirectory("whale-personas-runtime-");
  await mkdir(join(root, "config"), { recursive: true });
  await mkdir(join(root, "memory", "personas"), { recursive: true });
  await writeFile(join(root, "memory", "personas", "a.md"), "你是 A。");
  const config: any = {
    providers: [], models: [], model_bindings: { chat: null },
    personas: { a: { name: "A", model: null, file: "memory/personas/a.md", permission: "ask" } },
    channels: { web: { persona: "a" } }, memory: { root: "memory" },
  };
  await writeFile(join(root, "config", "config.json"), JSON.stringify(config, null, 2));
  const errors: any[] = [];
  const logger: any = { secrets: [], info() {}, debug() {}, log() {}, warn() {}, error: (...args: any[]) => errors.push(args) };
  const manager = new ModelConfig(root, config, logger);
  const personaFiles = new PersonaFiles(root, config, logger);
  const sessions: any = { memoryMaintenance: false };
  const memory: any = { serial: <T>(fn: () => Promise<T>) => fn() };
  const personas = pluginServices(config, manager, sessions, memory, personaFiles).personas;

  const runtime = new Runtime(root, logger, { startupTimeoutMs: 8000, callTimeoutMs: 6000, heartbeatTimeoutMs: 1500, stopTimeoutMs: 500 });
  t.after(async () => { await runtime.bus.stop(); });
  await runtime.builtin("personas", personas);
  await runtime.bus.start();

  const dir = join(root, "plugins", "persona-probe");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "plugin.yaml"), JSON.stringify({
    id: "persona-probe", name: "persona probe", description: "personas runtime facade fixture", version: "1.0.0", apiVersion: "1.0.0", depends: ["personas"],
  }));
  await writeFile(join(dir, "index.ts"), `export function apply(ctx) {
    ctx.provide("personaProbe", {
      features() { return { list: typeof ctx.personas.list === "function", get: typeof ctx.personas.get === "function", create: typeof ctx.personas.create === "function" }; },
      read(id) { return ctx.personas.get(id); },
      make(input) { return ctx.personas.create(input); },
      list() { return ctx.personas.list(); },
      pid() { return process.pid; },
    });
  }`);
  const record = await runtime.loadPath("persona-probe");
  assert.equal(record.status, "active", String(record.error ?? "") + JSON.stringify(errors));
  const probe: any = runtime.services.get("personaProbe")?.value;
  assert.ok(probe, "插件应提供 personaProbe 服务");
  assert.notEqual(await probe.pid(), process.pid, "普通插件运行在独立进程");
  assert.deepEqual(await probe.features(), { list: true, get: true, create: true });
  assert.deepEqual(await probe.read("a"), { id: "a", name: "A", prompt: "你是 A。", avatarPngBase64: await defaultAvatarBase64() });

  const created = await probe.make({ name: "插件新建", prompt: "来自插件的提示词。", avatarPngBase64: PNG_1X1 });
  assert.match(created.id, /^persona_[a-f0-9]{32}$/);
  assert.deepEqual(created, { id: created.id, name: "插件新建", prompt: "来自插件的提示词。", avatarPngBase64: PNG_1X1 });
  assert.deepEqual(await probe.read(created.id), created);
  const listed = await probe.list();
  assert.ok(listed.some((p: any) => p.id === created.id && p.name === "插件新建"));
  assert.equal(await readFile(join(root, "memory", "personas", created.id + ".md"), "utf8"), "来自插件的提示词。");
  const avatar = await personaFiles.avatar(created.id);
  assert.equal(avatar?.bytes.toString("base64"), PNG_1X1);
});
