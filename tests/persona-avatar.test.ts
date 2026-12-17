import { test } from "node:test";
import assert from "node:assert/strict";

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
  assert.match(withAvatar, /class="avatar"><img src="\/api\/persona\/avatar\?id=whale&amp;v=abc"/);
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
  assert.match(picked, /class="persona-avatar"><img src="data:image\/png;base64,/);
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
  const form: any = { elements, querySelector: () => errorBox };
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
