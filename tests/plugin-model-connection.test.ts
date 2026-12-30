import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { MODEL_TYPES, ModelConfig, resolveModel } from "../core/model-config.ts";
import { pluginServices } from "../core/plugin-services.ts";
import { LLM } from "../core/llm.ts";
import type { ModelsAPI } from "../core/model-connection.ts";

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), "whale-plugin-model-connection-"));
  assert.equal(dirname(resolve(root)), resolve(tmpdir()));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  await mkdir(join(root, "config"));
  const file = join(root, "config/config.json");
  const config: any = {
    providers: [{ id: "cloud", name: "测试连接", protocol: "openai-compatible", base_url: "https://models.example/v1",
      api_key: "synthetic-plugin-model-key", enabled: true, proxy_url: "http://127.0.0.1:7890", timeout_seconds: 75 }],
    models: MODEL_TYPES.map((type) => ({ id: type + "-config", name: type + " 配置", model: "vendor-" + type, type,
      provider: "cloud", enabled: true, parameters: { options: { nested: [1, "value"] } },
      dimensions: type === "embedding" ? 1024 : null, context_window: type === "chat" ? 128000 : null })),
    model_bindings: { chat: "chat-config" }, personas: { a: { name: "A", model: null } }, channels: { web: { persona: "a" } },
  };
  const logger: any = { secrets: [], info() {}, warn() {}, error() {} };
  await writeFile(file, JSON.stringify(config));
  const manager = new ModelConfig(root, config, logger);
  const models = pluginServices(config, manager, {} as any, {}).models;
  const input = () => {
    const snapshot = manager.snapshot();
    return { revision: snapshot.revision, providers: snapshot.providers, models: snapshot.models,
      bindings: snapshot.bindings, personaModels: { a: null } };
  };
  const edit = async (mutate: (value: any) => void) => {
    const disk = JSON.parse(await readFile(file, "utf8")); mutate(disk); await writeFile(file, JSON.stringify(disk));
  };
  return { file, config, manager, models, logger, edit, input };
}

test("plugins can explicitly resolve every configured model type without executing its business API", async (t) => {
  const f = await fixture(t);
  assert.equal(f.models.list().length, MODEL_TYPES.length);
  for (const type of MODEL_TYPES) {
    const connection = f.models.connection(type + "-config");
    assert.equal(connection.id, type + "-config");
    assert.equal(connection.type, type);
    assert.equal(connection.model, "vendor-" + type);
    assert.equal(connection.provider_id, "cloud");
    assert.equal(connection.provider_name, "测试连接");
    assert.equal(connection.base_url, "https://models.example/v1");
    assert.equal(connection.api_key, "synthetic-plugin-model-key");
    assert.equal(connection.timeout_seconds, 75);
    assert.equal(connection.proxy_url, "http://127.0.0.1:7890");
    assert.equal(connection.context_window, type === "chat" ? 128000 : null);
    assert.equal(connection.dimensions, type === "embedding" ? 1024 : null);
    assert.equal(f.models.list(type)[0].callable, type === "chat");
  }
});

test("public metadata and browser snapshots never expose the backend credential connection", async (t) => {
  const f = await fixture(t);
  for (const value of [f.models.list(), f.manager.snapshot()]) {
    assert.doesNotMatch(JSON.stringify(value), /synthetic-plugin-model-key/);
    assert.doesNotMatch(JSON.stringify(value), /"api_key"/);
  }
  assert.doesNotMatch(JSON.stringify(f.models.list()), /models\.example|7890/);
  assert.deepEqual(Object.keys(f.models.connection("chat-config")).sort(), [
    "id", "name", "model", "type", "provider_id", "provider_name", "protocol", "base_url", "api_key",
    "timeout_seconds", "proxy_url", "parameters", "dimensions", "context_window",
  ].sort());
});

test("each connection is a deep independent snapshot and external edits are observed on the next read", async (t) => {
  const f = await fixture(t), connection: any = f.models.connection("chat-config");
  connection.parameters.options.nested.push("mutated"); connection.api_key = "overwritten";
  connection.base_url = "https://unrelated.example";
  assert.deepEqual(f.models.connection("chat-config").parameters, { options: { nested: [1, "value"] } });
  assert.equal(f.models.connection("chat-config").api_key, "synthetic-plugin-model-key");
  await f.edit((disk) => { disk.providers[0].api_key = "changed-key"; disk.providers[0].timeout_seconds = 40; });
  assert.equal(f.models.connection("chat-config").api_key, "changed-key");
  assert.equal(f.models.connection("chat-config").timeout_seconds, 40);
  assert.ok(f.logger.secrets.includes("changed-key"));
});

test("resolution never chooses a default or accepts a provider's bare model name", async (t) => {
  const f = await fixture(t);
  for (const id of [undefined, null, "", "vendor-chat", "cloud", "missing", "../chat-config"])
    assert.throws(() => f.models.connection(id as any), /模型配置|模型引用/);
  assert.equal(f.config.model_bindings.chat, "chat-config");
});

test("disabled models, missing providers and invalid connection fields are rejected", async (t) => {
  const f = await fixture(t);
  await f.edit((disk) => { disk.models[0].enabled = false; });
  assert.throws(() => f.models.connection("chat-config"), /停用/);
  await f.edit((disk) => { disk.models[0].enabled = true; disk.providers[0].enabled = false; });
  assert.throws(() => f.models.connection("chat-config"), /停用/);
  await f.edit((disk) => { disk.providers[0].enabled = true; disk.models[0].provider = "absent"; });
  assert.throws(() => f.models.connection("chat-config"), /不存在/);
  await f.edit((disk) => { disk.models[0].provider = "cloud"; disk.providers[0].base_url = "file:///private"; });
  assert.throws(() => f.models.connection("chat-config"), /HTTP/);
  await f.edit((disk) => { disk.providers[0].base_url = "https://models.example/v1"; disk.providers[0].timeout_seconds = 0; });
  assert.throws(() => f.models.connection("chat-config"), /超时/);
});

test("credential-free local connections work and switching protocol cannot silently keep an old key", async (t) => {
  const f = await fixture(t);
  const value = f.input();
  value.providers[0].protocol = "local-native";
  value.providers[0].clear_key = true;
  value.providers[0].base_url = "http://127.0.0.1:15000/api";
  value.bindings.chat = null;
  await f.manager.save(value);
  assert.equal(f.models.connection("tts-config").api_key, "");
  assert.equal(f.models.connection("tts-config").base_url, "http://127.0.0.1:15000/api");
  assert.equal(f.manager.snapshot().providers[0].has_key, false);
});

test("known service/type mismatches remain invalid for connection access", async (t) => {
  const f = await fixture(t);
  await f.edit((disk) => { disk.providers[0].base_url = "https://api.deepseek.com/v1"; });
  assert.throws(() => f.models.connection("embedding-config"), /DeepSeek/);
  assert.equal(f.models.list().length, 1);
  await f.edit((disk) => { disk.providers[0].base_url = "https://dashscope.aliyuncs.com/api/v1"; disk.providers[0].protocol = "dashscope"; });
  assert.equal(f.models.connection("embedding-config").protocol, "dashscope");
  assert.throws(() => f.models.connection("chat-config"), /DashScope/);
});

test("custom protocol identifiers persist for plugins while core dialogue and probing refuse them", async (t) => {
  const f = await fixture(t), value = f.input();
  value.providers[0].protocol = "vendor-native-v2";
  value.providers[0].clear_key = true;
  value.bindings.chat = null;
  await f.manager.save(value);
  assert.equal(f.models.connection("image-config").protocol, "vendor-native-v2");
  assert.ok(f.models.list().every((model) => !model.callable));
  assert.throws(() => resolveModel(f.config, "chat-config"), /由插件调用/);
  const connection = f.models.connection("chat-config");
  await assert.rejects(new LLM(f.logger).chat({ provider: connection, messages: [] }), /由插件调用/);
  await assert.rejects(f.manager.testModel("chat-config"), /插件调用和测试/);
  await assert.rejects(f.manager.listModels("cloud"), /手动填写模型/);
  const binding = f.input(); binding.bindings.chat = "chat-config";
  await assert.rejects(f.manager.save(binding), /绑定的模型必须/);
});

test("protocol identifiers reject unsafe values and credential changes require an explicit choice", async (t) => {
  const f = await fixture(t);
  for (const protocol of ["", "HTTP", "native v2", "../../vendor", "x\nheader", "x".repeat(65)]) {
    const value = f.input(); value.providers[0].protocol = protocol;
    await assert.rejects(f.manager.save(value), /协议标识/);
  }
  const value = f.input(); value.providers[0].protocol = "native";
  await assert.rejects(f.manager.save(value), /重新输入密钥/);
});

test("all model configuration pages expose plugin protocol configuration without claiming executable features", async () => {
  const { templatesFor, renderModels } = await import(new URL("../core/ui/models.js", import.meta.url).href);
  for (const type of MODEL_TYPES) {
    assert.ok(templatesFor(type).some((template: any) => template.id === "plugin"));
    const state: any = { config: { providers: [], models: [], bindings: {}, personas: [], revision: "one" }, modelFilter: type };
    assert.match(renderModels({ state }), /data-add/);
    assert.equal(state.modelFilter, type);
  }
  const state: any = { modelFilter: "image", modelSelection: "image", config: {
    revision: "one", providers: [{ id: "p", name: "图像连接", protocol: "image-native", base_url: "https://image.example/api", enabled: true }],
    models: [{ id: "image", name: "图像模型", model: "paint", type: "image", provider: "p", enabled: true }], bindings: {}, personas: [],
  } };
  const html = renderModels({ state });
  assert.match(html, /name="protocol"[^>]*value="image-native"/);
  assert.match(html, /data-probe-draft disabled/);
  assert.match(html, /data-fetch-models disabled/);
  assert.doesNotMatch(html, /name="context_window"/);
});

test("plugin-only dialogue protocols are omitted from core routing and persona selectors", async () => {
  const { renderBindings } = await import(new URL("../core/ui/views.js", import.meta.url).href);
  const { renderPersonas } = await import(new URL("../core/ui/personas.js", import.meta.url).href);
  const { availableModels } = await import(new URL("../core/ui/api.js", import.meta.url).href);
  const model = { id: "native-chat", name: "插件原生模型", model: "native-chat", type: "chat", provider: "native", enabled: true };
  const config = { revision: "one", activePersona: "a", bindings: { chat: null },
    providers: [{ id: "native", name: "Native", protocol: "vendor-native", enabled: true }], models: [model], personas: [{ id: "a", name: "A", model: null }] };
  const app: any = { state: { config, personaDrafts: {}, personaSelection: "a", status: { persona: "a" } } };
  assert.equal(availableModels(config).length, 0);
  assert.doesNotMatch(renderBindings(app), /<option value="native-chat"/);
  assert.doesNotMatch(renderPersonas(app), /<option value="native-chat"/);
});

test("visionBinding() 返回全局「识图」用途当前绑定的对话模型；未绑、停用或类型/协议不符时返回 null", async (t) => {
  const f = await fixture(t);
  assert.equal(f.models.visionBinding(), null, "没绑识图时返回 null");
  await f.edit((disk) => { disk.model_bindings.vision = "chat-config"; });
  const bound: any = f.models.visionBinding();
  assert.equal(bound.id, "chat-config");
  assert.equal(bound.type, "chat");
  assert.equal(bound.callable, true);
  assert.equal(bound.context_window, 128000);
  assert.ok(!JSON.stringify(bound).includes("synthetic-plugin-model-key"));
  // 与对话共用同一条配置
  assert.equal(f.manager.snapshot().bindings.chat, "chat-config");
  await f.edit((disk) => { disk.models.find((m: any) => m.id === "chat-config").enabled = false; });
  assert.equal(f.models.visionBinding(), null, "模型停用");
  await f.edit((disk) => { disk.models.find((m: any) => m.id === "chat-config").enabled = true; disk.providers[0].enabled = false; });
  assert.equal(f.models.visionBinding(), null, "提供商停用");
  await f.edit((disk) => { disk.providers[0].enabled = true; disk.model_bindings.vision = "embedding-config"; });
  assert.equal(f.models.visionBinding(), null, "类型不符（只认对话模型）");
  await f.edit((disk) => { disk.model_bindings.vision = "chat-config"; disk.providers[0].protocol = "custom"; });
  assert.equal(f.models.visionBinding(), null, "协议不是 openai-compatible");
  await f.edit((disk) => { disk.providers[0].protocol = "openai-compatible"; disk.model_bindings.vision = null; });
  assert.equal(f.models.visionBinding(), null, "解除绑定");
});

test("旧插件仅实现 list 和 connection 时仍满足 ModelsAPI", async (t) => {
  const { models } = await fixture(t);
  const legacy: ModelsAPI = { list: models.list, connection: models.connection };
  assert.equal(legacy.visionBinding?.(), undefined);
  assert.equal(legacy.connection("chat-config").id, "chat-config");
});

test("识图查询仅校验绑定目标，失效时不返回旧绑定或其他模型", async (t) => {
  const f = await fixture(t);
  const selected = "second-chat";
  const bind = async (overrides: object) => f.edit((disk) => {
    const primary = disk.models.find((m: any) => m.id === "chat-config");
    disk.models = [primary, { ...primary, id: selected, ...overrides }];
    disk.model_bindings.vision = selected;
  });
  await bind({});
  assert.equal(f.models.visionBinding()?.id, selected);
  for (const invalid of [
    { model: "" }, { context_window: 0 }, { parameters: { context_window: 1024 } },
    { reasoning_compatibility: { mode: "unsupported" } },
  ]) {
    await bind(invalid);
    assert.equal(f.models.visionBinding(), null, JSON.stringify(invalid));
  }
  await f.edit((disk) => { disk.model_bindings.vision = "chat-config"; });
  assert.equal(f.models.visionBinding()?.id, "chat-config", "另一条配置的思考设置有误");
  await f.edit((disk) => { disk.providers[0].base_url = "invalid"; });
  assert.equal(f.models.visionBinding(), null);
  await bind({});
  await f.edit((disk) => { disk.providers[0].base_url = "https://models.example/v1"; });
  assert.equal(f.models.visionBinding()?.id, selected);
  await writeFile(f.file, "{", "utf8");
  assert.equal(f.models.visionBinding(), null, "配置无法读取时不能沿用上次绑定");
});

test("识图绑定的模型和提供商都必须唯一，重复项顺序和无关项不影响判定", async (t) => {
  const f = await fixture(t);
  const original = JSON.parse(await readFile(f.file, "utf8"));
  original.model_bindings.vision = "chat-config";
  for (const key of ["providers", "models"]) {
    const target = original[key].find((item: any) => item.id === (key === "models" ? "chat-config" : "cloud"));
    const duplicate = key === "models" ? { ...target, model: "other" }
      : { ...target, base_url: "https://other.example/v1" };
    for (const first of [true, false]) {
      const disk = structuredClone(original);
      if (first) disk[key].unshift(duplicate);
      else disk[key].push(duplicate);
      await writeFile(f.file, JSON.stringify(disk));
      assert.equal(f.models.visionBinding(), null, key);
      const explicit = f.models.connection("chat-config");
      const expected = first ? duplicate : target;
      assert.equal(key === "models" ? explicit.model : explicit.base_url,
        key === "models" ? expected.model : expected.base_url, "保留显式调用原有行为");
    }
    const other = { ...duplicate, id: "unrelated" };
    await writeFile(f.file, JSON.stringify({ ...original, [key]: [...original[key], other, other] }));
    assert.equal(f.models.visionBinding()?.id, "chat-config");
  }
});

test("识图跟随兼容旧连接省略 enabled，但拒绝显式非法值", async (t) => {
  const f = await fixture(t);
  await f.edit((disk) => {
    disk.model_bindings.vision = "chat-config";
    delete disk.providers[0].enabled;
  });
  assert.equal(f.models.visionBinding()?.id, "chat-config");
  for (const flag of ["false", 0, "true", 1, null, {}, []]) {
    await f.edit((disk) => { disk.providers[0].enabled = flag; });
    assert.equal(f.models.visionBinding(), null, JSON.stringify(flag));
    assert.equal(f.models.connection("chat-config").provider_id, "cloud");
  }
  await f.edit((disk) => {
    disk.providers[0].enabled = true;
    disk.providers.push({ ...disk.providers[0], id: "other", enabled: "false" });
  });
  assert.equal(f.models.visionBinding()?.id, "chat-config");
});
