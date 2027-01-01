import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

test("overview counts usable models and running extensions consistently with navigation and plugins", async () => {
  const { availableModels, extensionPlugins } = await import(
    new URL("../core/ui/api.js", import.meta.url).href
  );
  const { renderOverview, renderPlugins } = await import(
    new URL("../core/ui/views.js", import.meta.url).href
  );
  const config = fixture();
  config.models[1].enabled = false;
  config.models[2].configuration_error = "服务不支持该用途";
  config.models.push({ ...config.models[0], id: "future", type: "tts" });
  const state = {
    config,
    status: {
      persona: "a",
      permission: "off",
      memory: { files: 0, bytes: 0 },
      plugins: [
        { id: "internal-core", builtin: true, status: "active" },
        { id: "extension-one", builtin: false, status: "active" },
        { id: "extension-two", builtin: false, status: "stopped" },
      ],
    },
  };
  assert.equal(availableModels(config).length, 2);
  assert.equal(extensionPlugins(state.status).length, 2);
  assert.match(
    renderOverview({ state }),
    /可用模型<\/small><div class="stat-value ">2<\/div>/,
  );
  assert.match(
    renderOverview({ state }),
    /运行中的扩展插件<\/small><div class="stat-value ">1<\/div>/,
  );
  assert.ok(!renderPlugins({ state }).includes("internal-core"));
  state.status.plugins[1].status = "stopped";
  assert.match(
    renderOverview({ state }),
    /运行中的扩展插件<\/small><div class="stat-value ">0<\/div>/,
  );
  config.providers[2].enabled = false;
  assert.equal(availableModels(config).length, 1);
});

test("overview saves the startup switch immediately and restores its value after a failed save", async t => {
  const { renderOverview, bindOverview } = await import(new URL("../core/ui/views.js", import.meta.url).href);
  const toggle = { checked: true, disabled: false, onchange: async () => {} };
  const app = {
    state: { config: { ...fixture(), openBrowserOnStart: true }, status: { memory: {}, plugins: [] } },
    hostUpdate: {},
    content: { querySelector: (key: string) => key === "#open-browser-on-start" ? toggle : key === "[data-host-update]" ? {} : null },
    toast() {},
  };
  const markup = renderOverview(app);
  assert.match(markup, /id="open-browser-on-start"[^>]*checked/);
  assert.ok(markup.indexOf("启动时自动打开控制台") > markup.indexOf("工作空间状态"));
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    assert.equal(path, "/api/console/startup");
    assert.equal(init.method, "POST");
    const { openBrowserOnStart } = JSON.parse(String(init.body));
    return openBrowserOnStart
      ? Response.json({ error: "保存失败" }, { status: 409 })
      : Response.json({ ...app.state.config, openBrowserOnStart });
  });
  bindOverview(app);
  toggle.checked = false;
  await toggle.onchange();
  assert.equal(app.state.config.openBrowserOnStart, false);
  assert.doesNotMatch(renderOverview(app), /id="open-browser-on-start"[^>]*checked/);
  toggle.checked = true;
  await toggle.onchange();
  assert.equal(toggle.checked, false);
  assert.equal(toggle.disabled, false);
});

// Import the browser renderer without a DOM or network so these fixtures can
// exercise the same filtering and escaping used by the actual settings page.
const { visibleModels, templatesFor, renderModels, bindModels } = await import(
  new URL("../core/ui/models.js", import.meta.url).href
);

function fixture() {
  const provider = (
    id: string,
    base_url: string,
    protocol = "openai-compatible",
  ) => ({
    id,
    name: id,
    base_url,
    protocol,
    enabled: true,
    has_key: true,
    timeout_seconds: 120,
    proxy_url: "",
  });
  const model = (id: string, provider: string, type: string, name = id) => ({
    id,
    provider,
    type,
    name,
    model: id,
    enabled: true,
    parameters: {},
    dimensions: type === "embedding" ? 1024 : null,
    configuration_error: null as string | null,
  });
  return {
    revision: "revision-one",
    providers: [
      provider("deepseek", "https://api.deepseek.com"),
      provider("shared", "https://models.example/v1"),
      provider("bailian", "https://dashscope.aliyuncs.com/api/v1", "dashscope"),
    ],
    models: [
      model("deepseek-chat", "deepseek", "chat", "DeepSeek 对话"),
      model("shared-chat", "shared", "chat", "共享服务对话"),
      model("shared-embedding", "shared", "embedding", "共享服务向量"),
      model("text-embedding-v4", "bailian", "embedding", "百炼向量"),
    ],
    bindings: { chat: "deepseek-chat", embedding: "text-embedding-v4" },
    personas: [],
  };
}

function appFor(config = fixture(), type = "embedding") {
  return {
    state: {
      config,
      modelFilter: type,
      modelDraft: null,
      modelSelection: null,
    },
  } as any;
}

// The handlers need only these form methods. Values remain independent of the
// draft, just as browser controls do before input/submit captures their content.
function formHarness(app: any) {
  renderModels(app);
  const draft = app.state.modelDraft;
  const values = new Map<string, string>();
  for (const key of [
    "name",
    "providerName",
    "template",
    "base_url",
    "api_key",
    "model",
    "timeout_seconds",
    "proxy_url",
    "dimensions",
    "parametersText",
  ])
    values.set(key, draft[key]);
  for (const key of ["enabled", "clear_key", "use"])
    if (draft[key]) values.set(key, "on");
  const nodes = new Map<string, any>();
  const node = (selector: string) => {
    if (!nodes.has(selector))
      nodes.set(selector, {
        disabled: false,
        textContent: "",
        value: "",
        classList: { remove() {}, toggle() {} },
        addEventListener(event: string, fn: (...args: any[]) => unknown) {
          this[`on${event}`] = fn;
        },
      } as any);
    return nodes.get(selector);
  };
  const form: any = {
    values,
    elements: {
      template: { value: draft.template },
      dimensions: { value: draft.dimensions },
    },
    reportValidity: () => true,
    querySelector: node,
    querySelectorAll: () => [node("[data-probe-draft]"), node("[data-detect]")],
  };
  app.content = {
    querySelectorAll: () => [],
    querySelector: (selector: string) =>
      selector === "#connection-form" ? form : ["[data-fetch-models]", "[data-custom-model]"].includes(selector) ? node(selector) : null,
  };
  app.configDraft = () => structuredClone(app.state.config);
  app.render = () => {};
  bindModels(app);
  return { form, draft, node };
}

async function withFormData(action: () => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "FormData")!;
  class FixtureFormData {
    form: any;
    constructor(form: any) {
      this.form = form;
    }
    has(name: string) {
      return this.form.values.has(name);
    }
    get(name: string) {
      return this.form.values.get(name) ?? null;
    }
  }
  Object.defineProperty(globalThis, "FormData", {
    ...original,
    value: FixtureFormData,
  });
  try {
    await action();
  } finally {
    Object.defineProperty(globalThis, "FormData", original);
  }
}

test("DashScope discovery button works and opens a selectable list without silently saving models", async t => {
  const app = appFor();
  app.state.modelSelection = "text-embedding-v4";
  const html = renderModels(app);
  assert.doesNotMatch(html, /data-fetch-models\s+disabled/);
  assert.match(html, /获取文本嵌入模型/);
  const { node } = formHarness(app);
  let requests = 0, dialog: any;
  app.dialog = (title: string, body: string, save: any) => { dialog = { title, body, save }; };
  app.saveConfig = () => assert.fail("getting a model list must not change configuration");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { querySelector: node, querySelectorAll: () => [] } });
  t.after(() => { if (previous) Object.defineProperty(globalThis, "document", previous); else Reflect.deleteProperty(globalThis, "document"); });
  t.mock.method(globalThis, "fetch", async (path: any, init: any) => {
    requests++;
    assert.equal(path, "/api/model-config/models/draft");
    const data = JSON.parse(init.body);
    assert.equal(data.provider.protocol, "dashscope");
    assert.equal(data.provider.id, "bailian");
    return new Response(JSON.stringify({ models: ["text-embedding-v3", "text-embedding-v4"] }));
  });
  await withFormData(() => node("[data-fetch-models]").onclick());
  assert.equal(requests, 1);
  assert.match(dialog.body, /value="text-embedding-v3"/);
  assert.match(dialog.body, /value="text-embedding-v4" disabled checked/);
  assert.equal(node("[data-fetch-models]").disabled, false);
  assert.equal(app.state.config.models.length, 4);
  let saved: any;
  app.saveConfig = async (config: any) => { saved = config; };
  await dialog.save({ getAll: () => ["text-embedding-v3"] });
  assert.equal(saved.models.length, 5);
  const added = saved.models.at(-1);
  assert.equal(added.model, "text-embedding-v3");
  assert.equal(added.provider, "bailian");
  assert.equal(added.type, "embedding");
  assert.equal(saved.providers.length, 3);
  assert.equal(app.state.modelSelection, added.id);
});

const chatPresets = [
  ["zhipu", "智谱 GLM", "https://open.bigmodel.cn/api/paas/v4", "glm-5.4"],
  ["gemini", "Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-4-hydrogen"],
  ["claude", "Anthropic Claude", "https://api.anthropic.com/v1", "claude-sonnet-4-6"],
];

function openModelChooser(t: TestContext, type = "chat") {
  const app = appFor(fixture(), type);
  const add: any = {}, cards: any[] = [];
  let dialog: any, focused = false;
  const slot = {
    innerHTML: "", textContent: "", buttons: [] as any[],
    get isConnected() { return !!dialog?.body.includes('id="plugin-model-presets"'); },
    closest: (selector: string) => selector === "dialog[open]" ? dialog : null,
    querySelectorAll(selector: string) {
      assert.equal(selector, "button");
      this.buttons = Array.from(this.innerHTML.matchAll(/<button /g), () => {
        const small = {};
        return { querySelector: (selector: string) => selector === "small" ? small : null };
      });
      return this.buttons;
    },
  };
  app.content = {
    querySelectorAll: (selector: string) => selector === "[data-add]" ? [add] : [],
    querySelector: (selector: string) => selector === "#setting-providerName" ? { focus() { focused = true; } } : null,
  };
  app.dialog = (title: string, body: string, save: any) => { dialog = { title, body, save }; };
  app.closeDialog = () => { dialog = null; };
  app.render = () => {};
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    querySelectorAll: (selector: string) => selector === "[data-template]" ? cards : [],
    getElementById: () => null,
    querySelector: () => ({}),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  });
  for (const { id } of templatesFor(type)) cards.push({ dataset: { template: id } });
  bindModels(app);
  add.onclick();
  return { app, dialog: () => dialog, slot, loadPresets: () => {
    Object.assign(document, { getElementById: (id: string) => id === "plugin-model-presets" ? slot : null });
    return add.onclick();
  }, select(id: string) {
    cards.find((b) => b.dataset.template === id).onclick({ detail: 0 });
    assert.equal(dialog, null);
    assert.equal(focused, true);
    return formHarness(app);
  } };
}

const pluginPreset = {
  owner: "gateway", id: "deepseek", label: "示例 · 网关", protocol: "openai-compatible",
  baseUrl: "https://gateway.example/v1", types: ["chat"], mark: "G", note: "示例说明",
};

test("plugin presets use fresh drafts and only contact the provider or save after user actions", async t => {
  const { app, slot, loadPresets, dialog } = openModelChooser(t);
  const original = structuredClone(app.state.config);
  const requests: any[] = [];
  const presets = [
    { ...pluginPreset, owner: "other", label: "Other" },
    { ...pluginPreset, types: ["embedding"], label: "Embeddings" },
    { ...pluginPreset, label: "<b>示例 · 网关</b>", note: "<img src=x>", mark: "<", api_key: "unexpected" },
  ];
  t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
    if (path === "/api/model-config/presets") return Response.json({ presets });
    requests.push({ path, ...JSON.parse(String(init.body)) });
    return Response.json({ models: ["one", "two"] });
  });
  await loadPresets();
  assert.equal(slot.buttons.length, 2);
  assert.match(slot.innerHTML, /&lt;b&gt;示例 · 网关&lt;\/b&gt;/);
  assert.match(slot.innerHTML, /来自 <bdi>gateway<\/bdi>/);
  assert.ok(slot.innerHTML.includes(pluginPreset.baseUrl));
  assert.doesNotMatch(slot.innerHTML, /Embeddings|unexpected|<b>/);
  await slot.buttons[1].onclick({ detail: 1 });
  const { draft, form, node } = formHarness(app);
  assert.equal(draft.providerName, presets[2].label);
  assert.equal(draft.template, "custom");
  assert.equal(draft.base_url, pluginPreset.baseUrl);
  assert.equal(draft.protocol, pluginPreset.protocol);
  assert.equal(draft.api_key, "");
  assert.equal(draft.has_key, false);
  assert.equal(draft.use, false);
  assert.equal(draft.model, "");
  assert.ok(!original.providers.some((p: any) => p.id === draft.providerId));
  assert.match(renderModels(app), /&lt;img src=x&gt;/);
  assert.doesNotMatch(renderModels(app), /<img src=x>|unexpected/);
  assert.equal(requests.length, 0);
  const saves: any[] = [];
  app.saveConfig = async (next: any) => { saves.push(next); };
  await withFormData(async () => {
    form.values.set("api_key", "entered");
    form.oninput();
    await node("[data-fetch-models]").onclick();
  });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, "/api/model-config/models/draft");
  assert.equal(requests[0].provider.api_key, "entered");
  assert.equal(requests[0].provider.base_url, pluginPreset.baseUrl);
  assert.equal(saves.length, 0);
  assert.deepEqual(app.state.config, original);
  await dialog().save({ getAll: () => ["one", "two"] });
  assert.equal(saves.length, 1);
  const [saved] = saves;
  assert.deepEqual(saved.providers.slice(0, -1), original.providers);
  assert.equal(saved.providers.at(-1).name, presets[2].label);
  assert.equal(saved.providers.at(-1).api_key, "entered");
  assert.ok(!("preset" in saved.providers.at(-1)));
  assert.deepEqual(saved.models.slice(-2).map((m: any) => m.provider), [draft.providerId, draft.providerId]);
  assert.deepEqual(saved.bindings, original.bindings);
});

test("stale plugin presets cannot create a draft after withdrawal, replacement or closing the dialog", async t => {
  const { app, slot, loadPresets, select } = openModelChooser(t);
  let presets = [pluginPreset];
  t.mock.method(globalThis, "fetch", async () => Response.json({ presets }));
  for (const replacement of [[], [{ ...pluginPreset, baseUrl: "https://changed.example" }]]) {
    presets = [pluginPreset];
    await loadPresets();
    presets = replacement;
    await slot.buttons[0].onclick();
    assert.match(slot.buttons[0].querySelector("small").textContent, /已变更/);
    assert.equal(app.state.modelDraft, null);
  }
  presets = [pluginPreset];
  await loadPresets();
  const pending = slot.buttons[0].onclick();
  select("deepseek");
  await pending;
  assert.equal(app.state.modelDraft.template, "deepseek");
  assert.equal(app.state.modelDraft.preset, undefined);
});

test("plugin preset fetch errors do not disable built-in choices", async t => {
  const { slot, loadPresets, select } = openModelChooser(t);
  t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 503 }));
  await loadPresets();
  assert.match(slot.textContent, /无法读取插件预设/);
  assert.equal(select("custom").draft.api_key, "");
});

test("a plugin protocol stays editable and leaving the preset clears its origin and key", async t => {
  const { app, slot, loadPresets } = openModelChooser(t, "embedding");
  t.mock.method(globalThis, "fetch", async () => Response.json({
    presets: [{ ...pluginPreset, types: ["embedding"], protocol: "custom-gateway" }],
  }));
  await loadPresets();
  await slot.buttons[0].onclick();
  const { draft, form, node } = formHarness(app);
  assert.equal(draft.template, "plugin");
  assert.match(renderModels(app), /name="protocol" value="custom-gateway"/);
  await withFormData(async () => {
    form.values.set("api_key", "unused");
    form.values.set("template", "dashscope");
    form.elements.template.value = "dashscope";
    node("[name=template]").onchange();
  });
  assert.equal(draft.protocol, "dashscope");
  assert.equal(draft.providerName, "阿里云百炼");
  assert.equal(draft.name, "阿里云百炼 嵌入");
  assert.equal(draft.api_key, "");
  assert.equal(draft.preset, undefined);
  assert.doesNotMatch(renderModels(app), /预设由插件|示例说明/);
});

test("chat chooser identifies each provider or connection purpose and limits new presets to chat", t => {
  const { dialog } = openModelChooser(t);
  const body = dialog().body;
  const ids = Array.from(String(body).matchAll(/<button type="button" class="service-template" data-template="([^"]+)"/g), m => m[1]);
  assert.deepEqual(ids, ["deepseek", "bailian-chat", "zhipu", "openai", "gemini", "claude", "opencode-go", "local", "custom", "plugin"]);
  assert.match(body, /data-template="deepseek" autofocus/);
  const subtitles = Array.from(String(body).matchAll(/<small>([^<]+)<\/small>/g), m => m[1]);
  assert.equal(new Set(subtitles).size, ids.length);
  assert.ok(!subtitles.includes("OpenAI 兼容接口"));
  assert.match(subtitles[ids.indexOf("gemini")], /Google AI Studio/);
  assert.match(subtitles[ids.indexOf("claude")], /Claude Console/);
  assert.match(subtitles[ids.indexOf("custom")], /中转站/);
  assert.match(subtitles[ids.indexOf("plugin")], /插件调用/);
  for (const [id, label] of chatPresets) {
    assert.ok(body.includes(label));
    assert.deepEqual(templatesFor("chat").find((item: any) => item.id === id).types, ["chat"]);
  }
});

test("embedding chooser retains its protocol labels for shared templates", t => {
  const { body } = openModelChooser(t, "embedding").dialog();
  assert.match(body, /<small>DashScope 原生嵌入接口<\/small>/);
  assert.match(body, /<small>OpenAI 兼容接口<\/small>/);
  assert.doesNotMatch(body, /OpenAI 开发者平台密钥|中转站/);
});

for (const [id, label, baseURL, example] of chatPresets) {
  test(`${label} offers an editable draft, model discovery and an explicit probe without auto-saving or adding the example`, async t => {
    const requests: any[] = [];
    t.mock.method(globalThis, "fetch", async (path: string, init: RequestInit) => {
      requests.push({ path, ...JSON.parse(String(init.body)) });
      return Response.json(path.endsWith("/probe") ? { message: "成功", latency_ms: 2 } : { models: ["catalog-model"] });
    });
    const { app, select, dialog } = openModelChooser(t);
    const before = structuredClone(app.state.config);
    const { form, node, draft } = select(id);
    const html = renderModels(app);
    assert.equal(draft.providerName, label);
    assert.equal(draft.base_url, baseURL);
    assert.equal(draft.protocol, "openai-compatible");
    assert.equal(draft.model, "");
    assert.equal(draft.api_key, "");
    assert.ok(html.includes(`placeholder="${example}"`));
    assert.doesNotMatch(html, /data-(?:probe-draft|fetch-models)\s+disabled/);
    if (id === "claude") assert.match(html, /Messages 接口并开启提示缓存/);
    assert.equal(requests.length, 0);
    const saves: any[] = [];
    app.saveConfig = async (next: any) => { saves.push(next); };
    await withFormData(async () => {
      form.values.set("api_key", "synthetic-key");
      form.oninput();
      await node("[data-fetch-models]").onclick();
      assert.match(dialog().body, /value="catalog-model"/);
      assert.equal(saves.length, 0);
      form.values.set("model", "manual-model");
      form.oninput();
      await node("[data-probe-draft]").onclick();
      assert.match(node("#connection-result").textContent, /成功/);
      assert.equal(saves.length, 0);
      await form.onsubmit({ preventDefault() {} });
    });
    assert.deepEqual(requests.map(r => r.path), ["/api/model-config/models/draft", "/api/model-config/probe"]);
    assert.equal(requests[1].model.model, "manual-model");
    assert.deepEqual(requests[1].model.parameters, {});
    for (const provider of [...requests.map(r => r.provider), ...saves.map(s => s.providers.at(-1))]) {
      assert.equal(provider.base_url, baseURL);
      assert.equal(provider.protocol, "openai-compatible");
      assert.equal(provider.api_key, "synthetic-key");
      assert.equal(provider.id, draft.providerId);
    }
    assert.equal(saves.length, 1);
    assert.deepEqual(saves[0].models.slice(before.models.length).map((m: any) => m.model), ["manual-model"]);
    assert.deepEqual(saves[0].bindings, before.bindings);
    assert.deepEqual(app.state.config, before);
  });
}

test("saved providers are recognized by their precise official URL independently of model or connection names", async () => {
  const cases = [
    ...chatPresets.map(([id, , url]) => [url + "/", id]),
    ["https://generativelanguage.googleapis.com/v1/openai", "gemini"],
    ["https://generativelanguage.googleapis.com.relay.example/v1beta/openai", "custom"],
    ["https://api.anthropic.com:8443/v1", "custom"],
    ["http://api.anthropic.com/v1", "custom"],
    ["https://open.bigmodel.cn/api/coding/paas/v4", "custom"],
    ["https://api.openai.com/v1", "openai"],
    ["https://dashscope.aliyuncs.com/compatible-mode/v1", "bailian-chat"],
    ["http://localhost:8000/v1", "local"],
  ];
  for (const [url, id] of cases) {
    const config = fixture();
    config.providers[1].base_url = url;
    const app = appFor(config, "chat");
    app.state.modelSelection = "shared-chat";
    const { draft, form } = formHarness(app);
    assert.equal(draft.template, id, url);
    assert.equal(draft.base_url, url);
    assert.equal(draft.has_key, true);
    assert.equal(draft.api_key, "");
    if (id === "claude") {
      const html = renderModels(app);
      assert.match(html, /检查缓存效果/);
      assert.doesNotMatch(html, /可能省下|运行付费对照测试/);
    }
    let saved: any;
    app.saveConfig = async (next: any) => { saved = next; };
    form.values.set("name", "新显示名称");
    await withFormData(() => form.onsubmit({ preventDefault() {} }));
    assert.deepEqual(saved.providers[1], { ...config.providers[1], api_key: "", clear_key: false });
    assert.deepEqual(saved.models[2], config.models[2]);
    app.state.modelFilter = "embedding";
    app.state.modelSelection = "shared-embedding";
    renderModels(app);
    if (chatPresets.some(([name]) => name === id)) assert.equal(app.state.modelDraft.template, "custom");
  }
});

test("switching chat presets clears draft credentials and keeps user labels, with manual entry after discovery fails", async t => {
  const { app, select, dialog } = openModelChooser(t);
  const { form, node, draft } = select("gemini");
  t.mock.method(globalThis, "fetch", async () => Response.json({ error: "未提供列表" }, { status: 404 }));
  await withFormData(async () => {
    form.values.set("providerName", "我的连接");
    form.values.set("api_key", "synthetic-gemini-key");
    form.values.set("template", "claude");
    form.elements.template.value = "claude";
    form.oninput({ target: { name: "template" } });
    node("[name=template]").onchange();
    assert.equal(draft.api_key, "");
    assert.equal(draft.providerName, "我的连接");
    assert.equal(draft.name, "Anthropic Claude 对话");
    assert.equal(draft.base_url, "https://api.anthropic.com/v1");
    const switched = formHarness(app);
    await switched.node("[data-fetch-models]").onclick();
    assert.match(switched.node("#model-list-error").textContent, /未提供列表.*自定义模型/);
    switched.node("[data-custom-model]").onclick();
    assert.match(dialog().body, /placeholder="claude-sonnet-4-6"/);
    assert.doesNotMatch(dialog().body, /synthetic-gemini-key/);
    let saved: any;
    app.saveConfig = async (next: any) => { saved = next; };
    await dialog().save(new Map([["model", "claude-manual"]]));
    assert.equal(saved.providers.at(-1).api_key, "");
    assert.deepEqual(saved.models.slice(app.state.config.models.length).map((m: any) => m.model), ["claude-manual"]);
  });
});

test("model lists separate capabilities even when the same provider serves both", () => {
  const config = fixture();
  const before = structuredClone(config);
  assert.deepEqual(
    visibleModels(config, "embedding").map((m: any) => m.id),
    ["shared-embedding", "text-embedding-v4"],
  );
  assert.deepEqual(
    visibleModels(config, "chat").map((m: any) => m.id),
    ["deepseek-chat", "shared-chat"],
  );
  assert.deepEqual(
    config,
    before,
    "filtering must not delete or reclassify persisted records",
  );
});

test("invalid old embedding records stay stored but never become selectable connections", () => {
  const config = fixture();
  config.models.push(
    {
      ...config.models[0],
      id: "bad-deepseek-embedding",
      name: "误配的 DeepSeek 向量",
      type: "embedding",
      configuration_error: "DeepSeek 不支持嵌入接口",
    },
    {
      ...config.models[2],
      id: "missing-provider",
      provider: "removed-provider",
    },
    {
      ...config.models[2],
      id: "unsupported-protocol",
      configuration_error: "提供商协议不受支持",
    },
  );
  const html = renderModels(appFor(config));
  assert.deepEqual(
    visibleModels(config, "embedding").map((m: any) => m.id),
    ["shared-embedding", "text-embedding-v4"],
  );
  assert.match(html, /3 条配置待修复/);
  assert.match(html, /data-issues/);
  for (const id of [
    "bad-deepseek-embedding",
    "missing-provider",
    "unsupported-protocol",
  ]) {
    assert.ok(
      config.models.some((m) => m.id === id),
      "repairable records must remain in the source config",
    );
    assert.ok(!html.includes(`data-connection="${id}"`));
  }
});

test("DeepSeek embedding is rejected even when an older snapshot lacks a diagnostic", () => {
  const config = fixture();
  config.models.push({
    ...config.models[0],
    id: "legacy-embedding",
    type: "embedding",
  });
  assert.ok(
    !visibleModels(config, "embedding").some(
      (m: any) => m.id === "legacy-embedding",
    ),
  );
});

test("embedding templates include native DashScope and exclude the DeepSeek chat service", () => {
  const embedding = templatesFor("embedding");
  assert.ok(embedding.length > 0);
  assert.ok(
    !embedding.some((t: any) =>
      /deepseek/i.test(`${t.id} ${t.label} ${t.base_url}`),
    ),
  );
  const dashscope = embedding.find((t: any) => t.protocol === "dashscope");
  assert.ok(
    dashscope,
    "native DashScope must be an available embedding connection",
  );
  assert.equal(new URL(dashscope.base_url).hostname, "dashscope.aliyuncs.com");
  assert.ok(!dashscope.base_url.includes("compatible-mode"));
  assert.ok(templatesFor("chat").some((t: any) => t.id === "deepseek"));
  assert.deepEqual(templatesFor("all"), []);
});

test("the rendered embedding page exposes only embedding connections and their settings", () => {
  const app = appFor();
  app.state.modelSelection = "text-embedding-v4";
  const html = renderModels(app);
  assert.match(html, /data-connection="shared-embedding"/);
  assert.match(html, /data-connection="text-embedding-v4"/);
  assert.doesNotMatch(html, /DeepSeek|deepseek-chat|shared-chat|共享服务对话/);
  assert.doesNotMatch(html, /data-filter="all"/);
  for (const field of [
    "base_url",
    "api_key",
    "model",
    "dimensions",
    "timeout_seconds",
    "proxy_url",
  ]) {
    assert.ok(
      html.includes(`name="${field}"`),
      `${field} must be editable in the connection form`,
    );
  }
  assert.match(html, /data-detect/);
  assert.match(html, /name="api_key" value=""/);
});

test("a stale all-types selection falls back to the chat page without mixing in embeddings", () => {
  const app = appFor(fixture(), "all");
  const html = renderModels(app);
  assert.equal(app.state.modelFilter, "chat");
  assert.match(html, /data-connection="deepseek-chat"/);
  assert.doesNotMatch(
    html,
    /data-connection="shared-embedding"|data-connection="text-embedding-v4"/,
  );
  assert.doesNotMatch(html, /data-filter="all"/);
});

test("connection names, model values, and JSON parameters cannot inject HTML", () => {
  const config = fixture();
  const maliciousName = '<img src=x onerror="alert(1)">';
  const maliciousModel = 'model" autofocus onfocus="alert(2)';
  config.models[2].name = maliciousName;
  config.models[2].model = maliciousModel;
  config.models[2].parameters = {
    note: "</textarea><script>alert(3)</script>",
  };
  const html = renderModels(appFor(config));
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
  assert.ok(html.includes("model&quot; autofocus onfocus=&quot;alert(2)"));
  assert.ok(
    html.includes("&lt;/textarea&gt;&lt;script&gt;alert(3)&lt;/script&gt;"),
  );
  assert.ok(!html.includes(maliciousName));
  assert.ok(!html.includes(maliciousModel));
  assert.doesNotMatch(html, /<script>|<img\b|<\/textarea><script>/);
});

test("the repair dialog escapes legacy names and backend diagnostic text", () => {
  const config = fixture();
  config.models.push({
    ...config.models[2],
    id: "broken",
    name: '<img src=x onerror="alert(1)">',
    configuration_error: '<script>alert("diagnostic")</script>',
  });
  const app = appFor(config);
  let showIssues!: () => void;
  let body = "";
  app.content = {
    querySelectorAll: () => [],
    querySelector: (selector: string) =>
      selector === "[data-issues]"
        ? {
            addEventListener: (_event: string, callback: () => void) => {
              showIssues = callback;
            },
          }
        : null,
  };
  app.dialog = (_title: string, html: string) => {
    body = html;
  };
  const originalDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    "document",
  );
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { querySelectorAll: () => [] },
  });
  try {
    bindModels(app);
    showIssues();
    assert.match(body, /data-repair="broken"/);
    assert.ok(body.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
    assert.ok(
      body.includes(
        "&lt;script&gt;alert(&quot;diagnostic&quot;)&lt;/script&gt;",
      ),
    );
    assert.doesNotMatch(body, /<script>|<img\b/);
  } finally {
    if (originalDocument)
      Object.defineProperty(globalThis, "document", originalDocument);
    else Reflect.deleteProperty(globalThis, "document");
  }
});

async function settingsController(app: any, api: (path: string, next?: any) => Promise<unknown>) {
  const { renderOverviewSummary, syncBindingEditors } = await import(new URL("../core/ui/views.js", import.meta.url).href);
  const { bindPluginHibernation } = await import(new URL("../core/ui/plugin-hibernation.js", import.meta.url).href);
  const source = await readFile(new URL("../core/ui/app.js", import.meta.url), "utf8");
  const controller = source.slice(source.indexOf("class ConsoleApp {"), source.indexOf("const app = new ConsoleApp();"));
  const notices: string[] = [];
  const prototype = runInNewContext(controller + "\nConsoleApp.prototype", {
    api, renderOverviewSummary, syncBindingEditors, bindPluginHibernation,
    $: () => ({ open: false }), refreshBindingSession: (ui: any) => ui.refreshSessionList(),
  });
  Object.setPrototypeOf(app, prototype);
  app.authenticated = true;
  app.toast = (message: string) => notices.push(message);
  return notices;
}

const pluginSettings: [string, object][] = [
  ["/api/plugin-runtime", { scanConcurrency: 3 }],
  ["/api/plugin-runtime", { callTimeoutMs: 410000 }],
  ["/api/plugin-runtime", { overrides: { sample: 4300 }, reload: true }],
  ["/api/plugin-hibernation", { enabled: true, idleMinutes: 5 }],
];
for (const [path, patch] of pluginSettings) test(`本窗口保存插件设置 ${Object.keys(patch)[0]} 后首次保存模型沿用新版本，保留草稿`, async () => {
  const app = appFor(fixture(), "chat"), before = app.state.config;
  const posts: any[] = [];
  await settingsController(app, async (url, input) => {
    if (url === "/api/status") return {};
    posts.push([url, input]);
    if (url === path) return { ...patch, revision: "plugin-saved" };
    return { ...input, revision: "model-saved" };
  });
  await withFormData(async () => {
    const { form, draft } = formHarness(app);
    form.values.set("providerName", "海鸥");
    form.values.set("api_key", "synthetic-key");
    form.oninput();
    app.state.page = "plugins";
    const persona = { configRevision: before.revision, revision: "prompt-v1", prompt: "未保存正文" };
    app.state.personaDrafts = { bird: persona, new: { configRevision: "stale" } };
    app.state.personaLoading = { id: "fox", configRevision: before.revision };
    const input = { revision: before.revision, ...patch };
    await app.savePluginSettings(path, input);
    assert.deepEqual(posts.slice(), [[path, input]]);
    assert.equal(before.revision, "revision-one");
    assert.equal(app.state.config.revision, "plugin-saved");
    assert.deepEqual(persona, { configRevision: "plugin-saved", revision: "prompt-v1", prompt: "未保存正文" });
    assert.equal(app.state.personaLoading.configRevision, "plugin-saved");
    assert.equal(app.state.personaDrafts.new.configRevision, "stale");
    app.state.page = "models";
    const reopened = formHarness(app);
    assert.equal(reopened.draft, draft);
    assert.equal(draft.dirty, true);
    await reopened.form.onsubmit({ preventDefault() {} });
    assert.equal(posts.length, 2);
    assert.equal(posts[1][0], "/api/model-config");
    assert.equal(posts[1][1].revision, "plugin-saved");
    assert.equal(posts[1][1].providers[0].name, "海鸥");
    assert.equal(posts[1][1].providers[0].api_key, "synthetic-key");
    assert.equal(app.state.modelDraft, null);
  });
});

test("保存并发设置后同页打开休眠，使用新快照且只提交一次", async t => {
  const app = appFor();
  const button: any = {}, posts: string[] = [];
  app.state.page = "plugins";
  app.state.status = { plugins: [] };
  app.content = {
    querySelector: (key: string) => key === "#plugin-hibernation-open" ? button : null,
    querySelectorAll: () => [], ownerDocument: { getElementById: () => ({}) },
  };
  app.dialog = (_title: string, _body: string, submit: Function) => { app.submit = submit; };
  let revision = app.state.config.revision;
  const snapshot = () => ({ revision, plugins: [], alwaysOn: [], idleMinutes: 5 });
  const reads: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    reads.push(url);
    return Response.json(snapshot());
  });
  await settingsController(app, async (url, input) => {
    posts.push(input.revision);
    revision = url === "/api/plugin-runtime" ? "after-scan" : "after-sleep";
    return snapshot();
  });
  const { bindPluginHibernation } = await import(new URL("../core/ui/plugin-hibernation.js", import.meta.url).href);
  await bindPluginHibernation(app);
  await app.savePluginSettings("/api/plugin-runtime", { revision, scanConcurrency: 3 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(button.disabled, false);
  button.onclick();
  const form = new FormData();
  form.set("idleMinutes", "12");
  await app.submit(form);
  assert.deepEqual(posts, ["revision-one", "after-scan"]);
  assert.deepEqual(reads, ["/api/plugin-hibernation", "/api/plugin-hibernation"]);
  assert.equal(app.state.config.revision, "after-sleep");
});

test("插件弹窗已读到外部修改，只更新完整配置，旧模型和人格草稿不能绕过冲突", async () => {
  const app = appFor(fixture(), "chat");
  const latest = { ...fixture(), revision: "plugin-saved" };
  latest.providers[0].name = "另一窗口";
  const calls: string[] = [];
  await settingsController(app, async (path, input) => {
    calls.push(path);
    if (path === "/api/plugin-runtime") return { revision: latest.revision };
    if (!input) return latest;
    calls.push(input.revision);
    throw Error("配置已被其他窗口修改");
  });
  await withFormData(async () => {
    const { form } = formHarness(app);
    form.values.set("providerName", "我的草稿");
    form.oninput();
    app.state.page = "plugins";
    app.state.personaDrafts = { bird: { configRevision: "revision-one" } };
    await app.savePluginSettings("/api/plugin-runtime", { revision: "other-window", scanConcurrency: 3 });
    assert.equal(app.state.config.providers[0].name, "另一窗口");
    assert.equal(app.state.personaDrafts.bird.configRevision, "revision-one");
    app.state.page = "models";
    assert.match(renderModels(app), /data-model-revision-warning/);
    const editor = formHarness(app);
    await editor.form.onsubmit({ preventDefault() {} });
    assert.deepEqual(calls, ["/api/plugin-runtime", "/api/model-config", "/api/model-config", "revision-one"]);
    assert.match(editor.node("#connection-error").textContent, /其他窗口/);
    assert.equal(app.state.modelDraft.providerName, "我的草稿");
  });
});

test("插件设置回执和配置读取乱序，迟到的读取不能回退版本，补读失败也不重发", async () => {
  const app = appFor(), before = app.state.config;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const calls: string[] = [];
  const notices = await settingsController(app, async (path, input) => {
    if (path === "/api/status") return {};
    calls.push(path);
    if (input) return { revision: "saved" };
    if (calls.length > 1) throw Error("模拟读取失败");
    await pending;
    return before;
  });
  app.syncSession = async () => {};
  const reading = app.load();
  await app.savePluginSettings("/api/plugin-runtime", { revision: before.revision, scanConcurrency: 3 });
  release();
  await reading;
  assert.equal(app.state.config.revision, "saved");
  const saving = app.savePluginSettings("/api/plugin-runtime", { revision: "saved", scanConcurrency: 3 });
  const newer = { ...before, revision: "another-window" };
  app.state.config = newer;
  await saving;
  assert.equal(app.state.config, newer);
  assert.deepEqual(calls, ["/api/model-config", "/api/plugin-runtime", "/api/plugin-runtime", "/api/model-config"]);
  assert.match(notices[0], /已保存.*同步失败/);
});

test("模型保存成功后仅状态刷新失败，清理草稿并用新版本再次编辑", async () => {
  const app = appFor();
  app.state.page = "models";
  const calls: string[] = [];
  const notices = await settingsController(app, async (path: string, next: any) => {
    calls.push(next ? next.revision : path);
    if (path === "/api/status") throw Error("模拟状态读取失败");
    return { ...next, revision: "revision-two" };
  });
  await withFormData(async () => {
    const { form, node } = formHarness(app);
    form.values.set("model", "mountain");
    form.oninput();
    await form.onsubmit({ preventDefault() {} });
    assert.deepEqual(calls, ["revision-one", "/api/status"]);
    assert.match(notices[0], /配置已保存.*刷新状态失败/);
    assert.equal(node("#connection-error").textContent, "");
    assert.match(renderModels(app), /id="draft-state">已保存</);
    const second = formHarness(app);
    assert.equal(second.draft.model, "mountain");
    second.form.values.set("name", "新名字");
    second.form.oninput();
    await second.form.onsubmit({ preventDefault() {} });
    assert.deepEqual(calls, ["revision-one", "/api/status", "revision-two", "/api/status"]);
  });
});

for (const earlyEdit of [false, true]) test(
  "绑定保存中切到模型管理，" + (earlyEdit ? "保留回执前输入" : "回执后开始编辑") + "并保留最新对话绑定",
  async () => {
    const app = appFor(fixture(), "chat"), original = structuredClone(app.state.config);
    app.state.page = "bindings";
    const selected = { ...original, bindings: { ...original.bindings, chat: "shared-chat" } };
    const writes: any[] = [];
    let enteredStatus!: () => void, releaseStatus!: () => void;
    const refreshing = new Promise<void>(resolve => { enteredStatus = resolve; });
    const statusGate = new Promise<void>(resolve => { releaseStatus = resolve; });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await settingsController(app, async (path, input) => {
      if (path === "/api/status") {
        if (writes.length === 1) {
          enteredStatus();
          await statusGate;
        }
        return {};
      }
      writes.push(input);
      if (writes.length === 1) await gate;
      return { ...input, revision: "saved-" + writes.length };
    });
    await withFormData(async () => {
      const saving = app.saveConfig(selected, { bindingsOnly: true });
      app.state.page = "models";
      const editor = formHarness(app);
      app.render = () => assert.fail("保存回执不能打断正在输入的编辑器");
      Object.defineProperty(editor.node("#setting-use"), "checked", {
        set(value) { if (value) editor.form.values.set("use", "on"); else editor.form.values.delete("use"); },
      });
      const badge = { hidden: false };
      app.content.querySelectorAll = () => [{ dataset: { editModel: editor.draft.id }, querySelector: () => badge }];
      assert.equal(editor.draft.use, true);
      const edit = () => {
        editor.form.values.set("model", "edited-id");
        editor.form.oninput();
      };
      if (earlyEdit) edit();
      const diagnostics = new AbortController();
      editor.draft.cacheDiagnostics = { controller: diagnostics, report: { confirm_token: "old" } };
      release();
      await refreshing; // 状态请求尚未返回时，模型编辑器就应能使用刚确认的版本。
      assert.equal(editor.draft.revision, "saved-1");
      assert.equal(editor.form.values.has("use"), false);
      assert.equal(badge.hidden, true);
      assert.equal(editor.draft.dirty, earlyEdit);
      assert.equal(editor.draft.cacheDiagnostics, undefined);
      assert.equal(diagnostics.signal.aborted, true);
      assert.doesNotMatch(editor.node(".model-cache").innerHTML, /确认费用并运行对照测试/);
      app.render = () => {};
      if (!earlyEdit) edit();
      assert.equal(editor.form.values.get("model"), "edited-id");
      assert.equal(editor.draft.dirty, true);
      assert.equal(writes.length, 1);
      await editor.form.onsubmit({ preventDefault() {} });
      assert.equal(writes.length, 2);
      assert.equal(writes[1].revision, "saved-1");
      assert.equal(writes[1].models[0].model, "edited-id");
      assert.equal(writes[1].bindings.chat, "shared-chat");
      releaseStatus();
      await saving;
      assert.equal(app.state.config.revision, "saved-2");
    });
  },
);

for (const isNew of [false, true]) test(
  "迟到的绑定回执不覆盖主动勾选的" + (isNew ? "新建模型" : "已有模型") + "，手动保存才生效",
  async () => {
    const app = appFor(fixture(), "chat");
    const writes: any[] = [];
    await settingsController(app, async (path, input) => {
      if (path === "/api/status") return {};
      writes.push(input);
      return { ...input, revision: "saved-" + writes.length };
    });
    app.state.page = "bindings";
    const next = structuredClone(app.state.config);
    next.bindings.embedding = "shared-embedding";
    const saving = app.saveConfig(next, { bindingsOnly: true });
    app.state.page = "models";
    app.state.modelSelection = "shared-chat";
    if (isNew) {
      renderModels(app);
      Object.assign(app.state.modelDraft, { id: "fresh-chat", providerId: "fresh", isNew, dirty: true });
    }
    await withFormData(async () => {
      const { draft, node, form } = formHarness(app);
      assert.equal(draft.use, false);
      form.values.set("use", "on");
      form.oninput();
      await saving;
      assert.equal(draft.use, true);
      assert.equal(node("#setting-use").checked, true);
      assert.equal(writes.length, 1);
      assert.equal(app.state.config.bindings.chat, "deepseek-chat");
      await form.onsubmit({ preventDefault() {} });
      assert.equal(writes.length, 2);
      assert.equal(writes[1].revision, "saved-1");
      assert.equal(writes[1].bindings.chat, draft.id);
      assert.equal(writes[1].bindings.embedding, "shared-embedding");
      assert.equal(writes[1].models.length, isNew ? 5 : 4);
    });
  },
);

test("保存使用配置只推进同版本人格草稿，保留正文版本、输入和其他窗口的冲突", async () => {
  const app = appFor(fixture(), "chat");
  const before = app.state.config;
  before.personas = [{ id: "a", name: "甲" }, { id: "b", name: "乙" }];
  before.activePersona = "a";
  const draft = { name: "甲", model: "", configRevision: before.revision, revision: "file-a", prompt: "还没写完", dirty: true };
  app.state.personaDrafts = { a: draft, b: { ...draft, configRevision: "stale" } };
  await settingsController(app, async (_path, input) =>
    input ? { ...input, revision: input.revision === before.revision ? "confirmed" : "other-save" } : {});
  const next = structuredClone(before);
  next.activePersona = "b";
  await app.saveConfig(next, { bindingsOnly: true });
  assert.equal(draft.configRevision, "confirmed");
  assert.equal(draft.revision, "file-a");
  assert.equal(draft.prompt, "还没写完");
  assert.equal(app.state.personaDrafts.b.configRevision, "stale");
  await app.saveConfig({ ...next, revision: "confirmed" });
  assert.equal(app.state.config.revision, "other-save");
  assert.equal(draft.configRevision, "confirmed");
});

for (const alsoBind of [false, true]) test(
  "渠道思考开关保存后" + (alsoBind ? "再更换绑定" : "直接返回") + "，模型草稿可继续保存",
  async t => {
    const { bindBindings } = await import(new URL("../core/ui/views.js", import.meta.url).href);
    const app = appFor(fixture(), "chat");
    const original = app.state.config;
    const toggle: any = { checked: true };
    const nodes: Record<string, any> = {
      "#channel-reasoning": toggle, "#channel-reasoning-error": {},
      "#bindings-form": { querySelector: () => ({}) },
    };
    const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, "document", previous);
      else Reflect.deleteProperty(globalThis, "document");
    });
    Object.defineProperty(globalThis, "document", { configurable: true, value: { querySelector: (s: string) => nodes[s] } });
    t.mock.method(globalThis, "fetch", async (url: string, opts: RequestInit) => {
      assert.equal(url, "/api/config/channel-reasoning");
      assert.deepEqual(JSON.parse(String(opts.body)), { revision: original.revision, enabled: true });
      return Response.json({ ...original, revision: "toggle", channelReasoningVisible: true });
    });
    const writes: any[] = [];
    await settingsController(app, async (_path, input) => {
      if (!input) return {};
      writes.push(input);
      return { ...input, revision: "saved-" + writes.length };
    });
    await withFormData(async () => {
      const { form, draft } = formHarness(app);
      form.values.set("parametersText", '{"temperature":0.82}');
      form.oninput();
      app.state.page = "bindings";
      bindBindings(app);
      await toggle.onchange();
      assert.equal(app.state.config.channelReasoningVisible, true);
      assert.equal(draft.revision, "toggle");
      assert.equal(writes.length, 0);
      if (alsoBind) {
        const next = app.configDraft();
        next.bindings.chat = "shared-chat";
        await app.saveConfig(next, { bindingsOnly: true });
      }
      app.state.page = "models";
      const editor = formHarness(app);
      assert.equal(editor.draft, draft);
      assert.equal(draft.parametersText, '{"temperature":0.82}');
      await editor.form.onsubmit({ preventDefault() {} });
      const saved = writes.at(-1);
      assert.equal(saved.revision, alsoBind ? "saved-1" : "toggle");
      assert.equal(saved.bindings.chat, alsoBind ? "shared-chat" : "deepseek-chat");
      assert.equal(saved.models[0].parameters.temperature, 0.82);
      assert.equal(saved.channelReasoningVisible, true);
    });
  },
);

test("开关回执晚于手动刷新，只撤销本次保存的版本提示，不打断模型输入", async () => {
  const { syncBindingEditors } = await import(new URL("../core/ui/views.js", import.meta.url).href);
  for (const elsewhere of [false, true]) {
    const app = appFor(fixture(), "chat");
    app.state.page = "models";
    const before = app.state.config, { draft } = formHarness(app);
    Object.assign(draft, { dirty: true, repair: true, model: "草稿" });
    app.state.config = { ...before, revision: elsewhere ? "other" : "toggle", channelReasoningVisible: true };
    const html = renderModels(app);
    assert.match(html, /data-model-revision-warning/);
    assert.match(html, /旧记录已保留/);
    const query = app.content.querySelector;
    let removed = false;
    app.content.querySelector = (key: string) => key === "[data-model-revision-warning]"
      ? { remove() { removed = true; } } : query(key);
    app.render = () => assert.fail("刷新已呈现版本提示，迟到的回执不应重绘编辑器");
    syncBindingEditors(app, before, "toggle");
    assert.equal(removed, !elsewhere);
    assert.equal(draft.revision, elsewhere ? before.revision : "toggle");
    assert.equal(draft.model, "草稿");
    assert.match(renderModels(app), /旧记录已保留/);
  }
});

test("另一窗口已经修改配置时，迟到的绑定回执不能给旧模型草稿换上新版本", async () => {
  const app = appFor(fixture(), "chat"), original = structuredClone(app.state.config);
  const elsewhere = { ...original, revision: "other-window" };
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const writes: any[] = [];
  await settingsController(app, async (path, input) => {
    if (path === "/api/status") return {};
    if (!input) return elsewhere;
    writes.push(input);
    if (writes.length > 1) throw Error("其他窗口已修改");
    await gate;
    return { ...input, revision: "saved" };
  });
  await withFormData(async () => {
    const saving = app.saveConfig(original, { bindingsOnly: true });
    app.state.page = "models";
    let editor = formHarness(app);
    app.render = () => { editor = formHarness(app); };
    editor.form.values.set("model", "unsaved-draft");
    editor.form.oninput();
    app.state.config = elsewhere;
    release();
    await saving;
    assert.equal(app.state.config.revision, "other-window");
    assert.equal(editor.draft.revision, "revision-one");
    await editor.form.onsubmit({ preventDefault() {} });
    assert.equal(writes[1].revision, "revision-one");
    assert.match(editor.node("#connection-error").textContent, /其他窗口/);
    assert.equal(editor.draft.model, "unsaved-draft");
  });
});

test("旧宿主回执缺少识图字段时提示刷新，不把识图选择误报为保存成功", async () => {
  for (const vision of ["shared-chat", null]) {
    const app = appFor();
    app.state.config.bindings.vision = "previous";
    const next = structuredClone(app.state.config);
    next.bindings.vision = vision;
    const saved = structuredClone(next);
    delete saved.bindings.vision;
    saved.revision = "older-host";
    const notices = await settingsController(app, async () => saved);
    app.refreshStatus = async () => {};
    await app.saveConfig(next, { bindingsOnly: true });
    assert.equal(app.state.config.revision, "older-host");
    assert.equal(notices.length, 1);
    assert.match(notices[0], /识图选择未保存.*刷新/);
  }
});

test("绑定回执到达时概览只更新摘要，保留下方正在编辑的设置", async () => {
  const app = appFor(fixture(), "chat");
  const status = { persona: "one", memory: { files: 0, bytes: 0 }, plugins: [] };
  app.state.status = status;
  app.state.page = "bindings";
  const next = { ...app.state.config, activePersona: "two", personas: [{ id: "two", name: "小河", model: "shared-chat" }] };
  await settingsController(app, async (_path, input) => input ? { ...input, revision: "saved" } : status);
  const summary = { innerHTML: "" };
  app.content = { querySelector: (key: string) => key === "[data-overview-summary]" ? summary : null };
  app.render = () => assert.fail("不能重绘概览中的其他表单");
  const saving = app.saveConfig(next, { bindingsOnly: true });
  app.state.page = "overview";
  await saving;
  assert.match(summary.innerHTML, /小河/);
  assert.match(summary.innerHTML, /共享服务对话/);
});

test("旧读取晚于使用配置保存结束，不能覆盖已确认的人格或版本", async () => {
  const app = appFor();
  const original = { ...fixture(), activePersona: "one" };
  const saved = { ...original, revision: "revision-two", activePersona: "two", personas: [{ id: "two", name: "小河" }] };
  app.state.config = original;
  app.state.status = { persona: "one" };
  let statusReads = 0;
  let release!: () => void;
  const previous = new Promise<void>(resolve => { release = resolve; });
  await settingsController(app, async (path, next) => {
    if (path === "/api/status") {
      if (++statusReads === 1) throw Error("模拟状态读取失败");
      return { persona: "one" };
    }
    if (next) return saved;
    await previous;
    return structuredClone(original);
  });
  app.syncSession = async () => {};
  const pending = app.load();
  await app.saveConfig({ revision: original.revision, activePersona: "two" });
  release();
  await pending;
  assert.equal(app.state.config.revision, saved.revision);
  assert.equal(app.state.status.persona, "two");
  assert.equal(app.state.status.personaName, "小河");
});

test("模型写入失败保留当前草稿，切页重绘后仍能看到原因并重试", async () => {
  const app = appFor();
  app.state.page = "models";
  let reject!: (error: Error) => void;
  const notices = await settingsController(app, () => new Promise((_, fail) => { reject = fail; }));
  await withFormData(async () => {
    const { form } = formHarness(app);
    form.values.set("model", "未保存");
    form.oninput();
    const saving = form.onsubmit({ preventDefault() {} });
    const current = formHarness(app);
    assert.equal(current.form.inert, true);
    reject(Error("配置已被其他窗口修改"));
    await saving;
    assert.deepEqual(notices, []);
    assert.equal(current.form.inert, false);
    assert.equal(current.node("#connection-save").disabled, false);
    assert.match(current.node("#connection-error").textContent, /其他窗口修改/);
    assert.equal(app.state.modelDraft.dirty, true);
    assert.equal(app.state.modelDraft.model, "未保存");
    assert.equal(app.state.config.revision, "revision-one");
  });
});

test("会话列表返回前开始编辑使用配置，只更新会话，不重置选择", async () => {
  const app = appFor();
  app.state.page = "bindings";
  await settingsController(app, async (path: string) => path === "/api/status" ? {} : fixture());
  const calls: string[] = [];
  let release!: () => void, entered!: () => void;
  const loading = new Promise<void>(resolve => { entered = resolve; });
  app.syncSession = () => new Promise<void>(resolve => { release = resolve; entered(); });
  app.render = () => calls.push("render");
  app.refreshSessionList = () => calls.push("session");
  const sync = app.syncView();
  await loading;
  app.bindingsDirty = true;
  release();
  await sync;
  assert.deepEqual(calls, ["session"]);
  app.bindingsDirty = false;
  app.syncSession = async () => {};
  await app.syncView();
  assert.deepEqual(calls, ["session", "render"]);
});

test("a refreshed snapshot replaces a clean editor with the latest model and revision", () => {
  const app = appFor();
  renderModels(app);
  assert.equal(app.state.modelDraft.model, "shared-embedding");
  const refreshed = structuredClone(app.state.config);
  refreshed.revision = "revision-two";
  refreshed.models[2].model = "updated-embedding";
  refreshed.bindings.embedding = "shared-embedding";
  app.state.config = refreshed;
  const html = renderModels(app);
  assert.match(html, /name="model" value="updated-embedding"/);
  assert.equal(app.state.modelDraft.revision, "revision-two");
  assert.equal(app.state.modelDraft.use, true);
});

test("saving an embedding edit preserves sibling chat models and their selection", async () => {
  const app = appFor();
  const before = structuredClone(app.state.config);
  const { form } = formHarness(app);
  form.values.set("name", "更新后的向量配置");
  form.values.set("model", "new-embedding-model");
  let saved: any;
  app.saveConfig = async (value: any) => {
    saved = value;
  };
  await withFormData(async () => {
    form.oninput();
    await form.onsubmit({ preventDefault() {} });
  });
  assert.ok(saved);
  assert.deepEqual(
    saved.models.filter((m: any) => m.type === "chat"),
    before.models.filter((m: any) => m.type === "chat"),
  );
  assert.deepEqual(
    saved.models.find((m: any) => m.id === "text-embedding-v4"),
    before.models[3],
  );
  assert.equal(
    saved.models.find((m: any) => m.id === "shared-embedding").model,
    "new-embedding-model",
  );
  assert.deepEqual(saved.bindings, before.bindings);
  assert.deepEqual(
    saved.providers.filter((p: any) => p.id !== "shared"),
    before.providers.filter((p: any) => p.id !== "shared"),
  );
  const connection = saved.providers.find((p: any) => p.id === "shared");
  assert.equal(
    connection.api_key,
    "",
    "an empty submitted key asks the backend to preserve the saved secret",
  );
  assert.equal(connection.clear_key, false);
  assert.deepEqual(
    app.state.config,
    before,
    "the handler must not mutate the current snapshot in place",
  );
});

test("detecting draft dimensions sends unsaved values without saving or mutating live configuration", async (t) => {
  const app = appFor();
  const before = structuredClone(app.state.config);
  const { form, draft, node } = formHarness(app);
  form.values.set("model", "draft-embedding-model");
  form.values.set("base_url", "https://draft.example/v1");
  form.values.set("api_key", "synthetic-draft-secret");
  form.values.set("timeout_seconds", "45");
  let saves = 0;
  app.saveConfig = async () => {
    saves++;
  };
  const requests: any[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (path: string, init: RequestInit) => {
      requests.push({ path, body: JSON.parse(String(init.body)) });
      return Response.json({
        dimensions: 768,
        latency_ms: 1,
        message: "嵌入接口可用",
      });
    },
  );
  await withFormData(async () => {
    form.oninput();
    await node("[data-detect]").onclick();
  });
  assert.equal(saves, 0);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].path, "/api/model-config/probe");
  assert.equal(requests[0].body.model.model, "draft-embedding-model");
  assert.equal(requests[0].body.provider.base_url, "https://draft.example/v1");
  assert.equal(requests[0].body.provider.api_key, "synthetic-draft-secret");
  assert.equal(requests[0].body.provider.timeout_seconds, 45);
  assert.equal(requests[0].body.detectDimensions, true);
  assert.equal(draft.dimensions, "768");
  assert.equal(draft.dirty, true);
  assert.equal(form.elements.dimensions.value, "768");
  assert.deepEqual(app.state.config, before);
});

test("late dimension detection cannot replace dimensions after the user edits the draft", async (t) => {
  const app = appFor();
  const { form, draft, node } = formHarness(app);
  let complete!: (response: Response) => void;
  t.mock.method(
    globalThis,
    "fetch",
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
  );
  await withFormData(async () => {
    const pending = node("[data-detect]").onclick();
    form.values.set("model", "a-different-embedding-model");
    form.values.set("dimensions", "1536");
    form.oninput();
    complete(
      Response.json({
        dimensions: 768,
        latency_ms: 1,
        message: "旧模型检测结果",
      }),
    );
    await pending;
  });
  assert.equal(draft.model, "a-different-embedding-model");
  assert.equal(draft.dimensions, "1536");
  assert.doesNotMatch(
    node("#connection-result").textContent,
    /旧模型检测结果|768/,
  );
});

test("renaming a model on a disabled legacy connection does not restart that connection", async () => {
  const config = fixture();
  config.providers[1].enabled = false;
  const app = appFor(config);
  const { form, draft } = formHarness(app);
  assert.equal(draft.enabled, false);
  form.values.set("name", "停用中的向量配置");
  let saved: any;
  app.saveConfig = async (value: any) => {
    saved = value;
  };
  await withFormData(async () => {
    form.oninput();
    await form.onsubmit({ preventDefault() {} });
  });
  assert.equal(
    saved.providers.find((p: any) => p.id === "shared").enabled,
    false,
  );
  assert.equal(
    saved.models.find((m: any) => m.id === "shared-embedding").enabled,
    false,
  );
  assert.deepEqual(
    saved.models.find((m: any) => m.id === "shared-chat"),
    config.models[1],
  );
  assert.deepEqual(saved.bindings, config.bindings);
});

test("explicitly enabling one model on a disabled connection keeps its siblings effectively disabled", async () => {
  const config = fixture();
  config.providers[1].enabled = false;
  const app = appFor(config);
  const { form } = formHarness(app);
  form.values.set("enabled", "on");
  let saved: any;
  app.saveConfig = async (value: any) => {
    saved = value;
  };
  await withFormData(async () => {
    form.oninput();
    await form.onsubmit({ preventDefault() {} });
  });
  assert.equal(
    saved.providers.find((p: any) => p.id === "shared").enabled,
    true,
  );
  assert.equal(
    saved.models.find((m: any) => m.id === "shared-embedding").enabled,
    true,
  );
  assert.deepEqual(
    saved.models.find((m: any) => m.id === "shared-chat"),
    { ...config.models[1], enabled: false },
  );
  assert.deepEqual(
    saved.models.find((m: any) => m.id === "deepseek-chat"),
    config.models[0],
  );
  assert.deepEqual(
    saved.models.find((m: any) => m.id === "text-embedding-v4"),
    config.models[3],
  );
  assert.deepEqual(saved.bindings, config.bindings);
});

// 控制台常通过 http://<局域网 IP>:9270 访问，那是非安全上下文：crypto.randomUUID 不存在，
// crypto.getRandomValues 仍在。下面复现该环境，确认 id 生成与模板卡片点击都不再依赖 randomUUID。
async function withCrypto(
  value: Record<string, unknown>,
  action: () => void | Promise<void>,
) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "crypto")!;
  Object.defineProperty(globalThis, "crypto", { configurable: true, value });
  try {
    await action();
  } finally {
    Object.defineProperty(globalThis, "crypto", original);
  }
}

function insecureRandom() {
  let seed = 1;
  return {
    getRandomValues<T extends Uint8Array>(bytes: T) {
      for (let index = 0; index < bytes.length; index++)
        bytes[index] = (seed = (seed * 33 + 7) % 256);
      return bytes;
    },
  };
}

test("uid 在没有 crypto.randomUUID 的非安全上下文里仍生成合法 id", async () => {
  const { uid } = await import(new URL("../core/ui/api.js", import.meta.url).href);
  assert.match(uid("model"), /^model_[0-9a-f]{12}$/);
  assert.notEqual(uid("model"), uid("model"));
  await withCrypto(insecureRandom(), () => {
    assert.match(uid("provider"), /^provider_[0-9a-f]{12}$/);
    assert.notEqual(uid("provider"), uid("provider"));
  });
});

test("非安全上下文下点模板卡片仍写入草稿、关掉弹窗并重绘", async t => {
  const app = appFor(fixture(), "chat");
  const cards: any[] = [{ dataset: { template: "deepseek" } }];
  const addButton: any = { dataset: {} };
  let closed = 0;
  let rendered = 0;
  let dialogTitle = "";
  app.content = {
    querySelectorAll: (selector: string) =>
      selector === "[data-add]" ? [addButton] : [],
    querySelector: () => null,
  };
  app.dialog = (title: string) => {
    dialogTitle = title;
  };
  app.closeDialog = () => {
    closed++;
  };
  app.render = () => {
    rendered++;
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      querySelectorAll: (selector: string) =>
        selector === "[data-template]" ? cards : [],
      getElementById: () => null,
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  });
  await withCrypto(insecureRandom(), () => {
    bindModels(app);
    addButton.onclick();
    assert.match(dialogTitle, /新增对话配置/);
    assert.ok(cards[0].onclick, "模板卡片必须挂上点击处理");
    cards[0].onclick();
    assert.ok(app.state.modelDraft, "点卡片后必须写入草稿");
    assert.match(app.state.modelDraft.id, /^model_[0-9a-f]{12}$/);
    assert.match(app.state.modelDraft.providerId, /^provider_[0-9a-f]{12}$/);
    assert.equal(app.state.modelDraft.template, "deepseek");
  });
  assert.equal(closed, 1);
  assert.equal(rendered, 1);
});

