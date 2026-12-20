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
  const blank = await f.personaFiles.get("a");
  await assert.rejects(() => f.manager.savePersona({
    id: "a", name: "A", model: null, prompt: "  ", revision: blank.revision,
    configRevision: f.manager.snapshot().revision, activate: false,
  }), /人格内容不能为空/);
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
