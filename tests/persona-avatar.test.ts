/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const PNG_1X1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const DEFAULT_AVATAR = "/ui/default-avatar.png";

async function loadPersonas() {
  return await import(new URL("../core/ui/personas.js", import.meta.url).href);
}

function appFixture(overrides: any = {}) {
  const app: any = {
    state: {
      config: {
        revision: "config-r",
        activePersona: "whale",
        providers: [{ id: "p", enabled: true }],
        models: [],
        bindings: {},
        personas: [{ id: "whale", name: "鲸鲸", model: null }],
      },
      personaDrafts: {
        whale: {
          id: "whale",
          name: "鲸鲸",
          model: "",
          prompt: "你是鲸鲸。",
          revision: "rev-r",
          configRevision: "config-r",
          dirty: false,
        },
      },
      personaSelection: "whale",
    },
    ...overrides,
  };
  return app;
}

test("没有头像的人设显示仓库里的默认头像图片，有头像的显示头像地址", async () => {
  const { renderPersonas } = await loadPersonas();
  const app = appFixture();
  const html = renderPersonas(app);
  assert.match(html, /class="avatar default"><img src="\/ui\/default-avatar\.png"/);
  assert.doesNotMatch(html, /class="avatar">鲸/);

  app.state.config.personas[0].avatar = "/api/persona/avatar?id=whale&v=abc";
  const withAvatar = renderPersonas(app);
  assert.match(withAvatar, /class="avatar"><img src="\/api\/persona\/avatar\?id=whale&amp;v=abc"[^>]*data-avatar-fallback="1"/);
  assert.doesNotMatch(withAvatar, /class="avatar default"/);
});

test("聊天页头部使用当前人格的头像，没有头像时显示默认头像图片", async () => {
  const { renderChat } = await import(new URL("../core/ui/views.js", import.meta.url).href);
  const app: any = {
    state: {
      ...appFixture().state,
      status: { persona: "whale", personaName: "鲸鲸" },
      session: "s1",
      sessionName: "测试会话",
      messages: [],
    },
  };
  const plain = renderChat(app);
  assert.match(plain, /<div class="chat-header"><span class="avatar default"><img src="\/ui\/default-avatar\.png"/);
  assert.doesNotMatch(plain, /<span class="avatar">鲸<\/span>/);

  app.state.status = { persona: "shen", personaName: "沈清芷" };
  app.state.config.activePersona = "shen";
  app.state.config.personas.push({ id: "shen", name: "沈清芷", model: null, avatar: "/api/persona/avatar?id=shen&v=abc" });
  const withAvatar = renderChat(app);
  assert.match(withAvatar, /<div class="chat-header"><span class="avatar"><img src="\/api\/persona\/avatar\?id=shen&amp;v=abc"/);
  assert.doesNotMatch(withAvatar, /class="avatar default"/);
});

test("编辑区头像可点击更换：有文件选择框、默认头像提示与移除按钮", async () => {
  const { renderPersonas } = await loadPersonas();
  const app = appFixture();
  const html = renderPersonas(app);
  assert.match(html, /<input type="file" accept="image\/\*" data-avatar-file hidden>/);
  assert.match(html, /class="persona-avatar default"><img src="\/ui\/default-avatar\.png"/);
  assert.match(html, /点击头像更换图片[\s\S]*自动转成 PNG 并裁剪为 512×768/);
  assert.match(html, /data-remove-avatar hidden/);

  // 已选好新头像（未保存）：预览用 data URL，且显示移除按钮
  app.state.personaDrafts.whale.avatarPngBase64 = PNG_1X1;
  app.state.personaDrafts.whale.avatarPreview = "data:image/png;base64," + PNG_1X1;
  const picked = renderPersonas(app);
  assert.match(picked, /class="persona-avatar"><img src="data:image\/png;base64,[^"]+" alt="人设头像" data-avatar-fallback="1"/);
  assert.doesNotMatch(picked, /data-remove-avatar hidden/);

  // 已标记移除（未保存）：回到默认头像、隐藏移除按钮
  delete app.state.personaDrafts.whale.avatarPreview;
  app.state.personaDrafts.whale.avatarPngBase64 = null;
  const removed = renderPersonas(app);
  assert.match(removed, /class="persona-avatar default"><img src="\/ui\/default-avatar\.png"/);
  assert.match(removed, /data-remove-avatar hidden/);
});

async function bindAndSubmit(draftPatch: Record<string, unknown>) {
  const { bindPersonas } = await loadPersonas();
  const app = appFixture();
  Object.assign(app.state.personaDrafts.whale, draftPatch);
  const elements: any = [{ value: "鲸鲸" }, { value: "" }, { value: "你是鲸鲸。" }];
  elements.name = elements[0];
  elements.model = elements[1];
  elements.prompt = elements[2];
  const errorBox = { textContent: "" };
  const saveState = { textContent: "" };
  const form: any = {
    elements,
    querySelector: (selector: string) => selector === "#persona-error" ? errorBox : selector === "#persona-save-state" ? saveState : null,
  };
  app.content = {
    querySelector: (key: string) =>
      key === "#persona-form" ? form : key === "[data-new-persona]" ? {} : null,
    querySelectorAll: () => [],
  };
  app.refreshStatus = async () => {};
  app.render = () => {};
  app.toast = () => {};
  let sent: any = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_path: any, init: any) => {
    sent = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        config: app.state.config,
        persona: { id: "whale", name: "鲸鲸", model: null, prompt: "你是鲸鲸。", revision: "rev-r" },
      }),
    );
  };
  try {
    bindPersonas(app);
    await form.onsubmit({ preventDefault() {}, submitter: { value: "save" } });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(errorBox.textContent, "");
  return sent;
}

test("保存时只在头像有改动时才带 avatarPngBase64（替换 / 移除 / 不动）", async () => {
  const replaced = await bindAndSubmit({ avatarPngBase64: PNG_1X1 });
  assert.equal(replaced.avatarPngBase64, PNG_1X1);

  const removed = await bindAndSubmit({ avatarPngBase64: null });
  assert.equal(removed.avatarPngBase64, null);
  assert.ok("avatarPngBase64" in removed, "移除头像要显式传 null");

  const untouched = await bindAndSubmit({});
  assert.equal("avatarPngBase64" in untouched, false, "没改头像时不能覆盖已有头像");
});

test("同名人格仅有名字时不取第一个头像；带 personaId 时精确匹配", async () => {
  const { personaAvatar, personaAvatarMarkup } = await import(new URL("../core/ui/rich.js", import.meta.url).href);
  const state = {
    config: {
      personas: [
        { id: "p1", name: "同名", avatar: "/api/persona/avatar?id=p1&v=1" },
        { id: "p2", name: "同名", avatar: "/api/persona/avatar?id=p2&v=2" },
        { id: "q1", name: "唯一", avatar: "/api/persona/avatar?id=q1&v=3" },
      ],
    },
    status: {},
  };
  const byId = personaAvatarMarkup(state, { personaId: "p2", personaName: "同名" });
  assert.match(byId, /id=p2&amp;v=2/);
  assert.doesNotMatch(byId, /id=p1&amp;v=1/);
  // CSP 会拦截内联 onerror，改用 data 标记交给统一脚本做一次性回退
  assert.match(byId, /data-avatar-fallback="1"/);
  assert.doesNotMatch(byId, /onerror=/);

  const ambiguous = personaAvatarMarkup(state, { personaName: "同名" });
  assert.match(ambiguous, /\/ui\/default-avatar\.png/);
  assert.doesNotMatch(ambiguous, /id=p1&amp;v=1|id=p2&amp;v=2/);
  assert.equal(personaAvatar(state, { personaName: "同名" }).isDefault, true);

  const unique = personaAvatarMarkup(state, { personaName: "唯一" });
  assert.match(unique, /id=q1&amp;v=3/);

  // 明确人格 ID 但当前配置里已没有该 ID：不得退而按同名人格匹配
  const missingId = personaAvatarMarkup(state, { personaId: "gone", personaName: "唯一" });
  assert.match(missingId, /\/ui\/default-avatar\.png/);
  assert.doesNotMatch(missingId, /id=q1&amp;v=3/);
  assert.equal(personaAvatar(state, { personaId: "gone", personaName: "唯一" }).isDefault, true);

  // 没有任何人格信息且非当前人格兜底场景（历史消息）：使用默认头像
  const noInfo = personaAvatarMarkup(state, {});
  assert.match(noInfo, /\/ui\/default-avatar\.png/);
  assert.doesNotMatch(noInfo, /id=p1&amp;v=1|id=q1&amp;v=3/);

  // 页头/思考中气泡显式允许 activeFallback 时使用当前聊天人格
  const activeState = {
    config: { ...state.config, activePersona: "p1" },
    status: { persona: "p1", personaName: "同名" },
  };
  const active = personaAvatarMarkup(activeState, { activeFallback: true });
  assert.match(active, /id=p1&amp;v=1/);
});

test("流式正文记录当前轮 personaId；旧记录同名且无 ID 时不误取第一个头像", async () => {
  const source = await readFile(new URL("../core/ui/app.js", import.meta.url), "utf8");
  const controller = source.slice(source.indexOf("class ConsoleApp {"), source.indexOf("const app = new ConsoleApp();"));
  const { escapeHTML } = await import(new URL("../core/ui/api.js", import.meta.url).href);
  const rich = await import(new URL("../core/ui/rich.js", import.meta.url).href);
  const live: Record<string, any> = {};
  const box = {
    innerHTML: "", scrollHeight: 200, clientHeight: 100, scrollTop: 100,
    querySelector: (selector: string) => live[selector] ?? null,
    querySelectorAll: () => [],
    insertAdjacentHTML(_: string, html: string) { this.innerHTML += html; },
  };
  const api = async () => ({ items: [], positions: [], start: 0, end: 0, total: 0 });
  const app = Object.create(runInNewContext(controller + "\nConsoleApp.prototype", {
    ...rich, e: escapeHTML, api, localStorage: {}, location: { origin: "http://localhost" }, WebSocket: class {},
    $: (id: string) => id === "messages" ? box : null,
  }));
  Object.assign(app, {
    state: {
      page: "chat", session: "s", messages: [], status: { persona: "p2", personaName: "同名" }, chatBusy: true,
      config: {
        personas: [
          { id: "p1", name: "同名", avatar: "/api/persona/avatar?id=p1&v=1" },
          { id: "p2", name: "同名", avatar: "/api/persona/avatar?id=p2&v=2" },
        ],
      },
    },
    generation: 1, sessionSync: 0,
    ensureChatScroll() {}, renderOutline() {}, syncRail() {}, updateConnection() {}, updateChatControls() {},
    syncView() {}, toast() {}, savedView() {}, saveChatView() {}, render() {},
  });
  app.connect("chat");
  const emit = (frame: any) => app.chatWS.onmessage({ data: JSON.stringify(frame) });
  emit({ type: "started", turn: "t" });
  emit({ type: "context", personaId: "p2", personaName: "同名", contextReset: false });
  emit({ type: "chunk", text: "你好" });
  assert.equal(app.reply.personaId, "p2");
  assert.match(box.innerHTML, /id=p2&amp;v=2/);
  assert.doesNotMatch(box.innerHTML, /id=p1&amp;v=1/);

  // 旧记录只有同名没有 personaId：不得退化成第一个同名人格的头像
  app.reply = null;
  app.state.chatBusy = false;
  app.state.messages = [{ role: "assistant", text: "旧消息", personaName: "同名" }];
  app.renderMessages();
  assert.match(box.innerHTML, /\/ui\/default-avatar\.png/);
  assert.doesNotMatch(box.innerHTML, /id=p1&amp;v=1|id=p2&amp;v=2/);

  // 旧记录带明确但已不存在的 personaId，即使当前配置里只剩一个同名人格，也不能套用其头像
  app.state.config.personas = [{ id: "q1", name: "唯一", avatar: "/api/persona/avatar?id=q1&v=3" }];
  app.state.messages = [{ role: "assistant", text: "旧消息2", personaId: "gone", personaName: "唯一" }];
  app.renderMessages();
  assert.match(box.innerHTML, /\/ui\/default-avatar\.png/);
  assert.doesNotMatch(box.innerHTML, /id=q1&amp;v=3/);

  // 旧渠道回执连人格信息都没有：不随当前聊天人格变化
  app.state.status = { persona: "q1", personaName: "唯一" };
  app.state.messages = [{ role: "assistant", text: "无归属旧消息" }];
  app.renderMessages();
  assert.match(box.innerHTML, /\/ui\/default-avatar\.png/);
  assert.doesNotMatch(box.innerHTML, /id=q1&amp;v=3/);
});

test("头像选择并发与失败：最后一次操作生效、处理中禁止保存、失败保留原草稿", async () => {
  const { bindPersonas, invalidateRestoredPersonas } = await loadPersonas();
  const app: any = appFixture();
  app.state.page = "personas";
  const avatarInput: any = { files: [], listeners: {}, addEventListener(type: string, fn: any) { this.listeners[type] = fn; } };
  const removeBtn: any = { listeners: {}, addEventListener(type: string, fn: any) { this.listeners[type] = fn; } };
  const newBtn: any = {};
  const errorBox = { textContent: "" };
  const saveState = { textContent: "" };
  const elements: any = [{ value: "鲸鲸", dataset: {} }, { value: "", dataset: {} }, { value: "你是鲸鲸。", dataset: {} }];
  elements.name = elements[0];
  elements.model = elements[1];
  elements.prompt = elements[2];
  const form: any = {
    elements,
    querySelector: (sel: string) => sel === "#persona-error" ? errorBox : sel === "#persona-save-state" ? saveState : null,
  };
  app.content = {
    querySelector: (sel: string) =>
      sel === "#persona-form" ? form : sel === "[data-new-persona]" ? newBtn : sel === "[data-avatar-file]" ? avatarInput : sel === "[data-remove-avatar]" ? removeBtn : null,
    querySelectorAll: () => [],
  };
  let renders = 0;
  const toasts: string[] = [];
  app.render = () => { renders += 1; };
  app.toast = (msg: string) => { toasts.push(msg); };
  app.refreshStatus = async () => {};
  let fetchCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { fetchCalls += 1; return new Response(JSON.stringify({ config: app.state.config, persona: { id: "whale", name: "鲸鲸", model: null, prompt: "你是鲸鲸。", revision: "rev-r" } })); };

  // 受控的浏览器图片读取环境
  const g: any = globalThis;
  const saved = { document: g.document, Image: g.Image, FileReader: g.FileReader };
  const readers: any[] = [];
  class FakeReader {
    result = ""; onload: any; onerror: any; file: any;
    readAsDataURL(file: any) { this.file = file; readers.push(this); }
  }
  class FakeImage {
    naturalWidth = 1000; naturalHeight = 768; width = 1000; height = 768; onload: any; onerror: any; _src = "";
    set src(value: string) {
      this._src = value;
      queueMicrotask(() => value.includes("BAD") ? this.onerror?.() : this.onload?.());
    }
    get src() { return this._src; }
  }
  g.FileReader = FakeReader;
  g.Image = FakeImage;
  g.document = {
    createElement() {
      let drawn = "";
      return {
        width: 0, height: 0,
        getContext() { return { drawImage(img: any) { drawn = img._src; } }; },
        toDataURL() {
          const marker = drawn.includes("QkxVRQ") ? "QkxVRQ==" : drawn.includes("UkVE") ? "UkVE" : "AAAA";
          return "data:image/png;base64," + marker;
        },
      };
    },
  };
  const flush = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };
  const resolveRead = async (reader: any, dataUrl: string) => {
    reader.result = dataUrl;
    reader.onload?.();
    await flush();
  };
  try {
    bindPersonas(app);
    const draft = app.state.personaDrafts.whale;
    const change = avatarInput.listeners.change;
    const remove = removeBtn.listeners.click;

    // 1) 选大图后立刻保存：头像处理中应拒绝保存，不调用接口也不误报成功
    const p1 = change({ currentTarget: { files: [{ type: "image/png", size: 1024 }], value: "x" } });
    assert.equal(draft.avatarProcessing, true);
    assert.equal(saveState.textContent, ""); // app.render 为桩；状态由真实渲染禁用按钮
    await form.onsubmit({ preventDefault() {}, submitter: { value: "save" } });
    assert.match(errorBox.textContent, /头像正在处理中/);
    assert.equal(fetchCalls, 0);

    // 2) 连续换图：先选红图，再选蓝图；迟到红图结果不得覆盖蓝图
    const p2 = change({ currentTarget: { files: [{ type: "image/png", size: 1024 }], value: "x" } });
    assert.equal(readers.length, 2);
    await resolveRead(readers[0], "data:image/png;base64,UkVE");
    // 第一张完成时令牌已过期
    assert.equal(draft.avatarProcessing, true);
    assert.equal(draft.avatarPngBase64, undefined);
    assert.equal(readers.length, 2);
    await resolveRead(readers[1], "data:image/png;base64,QkxVRQ==");
    await Promise.all([p1, p2]);
    assert.equal(draft.avatarProcessing, false);
    assert.match(draft.avatarPreview, /QkxVRQ==$/);
    assert.equal(draft.avatarPngBase64, "QkxVRQ==");
    assert.equal(draft.dirty, true);

    // 3) 移除头像时仍有慢速读图：以移除为最后一次操作，迟到结果不得复活头像
    const p3 = change({ currentTarget: { files: [{ type: "image/png", size: 1024 }], value: "x" } });
    remove();
    assert.equal(draft.avatarProcessing, false);
    assert.equal(draft.avatarPngBase64, null);
    assert.equal("avatarPreview" in draft, false);
    await resolveRead(readers[2], "data:image/png;base64,UkVE");
    await p3;
    assert.equal(draft.avatarPngBase64, null);
    assert.equal("avatarPreview" in draft, false);

    // 4) 选图失败：保留原文字草稿与未保存状态，不标脏、不回退已有内容
    const before = { dirty: draft.dirty, prompt: draft.prompt, name: draft.name, avatarPngBase64: draft.avatarPngBase64 };
    const p4 = change({ currentTarget: { files: [{ type: "image/png", size: 1024 }], value: "x" } });
    await resolveRead(readers[3], "data:image/png;base64,BAD");
    await p4;
    assert.equal(draft.avatarProcessing, false);
    assert.equal(draft.dirty, before.dirty);
    assert.equal(draft.prompt, before.prompt);
    assert.equal(draft.name, before.name);
    assert.equal(draft.avatarPngBase64, before.avatarPngBase64);
    assert.ok(toasts.some((msg) => /无法读取这张图片/.test(msg)));
    assert.ok(renders >= 2);

    // 5) 已保存状态选坏图：文件输入触发的 input 事件不能提前标脏；失败后保持已保存状态
    draft.dirty = false;
    delete draft.avatarPngBase64;
    delete draft.avatarPreview;
    draft.name = "鲸鲸";
    draft.model = "";
    draft.prompt = "你是鲸鲸。";
    elements.name.value = "鲸鲸";
    elements.model.value = "";
    elements.prompt.value = "你是鲸鲸。";
    const fileTarget = { matches: (selector: string) => selector === 'input[type="file"]' };
    form.oninput({ target: fileTarget });
    assert.equal(draft.dirty, false);
    const p5 = change({ currentTarget: { files: [{ type: "image/png", size: 1024 }], value: "x" } });
    await resolveRead(readers[4], "data:image/png;base64,BAD");
    await p5;
    assert.equal(draft.dirty, false);
    assert.equal(draft.avatarPngBase64, undefined);
    assert.equal(draft.prompt, "你是鲸鲸。");

    // 6) 已有文字草稿时选坏图：保留文字与未保存状态
    draft.dirty = true;
    draft.prompt = "已有文字草稿";
    elements.prompt.value = "已有文字草稿";
    form.oninput({ target: { matches: () => false } });
    const p6 = change({ currentTarget: { files: [{ type: "image/png", size: 1024 }], value: "x" } });
    await resolveRead(readers[5], "data:image/png;base64,BAD");
    await p6;
    assert.equal(draft.dirty, true);
    assert.equal(draft.prompt, "已有文字草稿");
    assert.equal(elements.prompt.value, "已有文字草稿");
    assert.equal(draft.avatarPngBase64, undefined);

    // 7) 离开人格页后读图成功：只更新原草稿，不重绘当前页面（不重置使用配置里尚未保存的选择）
    app.state.page = "bindings";
    const rendersAway = renders;
    const p7 = change({ currentTarget: { files: [{ type: "image/png", size: 1024 }], value: "x" } });
    assert.equal(renders, rendersAway);
    await resolveRead(readers[6], "data:image/png;base64,QkxVRQ==");
    await p7;
    assert.equal(renders, rendersAway);
    assert.equal(draft.avatarPngBase64, "QkxVRQ==");
    assert.match(draft.avatarPreview, /QkxVRQ==$/);
    assert.equal(draft.dirty, true);
    app.state.page = "personas";

    // 8) 选图期间恢复备份，图片随后失败。保留真实草稿，仅让干净的旧正文失效。
    for (const dirty of [true, false]) {
      const editor = appFixture().state.personaDrafts.whale;
      app.state.personaDrafts.whale = editor;
      editor.dirty = dirty;
      bindPersonas(app);
      const pending = avatarInput.listeners.change({ currentTarget: { files: [{ type: "image/png", size: 10 }] } });
      invalidateRestoredPersonas(app.state);
      assert.equal(app.state.personaDrafts.whale, editor);
      await resolveRead(readers.at(-1), "data:image/png;base64,BAD");
      await pending;
      assert.equal(app.state.personaDrafts.whale, dirty ? editor : undefined);
    }
  } finally {
    globalThis.fetch = originalFetch;
    g.document = saved.document;
    g.Image = saved.Image;
    g.FileReader = saved.FileReader;
  }
});

test("放弃修改后慢速重读，不混入已放弃的字段，也不吞掉新输入或更新其冲突版本", async (t) => {
  const { bindPersonas, renderPersonas } = await loadPersonas();
  const app = appFixture(), s = app.state;
  s.page = "personas";
  delete s.personaDrafts.whale;
  const fields: any = { name: {}, model: {}, prompt: {} };
  const form: any = { elements: fields, querySelector: () => ({}) };
  let reload: () => void;
  app.content = {
    querySelectorAll: () => [],
    querySelector: (sel: string) => sel === "#persona-form" ? form : sel === "[data-new-persona]" ? {} :
      sel === "[data-reload-persona]" ? { addEventListener(_: string, fn: () => void) { reload = fn; } } : null,
  };
  app.load = async () => {};
  app.dialog = (_title: string, _body: string, accept: () => void) => accept();
  app.render = () => {
    for (const key of Object.keys(fields)) fields[key].value = s.personaDrafts.whale?.[key];
    bindPersonas(app);
  };
  const tick = () => new Promise<void>(resolve => setImmediate(resolve));
  const file = (text: string) => Response.json({ id: "whale", revision: text, prompt: text });
  let finish!: (response: Response) => void;
  const delayed = new Promise<Response>(resolve => { finish = resolve; });
  const fetch = t.mock.method(globalThis, "fetch", async () => file("别处已保存"));
  fetch.mock.mockImplementationOnce(async () => file("初版"));
  fetch.mock.mockImplementationOnce(async () => delayed, 1);
  app.render();
  await tick();
  fields.name.value = "放弃的名字";
  fields.prompt.value = "放弃的正文";
  form.oninput();
  reload!();
  await tick();
  assert.match(renderPersonas(app), /正在重新读取/);
  assert.equal(fields.name.value, "鲸鲸");
  assert.equal(fields.prompt.value, "初版");
  fields.prompt.value = "新输入";
  fields.model.value = "manual";
  form.oninput();
  finish(file("别处已保存"));
  await tick();
  const draft = s.personaDrafts.whale;
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(draft.prompt, "新输入");
  assert.equal(draft.name, "鲸鲸");
  assert.equal(draft.model, "manual");
  assert.equal(draft.revision, "初版");
  assert.equal(draft.dirty, true);
  reload!();
  await tick();
  assert.equal(s.personaDrafts.whale.prompt, "别处已保存");
  assert.equal(s.personaDrafts.whale.dirty, false);
  fetch.mock.mockImplementationOnce(async () => Response.json({ error: "读取失败" }, { status: 503 }));
  reload!();
  await tick();
  assert.match(renderPersonas(app), /读取失败.*重新读取/);
  assert.equal(s.personaDrafts.whale, undefined);
  reload!();
  await tick();
  assert.equal(s.personaDrafts.whale.prompt, "别处已保存");
});

test("切回窗口按正文版本核对，忽略核对期间开始的编辑，刷新保留其余草稿", async (t) => {
  const { checkPersonaOnFocus, invalidateSavedPersonas } = await loadPersonas();
  const app = appFixture(), s = app.state, draft = s.personaDrafts.whale;
  s.page = "personas";
  let renders = 0;
  app.render = () => { renders++; };
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ revision: "另一个版本" }));
  fetch.mock.mockImplementationOnce(async () => Response.json({ revision: draft.revision }));
  await checkPersonaOnFocus(app);
  assert.equal(renders, 0);
  const pending = checkPersonaOnFocus(app);
  draft.dirty = true;
  await pending;
  await checkPersonaOnFocus(app);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(s.personaDrafts.whale, draft);
  const keep = { new: {}, typing: { dirty: true }, image: { avatarProcessing: true },
    remove: { avatarPngBase64: null }, saving: {} };
  s.personaSaving = keep.saving;
  Object.assign(s.personaDrafts, keep, { clean: {} });
  invalidateSavedPersonas(s);
  assert.deepEqual(s.personaDrafts, { whale: draft, ...keep });
  draft.dirty = false;
  await checkPersonaOnFocus(app);
  assert.equal(renders, 1);
  assert.deepEqual(s.personaDrafts, keep);
});

test("切版保护：仅头像的新建草稿与头像处理中同样纳入未保存修改", async () => {
  const source = await readFile(new URL("../core/ui/app.js", import.meta.url), "utf8");
  const controller = source.slice(source.indexOf("class ConsoleApp {"), source.indexOf("const app = new ConsoleApp();"));
  const { escapeHTML } = await import(new URL("../core/ui/api.js", import.meta.url).href);
  const app: any = Object.create(runInNewContext(controller + "\nConsoleApp.prototype", {
    e: escapeHTML, api: async () => ({ items: [] }), localStorage: {}, location: { origin: "http://localhost" }, WebSocket: class {}, $: () => null,
  }));
  app.state = {
    session: "s", messages: [], pendingImages: [], unsavedTextSessions: new Set(), chatDrafts: new Map(),
    personaDrafts: { new: { name: "", model: "", prompt: "", dirty: true, avatarPngBase64: PNG_1X1 } },
  };
  assert.equal(app.switchLoss().join("、"), "未保存的人格修改");

  // 空白新建不提示
  app.state.personaDrafts.new = { name: "", model: "", prompt: "", dirty: false };
  assert.equal(app.switchLoss().length, 0);

  // 头像仍在读取时也要提示，避免整页切换丢失待完成选图
  app.state.personaDrafts.new = { name: "", model: "", prompt: "", dirty: false, avatarProcessing: true };
  assert.equal(app.switchLoss().join("、"), "未保存的人格修改");

  // 已保存人格无改动时不提示
  app.state.personaDrafts = { whale: { name: "鲸鲸", model: "", prompt: "正文", dirty: false } };
  assert.equal(app.switchLoss().length, 0);
});

test("保存其他人格刷新人列表时保留现有头像，移除后回到默认头像", async () => {
  const { refreshPersonaStatus } = await loadPersonas();
  const avatar: any = { innerHTML: "", classList: { classes: new Set<string>(), remove(name: string) { this.classes.delete(name); }, add(name: string) { this.classes.add(name); } } };
  const strong = { textContent: "" }, small = { textContent: "" };
  const app: any = {
    state: {
      config: { revision: "r", activePersona: "whale", personas: [{ id: "whale", name: "鲸鲸", avatar: "/api/persona/avatar?id=whale&v=2" }] },
      personaDrafts: { whale: { dirty: true } }, personaSelection: "whale",
    },
    content: {
      querySelector: (selector: string) => selector === ".page-heading strong" ? { textContent: "" } : null,
      querySelectorAll: (selector: string) => selector === "[data-persona]"
        ? [{ dataset: { persona: "whale" }, querySelector: (key: string) => key === ".avatar" ? avatar : key === "strong" ? strong : small }]
        : [],
    },
  };
  refreshPersonaStatus(app, { id: "whale", name: "鲸鲸" });
  assert.match(avatar.innerHTML, /\/api\/persona\/avatar\?id=whale&amp;v=2/);
  assert.match(avatar.innerHTML, /data-avatar-fallback="1"/);
  assert.equal(strong.textContent, "鲸鲸");

  app.state.config.personas[0] = { id: "whale", name: "鲸鲸" };
  refreshPersonaStatus(app, { id: "whale", name: "鲸鲸" });
  assert.match(avatar.innerHTML, /\/ui\/default-avatar\.png/);
  assert.equal(avatar.classList.classes.has("default"), true);
});

test("首次读取人格失败后点击重新读取会再次请求并恢复编辑区，不访问未建立的草稿", async () => {
  const { bindPersonas } = await loadPersonas();
  const app: any = appFixture();
  app.state.page = "personas";
  app.state.personaLoadError = "503 暂时不可用";
  delete app.state.personaDrafts.whale;
  app.state.personaSelection = "whale";
  let reloadHandler: any;
  const newBtn: any = {};
  app.content = {
    querySelector: (sel: string) => {
      if (sel === "[data-reload-persona]") return { addEventListener: (type: string, fn: any) => { if (type === "click") reloadHandler = fn; } };
      if (sel === "[data-new-persona]") return newBtn;
      return null;
    },
    querySelectorAll: () => [],
  };
  app.load = async () => {};
  app.render = () => {};
  app.toast = () => {};
  let fetches: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url: any) => {
    fetches.push(String(url));
    return new Response(JSON.stringify({ id: "whale", prompt: "重新读取的正文", revision: "rev-2" }));
  };
  try {
    bindPersonas(app);
    assert.equal(typeof reloadHandler, "function");
    assert.equal(fetches.length, 0);
    reloadHandler();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(fetches, ["/api/persona?id=whale"]);
    assert.equal(app.state.personaLoadError, "");
    assert.equal(app.state.personaDrafts.whale.prompt, "重新读取的正文");
    assert.equal(app.state.personaDrafts.whale.revision, "rev-2");
    // 已有草稿时重读仍会作废在途选图令牌
    const current = app.state.personaDrafts.whale;
    current.avatarProcessing = true;
    current.avatarToken = 7;
    reloadHandler();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(fetches, ["/api/persona?id=whale", "/api/persona?id=whale"]);
    assert.notEqual(app.state.personaDrafts.whale, current);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
