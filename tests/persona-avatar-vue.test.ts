/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("新版控制台头像解析与经典版规则一致：按 ID 精确匹配、同名唯一才采用、无归属回退默认", async () => {
  const av = await import(new URL("../frontend/src/lib/persona-avatar.ts", import.meta.url).href);
  assert.equal(av.DEFAULT_PERSONA_AVATAR, "/ui/default-avatar.png");
  const personas = [
    { id: "p1", name: "同名", avatar: "/api/persona/avatar?id=p1&v=1" },
    { id: "p2", name: "同名", avatar: "/api/persona/avatar?id=p2&v=2" },
    { id: "q1", name: "唯一", avatar: "/api/persona/avatar?id=q1&v=3" },
    { id: "n1", name: "默认图" },
  ];
  assert.equal(av.resolvePersonaAvatar(personas, { personaId: "p2", personaName: "同名" }).src, "/api/persona/avatar?id=p2&v=2");
  assert.equal(av.resolvePersonaAvatar(personas, { personaId: "gone", personaName: "唯一" }).isDefault, true);
  assert.equal(av.resolvePersonaAvatar(personas, { personaName: "同名" }).isDefault, true);
  assert.equal(av.resolvePersonaAvatar(personas, { personaName: "唯一" }).src, "/api/persona/avatar?id=q1&v=3");
  assert.equal(av.resolvePersonaAvatar(personas, {}).isDefault, true);
  assert.equal(av.resolvePersonaAvatar(personas, { activeFallback: true, statusPersona: "p1" }).src, "/api/persona/avatar?id=p1&v=1");
  assert.equal(av.resolvePersonaAvatar(personas, { activeFallback: true, activePersona: "q1" }).src, "/api/persona/avatar?id=q1&v=3");
  const noAvatar = av.resolvePersonaAvatar(personas, { personaId: "n1" });
  assert.equal(noAvatar.src, av.DEFAULT_PERSONA_AVATAR);
  assert.equal(noAvatar.isDefault, true);
  assert.equal(av.avatarDataUrl("QUJD"), "data:image/png;base64,QUJD");

  const wide = av.coverCrop(1000, 500, 512, 768);
  assert.equal(wide.sy, 0);
  assert.equal(wide.sh, 500);
  assert.ok(Math.abs(wide.sx - 333.3333333333333) < 1e-9 && Math.abs(wide.sw - 333.3333333333333) < 1e-9);
  const tall = av.coverCrop(300, 800, 512, 768);
  assert.ok(tall.sx === 0 && tall.sy > 0 && tall.sw === 300);
  assert.throws(() => av.coverCrop(0, 100), /图片尺寸无效/);
});

test("新版人格草稿不把头像 base64 写入会话缓存，新建头像状态独立于文字草稿", async () => {
  const cache = await import(new URL("../frontend/src/lib/persona-edit-cache.ts", import.meta.url).href);
  const pd = await import(new URL("../frontend/src/lib/persona-drafts.ts", import.meta.url).href);
  const draft = {
    name: "甲", model: "chat", prompt: "正文", originalName: "原名", originalModel: "",
    originalPrompt: "原文", promptRevision: "p0", configRevision: "c0", dirty: true,
    avatarPngBase64: "QUJD", avatarProcessing: true, avatarToken: 3,
  };
  const cached = cache.draftForReload(draft, undefined);
  assert.equal("avatarPngBase64" in cached, false);
  assert.equal("avatarProcessing" in cached, false);
  assert.equal("avatarToken" in cached, false);
  assert.equal(cached.prompt, "正文");
  const raw = cache.encodeEditDrafts(new Map([["one", draft]]), {}, "one");
  assert.equal(raw.includes("QUJD"), false);
  assert.equal(raw.includes("avatar"), false);
  assert.deepEqual(pd.sharedPersonaCreateAvatar, { avatarProcessing: false, avatarToken: 0, error: "" });
  const source = await readFile(new URL("../frontend/src/lib/console-switch-state.ts", import.meta.url), "utf8");
  assert.match(source, /sharedPersonaCreateAvatar\.avatarPngBase64 !== undefined/);
  assert.match(source, /sharedPersonaCreateAvatar\.avatarProcessing/);
});

test("新版人格与对话页面接入头像：上传/移除、列表展示、流式与历史消息归属", async () => {
  const personas = await readFile(new URL("../frontend/src/views/PersonasView.vue", import.meta.url), "utf8");
  assert.match(personas, /imageFileToAvatarPng/);
  assert.match(personas, /<PersonaAvatar/);
  assert.match(personas, /@change="onAvatarPicked"/);
  assert.match(personas, /@click="removeAvatar"/);
  assert.match(personas, /avatarPngBase64: avatarToSend/);
  assert.match(personas, /latestAvatar !== avatarBaseline/);
  assert.match(personas, /avatarOriginal/);
  assert.match(personas, /verifyAvatarSaved/);
  assert.match(personas, /avatarUnverified/);
  assert.match(personas, /@change="onCreateAvatarPicked"/);
  assert.match(personas, /resetCreateAvatar/);
  const chat = await readFile(new URL("../frontend/src/views/ChatView.vue", import.meta.url), "utf8");
  assert.match(chat, /import PersonaAvatar/);
  assert.match(chat, /persona_id\?: string; persona_name\?: string/);
  assert.match(chat, /personaId: row\.persona_id/);
  assert.match(chat, /personaName: row\.persona_name/);
  assert.match(chat, /active-fallback/);
  const component = await readFile(new URL("../frontend/src/components/PersonaAvatar.vue", import.meta.url), "utf8");
  assert.match(component, /resolvePersonaAvatar/);
  assert.match(component, /DEFAULT_PERSONA_AVATAR/);
  const state = await readFile(new URL("../frontend/src/lib/console-switch-state.ts", import.meta.url), "utf8");
  assert.match(state, /sharedPersonaCreateAvatar/);
});
