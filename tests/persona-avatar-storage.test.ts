/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ModelConfig } from "../core/model-config.ts";
import { PersonaFiles } from "../core/persona-config.ts";
import { pluginServices } from "../core/plugin-services.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function fixture() {
  const root = await temporaryDirectory("whale-persona-avatar-");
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
  return { root, config, manager, personaFiles, sessions, memory };
}

async function defaultAvatar() {
  return await readFile(new URL("../core/ui/default-avatar.png", import.meta.url));
}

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
  assert.match(String((f.manager.snapshot().personas.find((p: any) => p.id === "a") as any)?.avatar),
    /^\/api\/persona\/avatar\?id=a&v=[a-f0-9]{64}$/);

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
  const detail = await f.personaFiles.get("a");
  const saved = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: f.manager.snapshot().revision, activate: false, avatarPngBase64: PNG_1X1,
  });
  const disk = JSON.parse(await readFile(join(f.root, "config", "config.json"), "utf8"));
  await unlink(join(f.root, disk.personas.a.avatar));
  const fallback = await f.personaFiles.avatar("a");
  assert.deepEqual(fallback?.bytes, await defaultAvatar());
  assert.equal(saved.persona.id, "a");
  assert.match(String((f.manager.snapshot().personas.find((p: any) => p.id === "a") as any)?.avatar),
    /^\/api\/persona\/avatar\?id=a&v=[a-f0-9]{64}$/);
});

test("头像必须是 PNG 且不超过 2 MiB；提示词不能为空", async () => {
  const f = await fixture();
  const detail = await f.personaFiles.get("a");
  const base = {
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: f.manager.snapshot().revision, activate: false,
  };
  await assert.rejects(() => f.manager.savePersona({ ...base, avatarPngBase64: Buffer.from("not a png").toString("base64") }), /头像必须是 PNG/);
  const big = Buffer.alloc(2 * 1024 * 1024 + 1);
  Buffer.from(PNG_1X1, "base64").copy(big, 0);
  await assert.rejects(() => f.manager.savePersona({ ...base, avatarPngBase64: big.toString("base64") }), /不超过 2 MiB/);
  await assert.rejects(() => f.manager.savePersona({ ...base, avatarPngBase64: "!!!!" }), /base64/);
  await assert.rejects(() => f.manager.savePersona({ ...base, avatarPngBase64: PNG_1X1 + "!!!!" }), /base64/);
  const blank = await f.personaFiles.get("a");
  await assert.rejects(() => f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "  ", revision: blank.revision,
    configRevision: f.manager.snapshot().revision, activate: false,
  }), /人格内容不能为空/);
});

test("大小写不同或共用路径的其他人格仍引用旧头像时，换图/移除不删除旧文件", async () => {
  for (const mode of ["same", "case"]) {
    const root = await temporaryDirectory("whale-persona-avatar-shared-");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(join(root, "memory", "personas"), { recursive: true });
    await writeFile(join(root, "memory", "personas", "one.md"), "one");
    await writeFile(join(root, "memory", "personas", "two.md"), "two");
    const config: any = {
      providers: [], models: [], model_bindings: { chat: null },
      personas: {
        one: { name: "one", model: null, file: "memory/personas/one.md", permission: "ask" },
        One: { name: "One", model: null, file: "memory/personas/two.md", permission: "ask" },
      },
      channels: { web: { persona: "one" } }, memory: { root: "memory" },
    };
    const configFile = join(root, "config", "config.json");
    await writeFile(configFile, JSON.stringify(config, null, 2));
    const logger: any = { secrets: [], info() {}, warn() {}, error() {} };
    const manager = new ModelConfig(root, config, logger);
    const pf = new PersonaFiles(root, config, logger);
    const detail = await pf.get("one");
    const first = await manager.savePersona({
      id: "one", name: "one", model: null, prompt: "one", revision: detail.revision,
      configRevision: manager.snapshot().revision, activate: false, avatarPngBase64: PNG_1X1,
    });
    const disk1 = JSON.parse(await readFile(configFile, "utf8"));
    const oldPath = disk1.personas.one.avatar as string;
    const oldRevision = disk1.personas.one.avatarRevision as string;
    await access(join(root, oldPath));
    // 另一个人格引用同一文件（相同路径或 Windows 下仅大小写不同的路径）
    disk1.personas.One.avatar = mode === "same" ? oldPath : oldPath.replace("one.", "One.");
    disk1.personas.One.avatarRevision = oldRevision;
    await writeFile(configFile, JSON.stringify(disk1, null, 2) + "\n");
    const manager2 = new ModelConfig(root, disk1, logger);
    const pf2 = new PersonaFiles(root, disk1, logger);
    const detail2 = await pf2.get("one");
    const altBase64 = Buffer.concat([Buffer.from(PNG_1X1, "base64"), Buffer.from("alt")]).toString("base64");
    const replaced = await manager2.savePersona({
      id: "one", name: "one", model: null, prompt: "one", revision: detail2.revision,
      configRevision: manager2.snapshot().revision, activate: false, avatarPngBase64: altBase64,
    });
    assert.equal((await readFile(join(root, oldPath))).toString("base64"), PNG_1X1, `旧头像仍被 One 使用（${mode}）`);
    await manager2.savePersona({
      id: "one", name: "one", model: null, prompt: "one", revision: replaced.persona.revision,
      configRevision: replaced.config.revision, activate: false, avatarPngBase64: null,
    });
    assert.equal((await readFile(join(root, oldPath))).toString("base64"), PNG_1X1, `移除后仍保留共享头像（${mode}）`);
  }
});

test("头像目录内没有 avatarRevision 的旧用户图片，换图或移除都不删除", async () => {
  const f = await fixture();
  const avatarDir = join(f.root, "memory", "personas", "avatars");
  await mkdir(avatarDir, { recursive: true });
  const own = join(avatarDir, "user-own.png");
  await writeFile(own, "user-own");
  const configFile = join(f.root, "config", "config.json");
  const disk: any = JSON.parse(await readFile(configFile, "utf8"));
  disk.personas.a.avatar = "memory/personas/avatars/user-own.png";
  delete disk.personas.a.avatarRevision;
  await writeFile(configFile, JSON.stringify(disk, null, 2) + "\n");
  const logger: any = { secrets: [], info() {}, warn() {}, error() {} };
  const manager = new ModelConfig(f.root, disk, logger);
  assert.match(String((manager.snapshot().personas.find((p: any) => p.id === "a") as any)?.avatar), /^\/api\/persona\/avatar\?id=a&v=legacy$/);
  const detail = await new PersonaFiles(f.root, disk).get("a");
  const saved = await manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: manager.snapshot().revision, activate: false, avatarPngBase64: PNG_1X1,
  });
  assert.equal(await readFile(own, "utf8"), "user-own");
  await manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: saved.persona.revision,
    configRevision: saved.config.revision, activate: false, avatarPngBase64: null,
  });
  assert.equal(await readFile(own, "utf8"), "user-own");
});

test("内容寻址头像文件被清空或损坏后，重传同一原图会写回正确字节", async () => {
  const f = await fixture();
  const detail = await f.personaFiles.get("a");
  const saved = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: f.manager.snapshot().revision, activate: false, avatarPngBase64: PNG_1X1,
  });
  const disk = JSON.parse(await readFile(join(f.root, "config", "config.json"), "utf8"));
  const avatarPath = join(f.root, disk.personas.a.avatar);
  await writeFile(avatarPath, ""); // 模拟空文件残留
  const again = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: saved.persona.revision,
    configRevision: saved.config.revision, activate: false, avatarPngBase64: PNG_1X1,
  });
  assert.equal(again.persona.id, "a");
  assert.equal((await readFile(avatarPath)).toString("base64"), PNG_1X1);
  assert.equal((await f.personaFiles.avatar("a"))?.bytes.toString("base64"), PNG_1X1);
});

test("普通插件拿到的 personas.list 只包含 id/name/model，不暴露头像地址", async () => {
  const f = await fixture();
  const detail = await f.personaFiles.get("a");
  const saved = await f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
    configRevision: f.manager.snapshot().revision, activate: false, avatarPngBase64: PNG_1X1,
  });
  assert.ok(saved.persona.id === "a");
  const services: any = pluginServices(f.config, f.manager, f.sessions, f.memory);
  assert.deepEqual(Object.keys(services.personas), ["list"]);
  const listed = services.personas.list();
  assert.deepEqual(listed, [{ id: "a", name: "A", model: null }]);
  assert.deepEqual(Object.keys(listed[0]).sort(), ["id", "model", "name"]);
});

test("删除人格时清理托管头像文件；仍被其他人格引用的共享头像保留", async () => {
  for (const shared of [false, true]) {
    const root = await temporaryDirectory("whale-persona-avatar-delete-");
    await mkdir(join(root, "config"), { recursive: true });
    await mkdir(join(root, "memory", "personas"), { recursive: true });
    await writeFile(join(root, "memory", "personas", "a.md"), "你是 A。");
    await writeFile(join(root, "memory", "personas", "b.md"), "你是 B。");
    const config: any = {
      providers: [], models: [], model_bindings: { chat: null },
      personas: {
        a: { name: "A", model: null, file: "memory/personas/a.md", permission: "ask" },
        b: { name: "B", model: null, file: "memory/personas/b.md", permission: "ask" },
      },
      channels: { web: { persona: "b" } }, memory: { root: "memory" },
    };
    const configFile = join(root, "config", "config.json");
    await writeFile(configFile, JSON.stringify(config, null, 2));
    const logger: any = { secrets: [], info() {}, warn() {}, error() {} };
    const manager = new ModelConfig(root, config, logger);
    const pf = new PersonaFiles(root, config, logger);
    const detail = await pf.get("a");
    const saved = await manager.savePersona({
      id: "a", name: "A", model: null, prompt: "你是 A。", revision: detail.revision,
      configRevision: manager.snapshot().revision, activate: false, avatarPngBase64: PNG_1X1,
    });
    const disk = JSON.parse(await readFile(configFile, "utf8"));
    const avatarPath = join(root, disk.personas.a.avatar);
    await access(avatarPath);
    if (shared) {
      disk.personas.b.avatar = disk.personas.a.avatar;
      disk.personas.b.avatarRevision = disk.personas.a.avatarRevision;
      await writeFile(configFile, JSON.stringify(disk, null, 2) + "\n");
      manager.snapshot();
    }
    const current = await pf.get("a");
    const deleted = await manager.deletePersona({
      id: "a", revision: current.revision, configRevision: manager.snapshot().revision, confirmed: true,
    }, () => {});
    assert.equal(deleted.personas.some((p: any) => p.id === "a"), false);
    if (shared) await access(avatarPath);
    else await assert.rejects(access(avatarPath));
    assert.equal(saved.persona.id, "a");
  }
});
