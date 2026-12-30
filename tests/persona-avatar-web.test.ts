/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createNetServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { boot } from "../core/index.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => resolve());
  });
  const port = (probe.address() as any).port as number;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  Buffer.from(type, "latin1").copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** 生成一张合法但几乎不可压缩的 RGB PNG（用于测试请求体大小上限）。 */
function makeTestPng(width: number, height: number): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let state = 0x12345678;
  let p = 0;
  for (let y = 0; y < height; y += 1) {
    raw[p++] = 0;
    for (let x = 0; x < width * 3; x += 1) {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      raw[p++] = (state >>> 16) & 0xff;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 0 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return png;
}

test("头像 Web 路由：/api/persona/config 支持 >64KiB 的 PNG（请求体上限已提高），解码后 >2 MiB 仍拒绝；默认头像可读取", async () => {
  const root = await temporaryDirectory("whale-persona-avatar-");
  await mkdir(join(root, "config"), { recursive: true });
  await mkdir(join(root, "memory", "personas"), { recursive: true });
  await writeFile(join(root, "memory", "personas", "whale.md"), "你是鲸鲸。");
  const port = await freePort();
  const config = {
    web: { host: "127.0.0.1", port, open_browser_on_start: false },
    providers: [], models: [],
    personas: { whale: { name: "鲸鲸", file: "memory/personas/whale.md", permission: "off" } },
    channels: { web: { persona: "whale", permission: "off" } },
    memory: { root: "memory" },
  };
  await writeFile(join(root, "config/config.json"), JSON.stringify(config));
  const url = `http://127.0.0.1:${port}`;
  const app: any = await boot(root);
  try {
    // 未登录仍受保护
    assert.equal((await fetch(url + "/api/persona/avatar?id=whale")).status, 401);

    const login = await fetch(url + "/api/login", { method: "POST", body: "{}" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const get = (path: string) => fetch(url + path, { headers: { Cookie: cookie } });
    const post = (path: string, data: unknown) =>
      fetch(url + path, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

    // 默认头像：仓库自带、干净 PNG（仅 IHDR/IDAT/IEND 等标准块，没有角色卡/文本元数据）
    const def = await get("/ui/default-avatar.png");
    assert.equal(def.status, 200);
    assert.match(def.headers.get("content-type") || "", /image\/png/);
    const defBytes = Buffer.from(await def.arrayBuffer());
    assert.equal(defBytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    const types: string[] = [];
    for (let offset = 8; offset + 12 <= defBytes.length;) {
      const len = defBytes.readUInt32BE(offset);
      const type = defBytes.subarray(offset + 4, offset + 8).toString("latin1");
      types.push(type);
      offset += 12 + len;
      if (type === "IEND") break;
    }
    assert.deepEqual(types, ["IHDR", "IDAT", "IEND"]);
    assert.equal((await get("/api/persona/card?id=whale")).status, 404, "角色卡已移出主干");
    assert.equal((await post("/api/persona/import", {})).status, 404, "角色卡导入已移出主干");

    let snapshot: any = await (await get("/api/model-config")).json();
    assert.equal((snapshot.personas.find((p: any) => p.id === "whale") as any).avatar, undefined);
    assert.equal((await get("/api/persona/avatar?id=whale")).status, 404);

    // 约 123 KiB PNG → base64 约 164 KiB：超过旧的 64 KiB 默认请求上限，但解码后 <2 MiB，应保存成功
    const big = makeTestPng(160, 160);
    assert.ok(big.length > 1024 * 60 && big.length < 2 * 1024 * 1024);
    const bigBase64 = big.toString("base64");
    assert.ok(bigBase64.length > 65536, "base64 超过旧的默认请求上限");
    const createdRes = await post("/api/persona/config", {
      name: "大头像",
      model: null,
      prompt: "带大头像的人格。",
      revision: undefined,
      configRevision: snapshot.revision,
      activate: false,
      avatarPngBase64: bigBase64,
    });
    assert.equal(createdRes.status, 200);
    const created: any = await createdRes.json();
    const newId = created.persona.id;
    assert.match(newId, /^persona_[a-f0-9]{32}$/);
    const listed = created.config.personas.find((p: any) => p.id === newId);
    assert.match(String(listed.avatar), new RegExp("^/api/persona/avatar\\?id=" + newId + "&v=[a-f0-9]{64}$"));

    // 头像 GET 返回原始字节
    const avatarRes = await get("/api/persona/avatar?id=" + newId);
    assert.equal(avatarRes.status, 200);
    assert.match(avatarRes.headers.get("content-type") || "", /image\/png/);
    assert.deepEqual(Buffer.from(await avatarRes.arrayBuffer()), big);

    // 更新头像：替换 / 移除（avatarPngBase64 省略时保留，null 时删除）
    snapshot = created.config;
    const current: any = await (await get("/api/persona?id=" + newId)).json();
    const keepRes = await post("/api/persona/config", {
      id: newId, name: "大头像", model: null, prompt: "只改了提示词。",
      revision: current.revision, configRevision: snapshot.revision, activate: false,
    });
    assert.equal(keepRes.status, 200);
    const kept: any = await keepRes.json();
    assert.deepEqual(Buffer.from(await (await get("/api/persona/avatar?id=" + newId)).arrayBuffer()), big, "省略 avatarPngBase64 保留头像");

    const removedRes = await post("/api/persona/config", {
      id: newId, name: "大头像", model: null, prompt: "只改了提示词。",
      revision: kept.persona.revision, configRevision: kept.config.revision, activate: false,
      avatarPngBase64: null,
    });
    assert.equal(removedRes.status, 200);
    const removed: any = await removedRes.json();
    assert.equal((removed.config.personas.find((p: any) => p.id === newId) as any).avatar, undefined);
    assert.equal((await get("/api/persona/avatar?id=" + newId)).status, 404);

    // base64 解码后 > 2 MiB：请求体在 4 MiB 上限内，仍按头像上限拒绝
    const tooBig = makeTestPng(900, 800);
    assert.ok(tooBig.length > 2 * 1024 * 1024 && tooBig.length < 3 * 1024 * 1024);
    const tooBigBase64 = tooBig.toString("base64");
    assert.ok(tooBigBase64.length < 4 * 1024 * 1024);
    const rejected = await post("/api/persona/config", {
      name: "超大", model: null, prompt: "内容", revision: undefined,
      configRevision: removed.config.revision, activate: false, avatarPngBase64: tooBigBase64,
    });
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /不超过 2 MiB/);

    // 非 PNG 也拒绝
    const notPng = await post("/api/persona/config", {
      name: "坏图", model: null, prompt: "内容", revision: undefined,
      configRevision: removed.config.revision, activate: false,
      avatarPngBase64: Buffer.from("not a png").toString("base64"),
    });
    assert.equal(notPng.status, 400);
    assert.match((await notPng.json()).error, /头像必须是 PNG/);
  } finally {
    await app?.close();
  }
});

test("恢复旧备份后头像文件缺失：头像地址回退默认头像而不是失效", async () => {
  const root = await temporaryDirectory("whale-persona-avatar-restore-");
  await mkdir(join(root, "config"), { recursive: true });
  await mkdir(join(root, "memory", "personas"), { recursive: true });
  await writeFile(join(root, "memory", "personas", "whale.md"), "你是鲸鲸。");
  const port = await freePort();
  const config = {
    web: { host: "127.0.0.1", port, open_browser_on_start: false },
    providers: [], models: [],
    personas: { whale: { name: "鲸鲸", file: "memory/personas/whale.md", permission: "off" } },
    channels: { web: { persona: "whale", permission: "off" } },
    memory: { root: "memory" },
  };
  await writeFile(join(root, "config/config.json"), JSON.stringify(config));
  const url = `http://127.0.0.1:${port}`;
  const app: any = await boot(root);
  try {
    const login = await fetch(url + "/api/login", { method: "POST", body: "{}" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const get = (path: string) => fetch(url + path, { headers: { Cookie: cookie } });
    const post = (path: string, data: unknown) =>
      fetch(url + path, {
        method: "POST",
        headers: { Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

    // 1) 还没有头像时备份记忆
    const backupRes = await post("/api/memory/backup", {});
    assert.equal(backupRes.status, 200);
    const backup = await backupRes.json();
    assert.ok(backup.id);

    // 2) 设置头像
    const before: any = await (await get("/api/model-config")).json();
    const detail: any = await (await get("/api/persona?id=whale")).json();
    const savedRes = await post("/api/persona/config", {
      id: "whale", name: "鲸鲸", model: null, prompt: "你是鲸鲸。",
      revision: detail.revision, configRevision: before.revision, activate: false,
      avatarPngBase64: PNG_1X1,
    });
    assert.equal(savedRes.status, 200);
    const saved: any = await savedRes.json();
    const bound = saved.config.personas.find((p: any) => p.id === "whale");
    assert.match(String(bound.avatar), /^\/api\/persona\/avatar\?id=whale&v=[a-f0-9]{64}$/);
    assert.deepEqual(Buffer.from(await (await get("/api/persona/avatar?id=whale")).arrayBuffer()), Buffer.from(PNG_1X1, "base64"));
    const legacy = await get("/api/persona/avatar?id=whale&v=legacy");
    assert.match(legacy.headers.get("cache-control") || "", /no-store/);
    assert.deepEqual(Buffer.from(await legacy.arrayBuffer()), Buffer.from(PNG_1X1, "base64"));
    const cached = await get(bound.avatar);
    assert.match(cached.headers.get("cache-control") || "", /private, max-age=300/);
    assert.deepEqual(Buffer.from(await cached.arrayBuffer()), Buffer.from(PNG_1X1, "base64"));
    const disk = JSON.parse(await readFile(join(root, "config", "config.json"), "utf8"));
    assert.match(String(disk.personas.whale.avatar), /^memory\/personas\/avatars\/whale\.[a-f0-9]{64}\.png$/);

    // 3) 恢复旧备份：托管头像文件随旧记忆目录一起消失，但配置里仍绑定头像
    const avatarUrl = async () => (await (await get("/api/model-config")).json())
      .personas.find((p: any) => p.id === "whale").avatar;
    await assert.rejects(app.memoryAdmin.restore({ id: "missing" }));
    assert.equal(await avatarUrl(), bound.avatar);
    const restored = await post("/api/memory/restore", { id: backup.id });
    assert.equal(restored.status, 200);
    const safety = (await restored.json()).safety_backup.id;
    const after: any = await (await get("/api/model-config")).json();
    const afterPersona = after.personas.find((p: any) => p.id === "whale");
    assert.match(String(afterPersona.avatar), /^\/api\/persona\/avatar\?id=whale&v=[a-f0-9]{64}$/);
    assert.equal(after.revision, saved.config.revision);
    assert.notEqual(afterPersona.avatar, bound.avatar, "恢复后不可复用已缓存的原图");

    // 4) 头像地址不能失效：返回默认头像 PNG
    const defaultAvatar = Buffer.from(await (await get("/ui/default-avatar.png")).arrayBuffer());
    const fallbackRes = await get("/api/persona/avatar?id=whale");
    assert.equal(fallbackRes.status, 200);
    assert.match(fallbackRes.headers.get("content-type") || "", /image\/png/);
    assert.match(fallbackRes.headers.get("cache-control") || "", /no-store/);
    assert.deepEqual(Buffer.from(await fallbackRes.arrayBuffer()), defaultAvatar);
    const fallback = await app.personaFiles.avatar("whale");
    assert.deepEqual(fallback?.bytes, defaultAvatar);
    assert.equal(await avatarUrl(), afterPersona.avatar);
    const versionedFallback = await get(afterPersona.avatar);
    assert.match(versionedFallback.headers.get("cache-control") || "", /no-store/);
    assert.deepEqual(Buffer.from(await versionedFallback.arrayBuffer()), defaultAvatar);

    // 反向恢复时，另一窗口可能已经缓存了同一绑定的默认图。
    assert.ok((await app.memoryAdmin.restore({ id: safety })).ok);
    const recoveredUrl = await avatarUrl();
    assert.notEqual(recoveredUrl, afterPersona.avatar);
    assert.deepEqual(Buffer.from(await (await get(recoveredUrl)).arrayBuffer()), Buffer.from(PNG_1X1, "base64"));
    assert.equal((await post("/api/memory/restore", { id: backup.id })).status, 200);
    const missingUrl = await avatarUrl();
    assert.deepEqual(Buffer.from(await (await get(missingUrl)).arrayBuffer()), defaultAvatar);
    const reupload = await post("/api/persona/config", {
      id: "whale", name: "鲸鲸", model: null, prompt: detail.prompt,
      revision: detail.revision, configRevision: after.revision, activate: false, avatarPngBase64: PNG_1X1,
    });
    assert.equal(reupload.status, 200);
    const newUrl = (await reupload.json()).config.personas.find((p: any) => p.id === "whale").avatar;
    assert.notEqual(newUrl, missingUrl, "重传同图后不可复用已缓存的默认图");
    assert.equal(await avatarUrl(), newUrl);
    assert.deepEqual(Buffer.from(await (await get(newUrl)).arrayBuffer()), Buffer.from(PNG_1X1, "base64"));

    // 先移除或换图，再传回原图时，原图地址可能与回退图完全相同。
    const setAvatar = async (avatarPngBase64: string | null) => {
      const current = await (await get("/api/model-config")).json();
      const response = await post("/api/persona/config", {
        id: "whale", name: "鲸鲸", model: null, prompt: detail.prompt,
        revision: detail.revision, configRevision: current.revision, activate: false, avatarPngBase64,
      });
      assert.equal(response.status, 200);
    };
    for (const intermediate of [null, makeTestPng(2, 2).toString("base64")]) {
      assert.equal((await post("/api/memory/restore", { id: backup.id })).status, 200);
      const missing = await get(await avatarUrl());
      assert.match(missing.headers.get("cache-control") || "", /no-store/);
      assert.deepEqual(Buffer.from(await missing.arrayBuffer()), defaultAvatar);
      await setAvatar(intermediate);
      if (intermediate === null) assert.equal(await avatarUrl(), undefined);
      else assert.deepEqual(Buffer.from(await (await get(await avatarUrl())).arrayBuffer()), Buffer.from(intermediate, "base64"));
      await setAvatar(PNG_1X1);
      const actual = await get(await avatarUrl());
      assert.match(actual.headers.get("cache-control") || "", /private, max-age=300/);
      assert.deepEqual(Buffer.from(await actual.arrayBuffer()), Buffer.from(PNG_1X1, "base64"));
    }
  } finally {
    await app?.close();
  }
});
