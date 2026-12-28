/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { link, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { prepareHostBackup, restoreHostBackup } from "../core/host-update-backup.ts";
import { boot, prepareHostTrial } from "../core/index.ts";
import { personaIdentity } from "../core/persona.ts";
import { relocatedPersonaFile } from "../core/persona-config.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const id = "persona_123456789abc4def8123456789abcdef";
const other = "persona_0123456789ab4cdea123456789abcdef";
const memory = "data/history";
const file = `${memory}/personas/${id}.md`;
const configFile = (root: string) => join(root, "config/config.json");
const readConfig = async (root: string) => JSON.parse(await readFile(configFile(root), "utf8"));
const write = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};
async function fixture() {
  const base = await temporaryDirectory("whale-persona-move-");
  const root = join(base, "副本"), old = join(base, "原实例");
  const config = {
    web: { host: "127.0.0.1", port: 0, open_browser_on_start: false },
    log: { level: "error" }, memory: { root: memory }, providers: [], models: [],
    channels: { web: { persona: "stock" } },
    personas: {
      stock: { file: "data/history/personas/stock.md", name: "默认" },
      [id]: { file: join(old, file), name: "原名", permission: "off", model: null },
    },
    extra: { keep: true },
  };
  await write(configFile(root), JSON.stringify(config));
  return { root, old, config };
}

test("moving a persona does not require opening the model editor for unrelated disabled connections", async () => {
  const { root, config } = await fixture();
  const models = [{ id: "unused", model: "unused", type: "chat", provider: "old", enabled: false, parameters: null }];
  await write(configFile(root), JSON.stringify({ ...config, models }));
  await write(join(root, file), "本实例正文");
  const app = await boot(root);
  try {
    const disk = await readConfig(root);
    assert.equal(disk.personas[id].file, file);
    assert.deepEqual(disk.models, models);
    assert.equal((await app.personaFiles.get(id)).prompt, "本实例正文");
  } finally { await app.close(); }
});

test("a moved legacy persona stays local for editing, host rollback, restart and deletion", async () => {
  const { root, old, config } = await fixture();
  await write(join(root, file), "本实例正文");
  await write(join(old, file), "原实例已改过");
  let app = await boot(root);
  try {
    assert.deepEqual(await readConfig(root), {
      ...config, personas: { ...config.personas, [id]: { ...config.personas[id], file } },
    });
    const saved = await app.personaFiles.get(id);
    assert.equal(saved.prompt, "本实例正文");
    const before = await personaIdentity(root, app.config, id);
    await prepareHostBackup(root);
    await app.modelConfig.savePersona({ ...saved, name: "改名", prompt: "本实例更新", configRevision: app.modelConfig.revision });
    assert.notEqual((await personaIdentity(root, app.config, id)).persona_revision, before.persona_revision);
    assert.equal(await readFile(join(root, file), "utf8"), "本实例更新");
    assert.equal(await readFile(join(old, file), "utf8"), "原实例已改过");
  } finally { await app.close(); }
  await restoreHostBackup(root);
  app = await boot(root);
  try {
    const restored = await app.personaFiles.get(id);
    assert.equal(restored.prompt, "本实例正文");
    // Restoring a pre-upgrade config while the host is running must not revive the old path.
    await write(configFile(root), JSON.stringify(config));
    const { revision } = app.modelConfig.snapshot();
    assert.deepEqual(await app.personaFiles.get(id), restored);
    await app.modelConfig.deletePersona({ ...restored, configRevision: revision, confirmed: true }, () => {});
    assert.equal((await readConfig(root)).personas[id], undefined);
    assert.equal(await readFile(join(root, file), "utf8"), "本实例正文");
    assert.equal(await readFile(join(old, file), "utf8"), "原实例已改过");
  } finally { await app.close(); }
});

test("creation and legacy paths with either separator work when the old location is blocked", async () => {
  const { root, old, config } = await fixture();
  const relative = `${memory}/personas/${other}.md`;
  config.personas[id].file = join(old, file).replaceAll("\\", "/");
  const second = { file: join(old, relative).replaceAll("/", "\\"), name: "乙" };
  await write(configFile(root), JSON.stringify({ ...config, personas: { ...config.personas, [other]: second } }));
  await write(join(root, file), "甲的正文");
  await write(join(root, relative), "乙的正文");
  await write(old, "旧盘已不可用");
  const app = await boot(root);
  try {
    assert.equal((await app.personaFiles.get(id)).prompt, "甲的正文");
    assert.equal((await app.personaFiles.get(other)).prompt, "乙的正文");
    const { persona } = await app.modelConfig.savePersona({ name: "丙", prompt: "丙的正文", configRevision: app.modelConfig.revision });
    const { personas } = await readConfig(root);
    assert.equal(personas[id].file, file);
    assert.equal(personas[other].file, relative);
    assert.equal(personas[persona.id].file, `${memory}/personas/${persona.id}.md`);
    assert.equal(await readFile(join(root, personas[persona.id].file), "utf8"), "丙的正文");
    assert.equal(await readFile(old, "utf8"), "旧盘已不可用");
  } finally { await app.close(); }
});

test("missing managed prompts do not create a default, write to the former instance or prevent recovery", async () => {
  const { root, old } = await fixture();
  await write(join(old, file), "原实例正文");
  const app = await boot(root);
  try {
    await assert.rejects(app.personaFiles.get(id), /缺少.*人格|人格.*缺失/);
    await assert.rejects(readFile(join(root, file)), { code: "ENOENT" });
    assert.equal(await readFile(join(old, file), "utf8"), "原实例正文");
    assert.match((await app.personaFiles.get("stock")).prompt, /鲸鲸/);
    await app.modelConfig.savePersona({ name: "其他人格", prompt: "其他正文", configRevision: app.modelConfig.revision });
    assert.equal((await readConfig(root)).personas[id].file, join(old, file));
    await write(join(root, file), "找回的正文");
    assert.equal((await app.personaFiles.get(id)).prompt, "找回的正文");
  } finally { await app.close(); }
  await rename(old, old + "-offline");
  const restarted = await boot(root);
  try {
    assert.equal((await restarted.personaFiles.get(id)).prompt, "找回的正文");
    await assert.rejects(readFile(join(old, file)), { code: "ENOENT" });
    assert.equal((await readConfig(root)).personas[id].file, file);
  } finally { await restarted.close(); }
});

test("a linked managed prompt leaves boot and trial usable without granting access to that prompt", async () => {
  const { root, old, config } = await fixture();
  await write(join(root, file), "不能加载");
  await write(join(old, file), "原实例未变化");
  const backup = join(root, "backup.md");
  await link(join(root, file), backup);
  for (const start of [prepareHostTrial, boot]) {
    const app = await start(root);
    try {
      assert.match((await app.personaFiles.get("stock")).prompt, /鲸鲸/);
      await assert.rejects(app.personaFiles.get(id), /链接/);
      await assert.rejects(personaIdentity(root, app.config, id), /链接/);
      assert.deepEqual(await readConfig(root), config);
      if (start === boot) {
        const input = { id, configRevision: app.modelConfig.revision,
          revision: createHash("sha256").update("不能加载").digest("hex") };
        await assert.rejects(app.modelConfig.savePersona({ ...input, name: "编辑", prompt: "改写" }), /链接/);
        await assert.rejects(app.modelConfig.deletePersona({ ...input, confirmed: true }, () => {}), /链接/);
        assert.deepEqual(await readConfig(root), config);
      }
    } finally { await app.close(); }
  }
  config.channels.web.persona = id;
  await write(configFile(root), JSON.stringify(config));
  const active = await boot(root);
  try {
    assert.equal(active.config.channels.web.persona, id);
    await assert.rejects(active.personaFiles.get(id), /链接/);
    assert.equal(await readFile(backup, "utf8"), "不能加载");
    assert.equal(await readFile(join(old, file), "utf8"), "原实例未变化");
    await rename(join(root, file), join(root, "still-linked.md"));
    await write(join(root, file), "已修复");
    assert.equal((await active.personaFiles.get(id)).prompt, "已修复");
    await link(join(root, file), join(root, "second.md"));
    await assert.rejects(active.personaFiles.get(id), /链接/);
  } finally { await active.close(); }
});

test("explicit paths, hand-written IDs and external memory roots retain their original ownership", async () => {
  const { root, old, config } = await fixture();
  const custom = join(old, "profiles", id + ".md");
  const manual = join(old, memory, "personas", "custom.md");
  const nested = join(root, "archives", memory, "personas", other + ".md");
  const overrides = {
    ...config.personas, [id]: { file: custom }, custom: { file: manual }, [other]: { file: nested },
  };
  for (const [key, item] of Object.entries(overrides)) {
    await write(join(root, memory, "personas", key + ".md"), "同名本地文件");
    if (key !== "stock") await write(item.file, "手工指定" + key);
  }
  await write(configFile(root), JSON.stringify({ ...config, personas: overrides }));
  let app = await boot(root);
  try {
    assert.deepEqual((await readConfig(root)).personas, overrides);
    for (const key of [id, "custom", other])
      assert.equal((await app.personaFiles.get(key)).prompt, "手工指定" + key);
    await assert.rejects(prepareHostBackup(root), /实例外/);
  } finally { await app.close(); }
  config.memory.root = join(old, memory);
  await write(join(old, file), "指定的外置记忆");
  await write(configFile(root), JSON.stringify(config));
  app = await boot(root);
  try {
    assert.equal((await app.personaFiles.get(id)).prompt, "指定的外置记忆");
    const { persona } = await app.modelConfig.savePersona({ name: "新建", prompt: "新正文", configRevision: app.modelConfig.revision });
    assert.equal((await readConfig(root)).personas[persona.id].file, join(old, memory, "personas", persona.id + ".md"));
  } finally { await app.close(); }
});

test("only generated absolute paths are recognized across Windows, UNC and POSIX roots", () => {
  const legacy = (path: string, key = id) => relocatedPersonaFile(process.cwd(), key, memory, path);
  for (const root of ["Z:\\旧盘", "\\\\server\\folder", "/mnt/previous"]) {
    const path = root + "/" + file;
    assert.equal(legacy(path), file);
    assert.equal(legacy(path.replaceAll("/", "\\")), file);
    assert.equal(legacy(path.replace("/data/", "/archive/../data/")), undefined);
  }
  const manual = "persona_" + "a".repeat(32);
  assert.equal(legacy("/external/" + file.replace(id, manual), manual), undefined);
  assert.equal(legacy("../old/" + file), undefined);
  assert.equal(legacy("/external/" + file.replace("history", "other")), undefined);
});

test("a trial uses only the local prompt, and a concurrent config edit prevents migration", async () => {
  const { root, old, config } = await fixture();
  await write(join(root, file), "本机新正文");
  await write(join(old, file), "你是鲸鲸，旧版本误建的默认正文");
  const trial = await prepareHostTrial(root);
  try {
    assert.equal((await trial.personaFiles.get(id)).prompt, "本机新正文");
    assert.equal(await readFile(configFile(root), "utf8"), JSON.stringify(config));
    const concurrent = JSON.stringify({ ...config, edit: "独立配置变更" });
    await write(configFile(root), concurrent);
    await assert.rejects(trial.modelConfig.migratePersonaPaths(new Set([id])), { status: 409 });
    assert.equal(await readFile(configFile(root), "utf8"), concurrent);
  } finally { await trial.close(); }
});

test("automatic migration never replaces or updates a linked config", async () => {
  const { root, old, config } = await fixture();
  await write(join(root, file), "副本正文");
  await mkdir(dirname(configFile(old)), { recursive: true });
  await link(configFile(root), configFile(old));
  const app = await boot(root);
  try {
    assert.equal((await app.personaFiles.get(id)).prompt, "副本正文");
    for (const location of [root, old])
      assert.equal(await readFile(configFile(location), "utf8"), JSON.stringify(config));
  } finally { await app.close(); }
});
