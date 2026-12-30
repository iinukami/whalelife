import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { temporaryDirectory } from "./temporary-directory.ts";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { Logger } from "../core/logger.ts";
import { ModelConfig, resolveChatModel } from "../core/model-config.ts";
import { PersonaFiles } from "../core/persona-config.ts";

const { renderBindings, bindBindings } = await import(
  new URL("../core/ui/views.js", import.meta.url).href
);

async function fixture(activePersona = "whale") {
  const root = await temporaryDirectory("whale-bindings-");
  await mkdir(join(root, "config"));
  const config: any = {
    providers: [
      {
        id: "test",
        name: "测试连接",
        protocol: "openai-compatible",
        base_url: "https://models.example/v1",
        api_key: "fixture-secret",
        enabled: true,
      },
    ],
    models: ["chat-one", "chat-two"].map((id) => ({
      id,
      name: id,
      provider: "test",
      model: id,
      type: "chat",
      enabled: true,
      parameters: {},
    })),
    model_bindings: { chat: "chat-one" },
    personas: {
      whale: {
        name: "鲸鲸",
        model: null,
        file: "memory/personas/whale.md",
        permission: "ask",
      },
      helper: {
        name: "研究助手",
        model: "chat-one",
        file: "memory/personas/helper.md",
        permission: "off",
      },
    },
    channels: {
      web: { persona: activePersona, permission: "full", keep: "web-setting" },
      local: { keep: "another-channel" },
    },
    custom: { keep: "untouched" },
  };
  const file = join(root, "config/config.json");
  await writeFile(file, JSON.stringify(config, null, 2));
  const manager = new ModelConfig(root, config, new Logger(join(root, "logs")));
  const input = () => {
    const s = manager.snapshot();
    return {
      revision: s.revision,
      providers: s.providers,
      models: s.models,
      bindings: s.bindings,
      personaModels: Object.fromEntries(s.personas.map((p) => [p.id, p.model])),
    };
  };
  return { root, file, config, manager, input };
}

test("active persona and workspace binding persist together without changing persona overrides", async () => {
  const f = await fixture();
  const edit = { ...f.input(), activePersona: "helper" };
  edit.bindings.chat = "chat-two";
  const saved = await f.manager.save(edit);
  const disk = JSON.parse(await readFile(f.file, "utf8"));
  assert.equal(saved.activePersona, "helper");
  assert.equal(saved.bindings.chat, "chat-two");
  assert.equal(disk.channels.web.persona, "helper");
  assert.equal(disk.model_bindings.chat, "chat-two");
  assert.equal(disk.channels.web.permission, "full");
  assert.equal(disk.channels.web.keep, "web-setting");
  assert.deepEqual(disk.channels.local, { keep: "another-channel" });
  assert.deepEqual(disk.custom, { keep: "untouched" });
  assert.equal(f.config.channels.web.persona, "helper");
  assert.equal(resolveChatModel(f.config, "helper").model, "chat-one");
  const restarted = new ModelConfig(
    f.root,
    disk,
    new Logger(join(f.root, "logs")),
  );
  assert.equal(restarted.snapshot().activePersona, "helper");
  assert.equal(restarted.snapshot().bindings.chat, "chat-two");
});

test("invalid active persona rejects the whole write without partially saving model bindings", async () => {
  const f = await fixture();
  const before = await readFile(f.file, "utf8");
  for (const activePersona of ["missing", "", "__proto__", null, 1, []]) {
    const edit = { ...f.input(), activePersona };
    edit.bindings.chat = "chat-two";
    await assert.rejects(f.manager.save(edit), /当前人格必须选择已存在的人格/);
    assert.equal(await readFile(f.file, "utf8"), before);
    assert.equal(f.config.channels.web.persona, "whale");
    assert.equal(f.manager.snapshot().bindings.chat, "chat-one");
  }
});

test("older model-only saves preserve the active persona when the optional field is absent", async () => {
  const f = await fixture("helper");
  const edit = f.input();
  edit.bindings.chat = "chat-two";
  assert.equal(Object.hasOwn(edit, "activePersona"), false);
  await f.manager.save(edit);
  const disk = JSON.parse(await readFile(f.file, "utf8"));
  assert.equal(disk.channels.web.persona, "helper");
  assert.equal(f.manager.snapshot().activePersona, "helper");
  assert.equal(disk.model_bindings.chat, "chat-two");
});

test("a rejected model binding cannot publish the requested persona switch", async () => {
  const f = await fixture();
  const before = await readFile(f.file, "utf8");
  const edit = { ...f.input(), activePersona: "helper" };
  edit.bindings.chat = "missing-model";
  await assert.rejects(f.manager.save(edit), /绑定的模型/);
  assert.equal(await readFile(f.file, "utf8"), before);
  assert.equal(f.manager.snapshot().activePersona, "whale");
});

function uiFixture() {
  return {
    state: {
      chatBusy: false,
      config: {
        revision: "revision-one",
        timezone: "Asia/Shanghai",
        activePersona: "whale",
        providers: [{ id: "test", name: "测试连接", enabled: true }],
        models: ["chat-one", "chat-two"].map((id) => ({
          id,
          name: id,
          type: "chat",
          provider: "test",
          enabled: true,
        })),
        bindings: {
          chat: "chat-one",
          embedding: null,
          rerank: null,
          image: null,
          stt: null,
          tts: null,
        },
        personas: [
          { id: "whale", name: "鲸鲸", model: null },
          { id: "helper", name: "研究助手", model: "chat-one" },
        ],
      },
    },
  } as any;
}

test("bindings page shows the selected persona, dedicated-model priority, and editing entry", () => {
  const app = uiFixture();
  app.state.config.activePersona = "helper";
  app.state.config.personas[1].name = '<img src=x onerror="alert(1)">';
  const html = renderBindings(app);
  assert.match(html, /id="active-persona" name="activePersona"/);
  assert.match(html, /value="helper" selected/);
  assert.match(html, /专用模型「chat-one」优先于工作空间的对话模型/);
  assert.match(html, /href="#personas"/);
  assert.ok(html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
  assert.doesNotMatch(html, /<img\b/);
  app.state.chatBusy = true;
  assert.match(renderBindings(app), /id="active-persona"[^>]*disabled/);
});

async function withBindingForm(
  app: any,
  action: (form: any, values: Map<string, string>, nodes: any) => Promise<void>,
) {
  const values = new Map<string, string>([
    ["activePersona", "whale"],
    ["binding_chat", "chat-one"],
  ]);
  const nodes: any = {
    "#active-persona": { value: "whale" },
    "#active-persona-routing": { textContent: "" },
    "#switch-new-console": {},
    "[type=submit]": { disabled: false },
    "#bindings-error": { textContent: "" },
    "#channel-reasoning": { checked: !!app.state.config.channelReasoningVisible, disabled: false },
    "#channel-reasoning-error": { textContent: "" },
    "#active-session": { value: app.state.session },
    "#apply-session": { disabled: true },
    "#new-session": {},
    "#session-switch-error": { textContent: "" },
  };
  const form: any = { querySelector: (selector: string) => nodes[selector] };
  const documentDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "document",
  );
  const formDataDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "FormData",
  )!;
  class TestFormData {
    get(name: string) {
      return values.get(name) ?? null;
    }
  }
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { querySelector: (selector: string) => selector === "#bindings-form" ? form : selector === "#save-bindings" ? nodes["[type=submit]"] : nodes[selector] || null },
  });
  Object.defineProperty(globalThis, "FormData", {
    ...formDataDescriptor,
    value: TestFormData,
  });
  app.configDraft = () => {
    const c = structuredClone(app.state.config);
    return {
      revision: c.revision,
      timezone: c.timezone,
      providers: c.providers,
      models: c.models,
      bindings: c.bindings,
      personaModels: Object.fromEntries(
        c.personas.map((p: any) => [p.id, p.model]),
      ),
    };
  };
  try {
    bindBindings(app);
    await action(form, values, nodes);
  } finally {
    if (documentDescriptor)
      Object.defineProperty(globalThis, "document", documentDescriptor);
    else Reflect.deleteProperty(globalThis, "document");
    Object.defineProperty(globalThis, "FormData", formDataDescriptor);
  }
}

test("使用配置在人格下方提供唯一的新版入口，重绘后仍检查草稿且不提交表单", async () => {
  const app = uiFixture();
  const html = renderBindings(app);
  assert.equal(html.match(/id="switch-new-console"/g)?.length, 1);
  assert.match(html, /class="bindings-side">[\s\S]*?<h2>人格配置<\/h2>[\s\S]*?<h2>控制台界面<\/h2>[\s\S]*?id="switch-new-console"[^>]*href="\/new">体验新版控制台/);
  const switches: string[] = [];
  let pending = false;
  app.hasUnsentComposer = () => pending;
  app.openNewConsole = () => switches.push("open");
  app.confirmSwitchConsole = () => switches.push("confirm");
  app.saveConfig = () => assert.fail("切版不应写入配置");
  await withBindingForm(app, async (form, _values, nodes) => {
    const link = nodes["#switch-new-console"];
    let prevented = 0;
    const click = { button: 0, preventDefault: () => prevented++ };
    link.onclick(click);
    assert.equal(prevented, 1);
    assert.deepEqual(switches, ["open"]);
    pending = true;
    link.onclick({ ...click, ctrlKey: true });
    link.onclick({ ...click, button: 1 });
    assert.equal(prevented, 1);
    assert.deepEqual(switches, ["open"]);
    nodes["#switch-new-console"] = {};
    bindBindings(app);
    form.oninput();
    nodes["#switch-new-console"].onclick(click);
    assert.equal(prevented, 2);
    assert.deepEqual(switches, ["open", "confirm"]);
    assert.equal(app.bindingsDirty, true);
  });
});

test("one bindings submit saves model and persona together while keeping the current session", async () => {
  const app = uiFixture();
  const events: string[] = [];
  let saved: any;
  app.saveConfig = async (next: any) => {
    saved = next;
    events.push("save");
  };
  app.newSession = () => events.push("new-session");
  await withBindingForm(app, async (form, values, nodes) => {
    values.set("activePersona", "helper");
    values.set("binding_chat", "chat-two");
    values.set("timezone", "America/New_York");
    nodes["#active-persona"].value = "helper";
    nodes["#active-persona"].onchange();
    assert.match(
      nodes["#active-persona-routing"].textContent,
      /专用模型「chat-one」优先/,
    );
    await form.onsubmit({ preventDefault() {} });
    assert.equal(nodes["#bindings-error"].textContent, "");
  });
  assert.deepEqual(events, ["save"]);
  assert.equal(saved.timezone, "Asia/Shanghai", "hidden timezone stays unchanged when saving model/persona choices");
  assert.equal(saved.activePersona, "helper");
  assert.equal(saved.bindings.chat, "chat-two");
  assert.equal(saved.personaModels.helper, "chat-one");
});

test("使用配置的旧表单不能借用后台同步的新版本覆盖另一窗口的选择", async () => {
  const app = uiFixture();
  let saves = 0;
  app.saveConfig = async () => { saves++; };
  await withBindingForm(app, async (form, values, nodes) => {
    app.state.config = { ...app.state.config, revision: "revision-two", bindings: { chat: "chat-two" } };
    values.set("activePersona", "helper");
    form.oninput();
    await form.onsubmit({ preventDefault() {} });
    assert.equal(saves, 0);
    assert.match(nodes["#bindings-error"].textContent, /配置已更新.*刷新/);
    assert.equal(nodes["[type=submit]"].disabled, false);
    assert.equal(app.state.config.bindings.chat, "chat-two");
  });
});

test("current session changes only after explicit apply; rejected switches keep the previous session", async () => {
  const app = uiFixture();
  app.state.session = "one";
  app.state.sessions = [{ id: "one", name: "当前" }, { id: "two", name: "另一个" }];
  const switches: string[] = [];
  app.toast = () => {};
  app.newSession = () => assert.fail("selecting a session must not create one");
  app.useSession = async (id: string) => { switches.push(id); app.state.session = id; };
  await withBindingForm(app, async (_form, _values, nodes) => {
    const select = nodes["#active-session"], apply = nodes["#apply-session"];
    select.value = "two";
    select.onchange();
    assert.equal(app.bindingsDirty, true);
    assert.deepEqual(switches, []);
    assert.equal(app.state.session, "one");
    assert.equal(apply.disabled, false);
    await apply.onclick();
    assert.deepEqual(switches, ["two"]);
    assert.equal(app.state.session, "two");
    select.value = "one";
    select.onchange();
    app.useSession = async () => { throw Error("会话已删除"); };
    await apply.onclick();
    assert.equal(app.state.session, "two");
    assert.match(nodes["#session-switch-error"].textContent, /会话已删除/);
    assert.equal(apply.disabled, false);
    select.value = "two";
    select.onchange();
    assert.equal(apply.disabled, true);
  });
  assert.doesNotMatch(renderBindings(app), /name="timezone"|id="timezone-options"/);
});

test("暂停自动跟随时可主动切回原会话，选择本身不提交", async () => {
  const app = uiFixture();
  app.state.session = "one";
  app.sessionFollowPaused = true;
  const switches: string[] = [];
  app.toast = () => {};
  app.useSession = async (id: string) => switches.push(id);
  await withBindingForm(app, async (_form, _values, nodes) => {
    const select = nodes["#active-session"], apply = nodes["#apply-session"];
    assert.match(nodes["#session-switch-error"].textContent, /未发图片/);
    assert.equal(select.value, "one");
    assert.equal(apply.disabled, false);
    select.value = "two";
    select.onchange();
    select.value = "one";
    select.onchange();
    assert.deepEqual(switches, []);
    await apply.onclick();
    assert.deepEqual(switches, ["one"]);
  });
});

test("busy chat blocks persona changes even if a disabled selector is bypassed", async () => {
  const app = uiFixture();
  app.state.chatBusy = true;
  app.saveConfig = async () => assert.fail("busy persona switch must not save");
  app.newSession = () =>
    assert.fail("busy persona switch must not reset history");
  await withBindingForm(app, async (form, values, nodes) => {
    values.set("activePersona", "helper");
    await form.onsubmit({ preventDefault() {} });
    assert.match(nodes["#bindings-error"].textContent, /等待当前回复结束/);
    assert.equal(nodes["[type=submit]"].disabled, false);
  });
});

test("an unchanged persona or failed save never resets the current session", async () => {
  const app = uiFixture();
  let saves = 0;
  app.saveConfig = async () => {
    saves++;
  };
  app.newSession = () => assert.fail("session must be kept");
  await withBindingForm(app, async (form, values, nodes) => {
    await form.onsubmit({ preventDefault() {} });
    assert.equal(saves, 1);
    values.set("activePersona", "helper");
    app.saveConfig = async () => {
      throw Error("配置已被其他窗口修改");
    };
    await form.onsubmit({ preventDefault() {} });
    assert.match(nodes["#bindings-error"].textContent, /其他窗口修改/);
    assert.equal(nodes["[type=submit]"].disabled, false);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

for (const enabled of [true, false]) {
  test("渠道思考保存期间重建页面，更新当前开关和表单版本，保留新选择 " + enabled, async t => {
    const app = uiFixture(), reply = deferred<Response>(), requests: any[] = [];
    app.state.config.channelReasoningVisible = !enabled;
    const before = app.state.config;
    const saved = { ...before, revision: "saved", channelReasoningVisible: enabled };
    app.toast = () => {};
    app.render = () => assert.fail("不能覆盖重建后用户选择的模型和人格");
    const writes: any[] = [];
    app.saveConfig = async (next: any) => { writes.push(next); };
    t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
      requests.push([url, options?.body && JSON.parse(String(options.body))]);
      return options?.body ? reply.promise : Response.json(saved);
    });
    await withBindingForm(app, async (_form, _values, original) => {
      original["#channel-reasoning"].checked = enabled;
      const pending = original["#channel-reasoning"].onchange();
      app.state.config = structuredClone(before); // 切回页面时读取发生在写入之前
      await withBindingForm(app, async (form, values, nodes) => {
        const toggle = nodes["#channel-reasoning"];
        assert.equal(toggle.disabled, true);
        assert.equal(toggle.checked, enabled);
        values.set("binding_chat", "chat-two");
        values.set("activePersona", "helper");
        form.oninput();
        reply.resolve(Response.json(saved));
        await pending;
        assert.equal(toggle.disabled, false);
        assert.equal(toggle.checked, enabled);
        assert.equal(app.bindingsDirty, true);
        await form.onsubmit({ preventDefault() {} });
        assert.equal(writes.length, 1);
        assert.equal(writes[0].revision, "saved");
        assert.equal(writes[0].bindings.chat, "chat-two");
        assert.equal(writes[0].activePersona, "helper");
      });
    });
    assert.deepEqual(requests.filter(([, body]) => body),
      [["/api/config/channel-reasoning", { enabled, revision: before.revision }]]);
  });
}

for (const away of [false, true]) {
  test("关闭渠道思考失败时切页也能看到失败原因，不自动重试 " + away, async t => {
    const app = uiFixture(), reply = deferred<Response>(), errors: string[] = [];
    const message = away ? "临时写入失败" : "配置已变化，请刷新后重试";
    app.state.config.channelReasoningVisible = true;
    app.toast = (s: string, error: boolean) => { if (error) errors.push(s); };
    const fetch = t.mock.method(globalThis, "fetch", () => reply.promise);
    await withBindingForm(app, async (_form, _values, original) => {
      original["#channel-reasoning"].checked = false;
      const pending = original["#channel-reasoning"].onchange();
      await withBindingForm(app, async (_next, _picks, nodes) => {
        if (away) {
          delete nodes["#channel-reasoning"];
          delete nodes["#channel-reasoning-error"];
        }
        reply.resolve(Response.json({ error: message }, { status: away ? 503 : 409 }));
        await pending;
        if (away) assert.ok(errors.some(text => text.includes("渠道") && text.includes(message)));
        else {
          assert.ok(nodes["#channel-reasoning-error"].textContent.includes(message));
          assert.equal(nodes["#channel-reasoning"].checked, true);
          assert.equal(nodes["#channel-reasoning"].disabled, false);
        }
        assert.equal(app.state.config.channelReasoningVisible, true);
      });
    });
    assert.equal(fetch.mock.callCount(), 1);
  });
}

for (const enabled of [true, false]) {
  test("开关已保存但核对失败时标记待确认，刷新恢复且不重复写入 " + enabled, async t => {
    const app = uiFixture(), reply = deferred<Response>(), notices: string[] = [];
    app.state.config.channelReasoningVisible = !enabled;
    const saved = { ...app.state.config, revision: "saved", channelReasoningVisible: enabled };
    app.toast = (s: string) => notices.push(s);
    const calls: string[] = [];
    t.mock.method(globalThis, "fetch", (url: string, options: RequestInit) => {
      calls.push(url);
      return options.body ? reply.promise : Promise.resolve(Response.json({ error: "暂时不可用" }, { status: 503 }));
    });
    await withBindingForm(app, async (_form, _values, nodes) => {
      const toggle = nodes["#channel-reasoning"];
      toggle.checked = enabled;
      const pending = toggle.onchange();
      app.state.config = structuredClone(app.state.config);
      reply.resolve(Response.json(saved));
      await pending;
      assert.equal(toggle.indeterminate, true);
      assert.equal(toggle.disabled, true);
      assert.match(notices.at(-1)!, /已保存.*刷新/);
    });
    await withBindingForm(app, async (_form, _values, nodes) => {
      assert.equal(nodes["#channel-reasoning"].indeterminate, true);
      assert.match(nodes["#channel-reasoning-error"].textContent, /刷新/);
    });
    app.state.config = saved;
    await withBindingForm(app, async (_form, _values, nodes) => {
      assert.equal(nodes["#channel-reasoning"].checked, enabled);
      assert.equal(nodes["#channel-reasoning"].disabled, false);
      assert.ok(!nodes["#channel-reasoning"].indeterminate);
      assert.equal(nodes["#channel-reasoning-error"].textContent, "");
    });
    assert.deepEqual(calls, ["/api/config/channel-reasoning", "/api/model-config"]);
  });
}

test("渠道保存的迟到回执不能覆盖另一个窗口改回原值的配置或替旧草稿通过冲突检查", async t => {
  const app = uiFixture(), reply = deferred<Response>();
  const before = { ...app.state.config, channelReasoningVisible: false };
  app.state.config = before;
  const other = { ...before, revision: "other", bindings: { ...before.bindings, chat: "chat-two" } };
  app.toast = () => {};
  app.saveConfig = () => assert.fail("不能提交其他窗口已经改过的绑定");
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) =>
    options?.body ? reply.promise : Response.json(other));
  await withBindingForm(app, async (form, _values, nodes) => {
    const toggle = nodes["#channel-reasoning"];
    toggle.checked = true;
    const pending = toggle.onchange();
    app.state.config = structuredClone(before);
    reply.resolve(Response.json({ ...before, revision: "saved", channelReasoningVisible: true }));
    await pending;
    assert.equal(toggle.checked, false);
    assert.equal(app.state.config.revision, "other");
    await form.onsubmit({ preventDefault() {} });
    assert.match(nodes["#bindings-error"].textContent, /刷新/);
  });
});

async function bindingController(nodes: any) {
  const views = await import(new URL("../core/ui/views.js", import.meta.url).href);
  const source = await readFile(new URL("../core/ui/app.js", import.meta.url), "utf8");
  const controller = source.slice(source.indexOf("class ConsoleApp {"), source.indexOf("const app = new ConsoleApp();"));
  return runInNewContext(controller + "\nConsoleApp.prototype", {
    ...views, $: (id: string) => nodes["#" + id],
  });
}

for (const operation of ["switch", "create", "conflict"]) {
  test("切换会话只更新会话区，保留未提交的模型、人格与原版本 " + operation, async () => {
    const app = uiFixture(), saves: any[] = [];
    Object.assign(app.state, { page: "bindings", session: "one", sessions: [{ id: "one" }, { id: "two" }] });
    app.toast = () => {};
    app.saveConfig = async (next: any) => saves.push(next);
    await withBindingForm(app, async (form, values, nodes) => {
      Object.setPrototypeOf(app, await bindingController(nodes));
      const select = nodes["#active-session"], apply = nodes["#apply-session"];
      const title = { strong: { textContent: "" }, small: { textContent: "" } };
      nodes["#binding-current-session"] = { querySelector: (tag: keyof typeof title) => title[tag] };
      app.render = () => {
        values.set("binding_chat", app.state.config.bindings.chat);
        values.set("activePersona", app.state.config.activePersona);
        bindBindings(app);
      };
      const target = operation === "create" ? "three" : "two";
      const ready = deferred<void>();
      app.syncSession = async (input: any) => {
        assert.equal(input.create ? "three" : input.id, target);
        await ready.promise;
        if (operation === "conflict") app.state.config = { ...app.state.config, revision: "another" };
        app.state.session = target;
        app.state.sessionName = "目标";
        if (input.create) app.state.sessions.push({ id: target });
      };
      values.set("binding_chat", "chat-two");
      values.set("activePersona", "helper");
      form.oninput();
      select.value = "two";
      select.selectedOptions = [{ value: "two", defaultSelected: false }];
      select.onchange();
      const changing = operation === "create" ? nodes["#new-session"].onclick() : apply.onclick();
      assert.ok(select.disabled && apply.disabled && nodes["#new-session"].disabled);
      ready.resolve();
      await changing;
      assert.equal(values.get("binding_chat"), "chat-two");
      assert.equal(values.get("activePersona"), "helper");
      assert.equal(app.state.config.activePersona, "whale");
      assert.equal(app.state.config.bindings.chat, "chat-one");
      assert.equal(saves.length, 0);
      assert.equal(title.small.textContent, target);
      assert.equal(select.value, target);
      assert.ok(!select.disabled && apply.disabled && !nodes["#new-session"].disabled);
      await form.onsubmit({ preventDefault() {} });
      if (operation === "conflict") {
        assert.equal(saves.length, 0);
        assert.match(nodes["#bindings-error"].textContent, /刷新/);
      } else {
        assert.equal(saves.length, 1);
        assert.equal(saves[0].bindings.chat, "chat-two");
        assert.equal(saves[0].activePersona, "helper");
      }
    });
  });
}

for (const deleted of [false, true]) {
  test("保存配置时保留尚未切换的目标会话，不代为切换，目标已删除 " + deleted, async () => {
    const app = uiFixture(), ready = deferred<void>(), switches: string[] = [];
    Object.assign(app.state, { page: "bindings", session: "one", sessions: [{ id: "one" }, { id: "two" }] });
    app.useSession = async (id: string) => switches.push(id);
    app.toast = () => {};
    await withBindingForm(app, async (form, values, nodes) => {
      form.isConnected = true;
      app.render = () => {
        nodes["#active-session"] = { value: "one" };
        nodes["#apply-session"] = { disabled: true };
        bindBindings(app);
      };
      app.saveConfig = async (next: any) => {
        await ready.promise;
        app.state.config = { ...app.state.config, ...next, revision: "saved" };
        if (deleted) app.state.sessions.pop();
      };
      values.set("binding_chat", "chat-two");
      form.oninput();
      const select = nodes["#active-session"];
      select.value = "two";
      select.onchange();
      const saving = form.onsubmit({ preventDefault() {} });
      ready.resolve();
      await saving;
      assert.equal(app.state.session, "one");
      assert.equal(app.state.config.bindings.chat, "chat-two");
      assert.equal(switches.length, 0);
      const apply = nodes["#apply-session"];
      assert.equal(apply.disabled, deleted);
      if (deleted) assert.notEqual(nodes["#active-session"].value, "two");
      else assert.equal(nodes["#active-session"].value, "two");
      await apply.onclick();
      assert.deepEqual(switches, deleted ? [] : ["two"]);
    });
  });
}

test("回复结束时恢复会话选择，保留未提交的模型和暂停跟随保护", async () => {
  const app = uiFixture();
  Object.assign(app.state, { page: "bindings", session: "one", chatBusy: true });
  await withBindingForm(app, async (form, values, nodes) => {
    const update = (await bindingController(nodes)).updateChatControls;
    const select = nodes["#active-session"], apply = nodes["#apply-session"];
    select.disabled = true;
    values.set("binding_chat", "chat-two");
    form.oninput();
    app.state.chatBusy = false;
    update.call(app);
    assert.equal(select.disabled, false);
    assert.equal(apply.disabled, true);
    assert.equal(app.bindingsDirty, true);
    assert.equal(values.get("binding_chat"), "chat-two");
    select.value = "two";
    select.onchange();
    for (const flag of ["chatBusy", "sessionChanging"]) {
      const owner = flag === "chatBusy" ? app.state : app;
      owner[flag] = true;
      update.call(app);
      assert.equal(select.disabled, true);
      assert.equal(apply.disabled, true);
      owner[flag] = false;
      update.call(app);
      assert.equal(select.disabled, false);
      assert.equal(select.value, "two");
      assert.equal(apply.disabled, false);
    }
    select.value = "one";
    app.sessionFollowPaused = true;
    update.call(app);
    assert.equal(apply.disabled, false);
    select.value = "";
    update.call(app);
    assert.equal(apply.disabled, true);
  });
});

for (const change of ["仅模型", "同时换人格", "另一窗口改人格", "只改正文文件"]) {
  test(`使用配置保存后原地同步人格编辑器，保留输入和正文冲突检查（${change}）`, async t => {
    const { bindPersonas, syncPersonaBinding } = await import(new URL("../core/ui/personas.js", import.meta.url).href);
    const { manager, config, root, input } = await fixture();
    await mkdir(join(root, "memory/personas"), { recursive: true });
    const path = join(root, "memory/personas/whale.md");
    await writeFile(path, "原文");
    const file = await new PersonaFiles(root, config).get("whale");
    const before = manager.snapshot(), app = uiFixture(), s = app.state;
    const draft = { ...file, name: "鲸鲸", model: "", configRevision: before.revision, dirty: false };
    const drafts = { whale: draft, new: { configRevision: before.revision, dirty: true }, helper: { configRevision: "older", dirty: true } };
    Object.assign(s, { page: "personas", config: before, personaSelection: "whale", personaDrafts: drafts });
    const name = { value: draft.name }, model = { value: "" }, prompt = { value: file.prompt, selectionStart: 1 };
    const error = { textContent: "" }, status = { textContent: "" }, label = { textContent: "鲸鲸" };
    const button = { disabled: true, dataset: {}, addEventListener() {} };
    const start = { hidden: false, addEventListener() {} };
    const form: any = {
      elements: Object.assign([name, model, prompt, button], { name, model, prompt }),
      querySelector: (key: string) => key === "#persona-error" ? error : key === "#persona-save-state" ? status : null,
    };
    const nodes: any = { "#persona-form": form, "[data-new-persona]": {}, ".page-heading strong": label,
      "[data-delete-persona]": button, "[data-test-persona]": start, "[data-delete-hint]": {} };
    const rows = before.personas.map(p => {
      const badge = { textContent: "" };
      return { dataset: { persona: p.id }, badge, querySelector: () => badge };
    });
    app.content = { querySelector: (key: string) => nodes[key], querySelectorAll: () => rows };
    app.render = () => assert.fail("不得替换用户正在输入的表单");
    app.refreshStatus = async () => {};
    app.toast = () => {};
    bindPersonas(app);
    if (change !== "仅模型") {
      prompt.value = "手写草稿";
      form.oninput();
    }
    const edit = { ...input(), activePersona: change === "仅模型" ? "whale" : "helper" };
    edit.bindings.chat = "chat-two";
    s.config = await manager.save(edit);
    syncPersonaBinding(app, before);
    assert.equal(s.personaSelection, "whale");
    assert.equal(s.personaDrafts.whale, draft);
    assert.equal(draft.configRevision, s.config.revision);
    assert.equal(drafts.new.configRevision, s.config.revision);
    assert.equal(drafts.helper.configRevision, "older");
    assert.equal(draft.revision, file.revision);
    assert.equal(prompt.selectionStart, 1);
    assert.equal(label.textContent, change === "仅模型" ? "鲸鲸" : "研究助手");
    assert.equal(button.disabled, change === "仅模型");
    assert.equal(start.hidden, change !== "仅模型");
    if (change === "仅模型") {
      prompt.value = "手写草稿";
      form.oninput();
    } else {
      assert.equal(rows[0].badge.textContent, "未启用");
      assert.equal(rows[1].badge.textContent, "当前聊天人格");
      assert.equal(status.textContent, "有未保存的修改");
    }
    assert.equal(draft.prompt, "手写草稿");
    if (change === "另一窗口改人格")
      await manager.savePersona({ ...file, name: "改名后的鲸鲸", prompt: "外部新正文", configRevision: s.config.revision });
    if (change === "只改正文文件") await writeFile(path, "外部新正文");
    let writes = 0, statusCode = 200;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      assert.equal(url, "/api/persona/config");
      writes++;
      try {
        return Response.json(await manager.savePersona(JSON.parse(String(init.body))));
      } catch (err: any) {
        statusCode = err.status;
        return Response.json({ error: err.message }, { status: statusCode });
      }
    });
    app.render = () => {};
    await form.onsubmit({ preventDefault() {}, submitter: { value: "save" } });
    assert.equal(writes, 1);
    assert.equal(manager.snapshot().activePersona, edit.activePersona);
    assert.equal(manager.snapshot().bindings.chat, "chat-two");
    if (change === "另一窗口改人格" || change === "只改正文文件") {
      assert.equal(statusCode, 409);
      assert.match(error.textContent, /其他窗口/);
      assert.equal(s.personaDrafts.whale.prompt, "手写草稿");
      assert.equal(await readFile(path, "utf8"), "外部新正文");
    } else {
      assert.equal(statusCode, 200);
      assert.equal(error.textContent, "");
      assert.equal(await readFile(path, "utf8"), "手写草稿");
    }
  });
}

for (const local of [true, false]) {
  test(`读取人格正文期间只允许已确认的本窗口绑定更新配置版本（${local ? "本窗口" : "其他窗口"}）`, async t => {
    const { renderPersonas, bindPersonas, syncPersonaBinding } = await import(new URL("../core/ui/personas.js", import.meta.url).href);
    const app = uiFixture(), s = app.state, before = s.config;
    s.page = "personas";
    const reading = deferred<void>(), reply = deferred<Response>(), loaded = deferred<void>();
    app.load = async () => {};
    app.render = () => loaded.resolve();
    app.content = { querySelector: (key: string) => key === "[data-new-persona]" ? {} : null, querySelectorAll: () => [] };
    t.mock.method(globalThis, "fetch", async () => { reading.resolve(); return reply.promise; });
    renderPersonas(app);
    bindPersonas(app);
    await reading.promise;
    s.config = { ...before, revision: "revision-two", activePersona: "helper" };
    if (local) syncPersonaBinding(app, before);
    reply.resolve(Response.json({ id: "whale", prompt: "原文", revision: "body-one" }));
    await loaded.promise;
    assert.equal(s.personaSelection, "whale");
    assert.equal(s.personaDrafts.whale.configRevision, local ? "revision-two" : before.revision);
    assert.equal(s.personaDrafts.whale.revision, "body-one");
    assert.equal(renderPersonas(app).includes("配置已有更新"), !local);
  });
}

test("恢复前的迟到读取不能覆盖恢复后重新读取的人格", async t => {
  const { renderPersonas, bindPersonas, invalidateRestoredPersonas } =
    await import(new URL("../core/ui/personas.js", import.meta.url).href);
  const app = uiFixture(), s = app.state;
  const started = deferred<void>(), old = deferred<Response>(), loaded = deferred<void>();
  s.page = "personas";
  app.load = async () => {};
  app.render = () => loaded.resolve();
  app.content = { querySelector: (key: string) => key === "[data-new-persona]" ? {} : null, querySelectorAll: () => [] };
  let reads = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "/api/persona?id=whale");
    if (++reads === 1) { started.resolve(); return old.promise; }
    return Response.json({ id: "whale", prompt: "海边", revision: "restored" });
  });
  renderPersonas(app);
  bindPersonas(app);
  await started.promise;
  invalidateRestoredPersonas(s);
  bindPersonas(app);
  await loaded.promise;
  old.resolve(Response.json({ id: "whale", prompt: "山里", revision: "old" }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 2);
  assert.equal(s.personaDrafts.whale.revision, "restored");
  assert.match(renderPersonas(app), />海边<\/textarea>/);
});

for (const mode of ["改名", "首次只改正文", "反序并启用", "别窗改正文", "别窗改名", "旧草稿"]) {
  test(`同窗两份人格草稿依次保存，配置与正文分别校验（${mode}）`, async t => {
    const { bindPersonas, renderPersonas } = await import(new URL("../core/ui/personas.js", import.meta.url).href);
    const { manager, config, root } = await fixture();
    const files = new PersonaFiles(root, config);
    await mkdir(join(root, "memory/personas"), { recursive: true });
    const app = uiFixture(), s = app.state, before = manager.snapshot();
    Object.assign(s, { page: "personas", config: before, personaDrafts: {} });
    for (const p of before.personas) {
      await writeFile(join(root, config.personas[p.id].file), p.name + "的原文");
      s.personaDrafts[p.id] = { ...p, ...await files.get(p.id), configRevision: before.revision, dirty: false };
    }
    const writes: any[] = [];
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      assert.equal(url, "/api/persona/config");
      const input = JSON.parse(String(init.body));
      writes.push(input);
      try {
        return Response.json(await manager.savePersona(input));
      } catch (err: any) {
        return Response.json({ error: err.message }, { status: err.status });
      }
    });
    app.refreshStatus = async () => {};
    app.toast = () => {};
    app.render = () => renderPersonas(app);
    function select(id: string) {
      s.personaSelection = id;
      const draft = s.personaDrafts[id], error = { textContent: "" };
      const name = { value: draft.name }, model = { value: draft.model }, prompt = { value: draft.prompt };
      const form: any = {
        elements: Object.assign([name, model, prompt], { name, model, prompt }),
        querySelector: (key: string) => key === "#persona-error" ? error : { textContent: "" },
      };
      app.content = {
        querySelector: (key: string) => key === "#persona-form" ? form : key === "[data-new-persona]" ? {} : null,
        querySelectorAll: () => [],
      };
      bindPersonas(app);
      return { error, save: (value = "save") => form.onsubmit({ preventDefault() {}, submitter: { value } }),
        edit: (rename: boolean) => {
          if (rename) name.value += "改名";
          prompt.value = id + "的草稿";
          form.oninput();
        } };
    }
    const reverse = mode === "反序并启用";
    const [a, b] = reverse ? ["helper", "whale"] : ["whale", "helper"];
    select(a).edit(mode !== "首次只改正文");
    select(b).edit(false);
    const other = s.personaDrafts[b], bodyRevision = other.revision;
    if (mode === "旧草稿") other.configRevision = "old";
    const first = select(a);
    await first.save(reverse ? "activate" : "save");
    assert.equal(first.error.textContent, "");
    const after = manager.snapshot();
    assert.notEqual(after.revision, before.revision);
    assert.equal(s.personaDrafts[b], other);
    assert.equal(other.revision, bodyRevision);
    assert.equal(other.dirty, true);
    assert.equal((await files.get(b)).prompt, other.name + "的原文");
    if (mode === "别窗改正文") await writeFile(join(root, config.personas[b].file), "别窗新正文");
    if (mode === "别窗改名") await manager.savePersona({
      ...await files.get(b), name: "别窗新名", model: other.model, configRevision: after.revision,
    });
    const second = select(b);
    await second.save();
    assert.equal(writes.length, 2);
    assert.equal(writes[1].configRevision, mode === "旧草稿" ? "old" : after.revision);
    assert.equal(writes[1].revision, bodyRevision);
    assert.equal((await files.get(a)).prompt, a + "的草稿");
    assert.equal(manager.snapshot().activePersona, a);
    if (mode.startsWith("别窗") || mode === "旧草稿") {
      assert.match(second.error.textContent, /其他窗口/);
      assert.equal(s.personaDrafts[b].prompt, b + "的草稿");
      assert.equal((await files.get(b)).prompt, mode === "别窗改正文" ? "别窗新正文" : other.name + "的原文");
      if (mode === "别窗改名") assert.equal(config.personas[b].name, "别窗新名");
    } else {
      assert.equal(second.error.textContent, "");
      assert.equal((await files.get(b)).prompt, b + "的草稿");
      assert.equal(s.personaDrafts[b].dirty, false);
    }
  });
}

async function pendingPersona(t: TestContext) {
  const { bindPersonas } = await import(new URL("../core/ui/personas.js", import.meta.url).href);
  const app = uiFixture(), config = app.state.config;
  const draft = { name: "临时新建丙", model: "chat-one", prompt: "第一版正文 🐳", dirty: true, configRevision: config.revision };
  const helper = { ...draft, name: "研究助手", prompt: "另一份未保存的草稿" };
  Object.assign(app.state, { personaSelection: "new", personaDrafts: { new: draft, helper } });
  let form: any;
  const visit = (page: string) => {
    app.state.page = page;
    form = null;
    app.content = {
      querySelector: (key: string) => key === "#persona-form" ? form : key === "[data-new-persona]" ? {} : null,
      querySelectorAll: () => [],
    };
    if (page !== "personas") return;
    const d = app.state.personaDrafts[app.state.personaSelection];
    const controls = ["name", "model", "prompt", "save", "activate", "discard"]
      .map(key => ({ value: d[key], disabled: false }));
    const error = { textContent: "" }, status = { textContent: "" };
    form = { error, elements: Object.assign(controls, { name: controls[0], model: controls[1], prompt: controls[2] }),
      querySelector: (key: string) => key === "#persona-error" ? error : status };
    bindPersonas(app);
  };
  app.render = () => visit(app.state.page);
  const notices: string[] = [];
  app.refreshStatus = async () => {};
  app.toast = (text: string) => notices.push(text);
  const created = { id: "three", name: draft.name, model: draft.model, prompt: draft.prompt, revision: "p3" };
  const success = () => Response.json({ persona: created, config: {
    ...config, revision: "revision-two", personas: [...config.personas, created],
  } });
  const first = deferred<Response>();
  const calls: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/persona/config");
    calls.push(JSON.parse(String(init.body)));
    return calls.length === 1 ? first.promise : success();
  });
  const submit = () => form.onsubmit({ preventDefault() {}, submitter: { value: "save" } });
  visit("personas");
  visit("models");
  visit("personas");
  assert.equal(form.elements.prompt.value, draft.prompt);
  assert.equal(form.elements.prompt.disabled, false);
  const saving = submit();
  for (let i = 0; i < 2; i++) {
    visit("models");
    visit("personas");
    assert.ok(form.elements.every((el: any) => el.disabled));
    assert.equal(form.elements.prompt.value, "第一版正文 🐳");
    await submit();
  }
  assert.equal(calls.length, 1);
  const finish = async (response = success()) => {
    first.resolve(response);
    await saving;
  };
  return { app, get form() { return form; }, visit, finish, submit, calls, notices, draft };
}

test("a delayed creation locks the same draft on remount and completes once off-page", async t => {
  const page = await pendingPersona(t);
  page.visit("models");
  await page.finish();
  assert.equal(page.app.state.page, "models");
  page.visit("personas");
  assert.equal(page.app.state.personaSelection, "three");
  assert.equal(page.app.state.personaDrafts.new, undefined);
  assert.equal(page.app.state.personaDrafts.helper.prompt, "另一份未保存的草稿");
  assert.equal(page.app.state.config.activePersona, "whale");
  assert.equal(page.form.elements.prompt.disabled, false);
  page.form.elements.prompt.value += "\n创建完成后再补写";
  page.form.oninput();
  page.visit("models");
  page.visit("personas");
  assert.equal(page.form.elements.prompt.value, "第一版正文 🐳\n创建完成后再补写");
  assert.equal(page.calls.length, 1);
});

test("failed creation unlocks the remounted form with the original draft for explicit retry", async t => {
  const page = await pendingPersona(t);
  await page.finish(Response.json({ error: "模拟写入失败" }, { status: 500 }));
  assert.equal(page.form.error.textContent, "模拟写入失败");
  assert.ok(page.form.elements.every((el: any) => !el.disabled));
  assert.equal(page.app.state.personaDrafts.new, page.draft);
  assert.equal(page.calls.length, 1);
  await page.submit();
  assert.deepEqual(page.calls, [page.calls[0], page.calls[0]]);
  assert.equal(page.app.state.personaSelection, "three");
  assert.equal(page.form.elements.prompt.disabled, false);
});

test("status failure after creation does not re-open the draft or replace another editor", async t => {
  const page = await pendingPersona(t);
  page.app.refreshStatus = async () => { throw Error("模拟状态刷新失败"); };
  page.app.state.personaSelection = "helper";
  page.visit("personas");
  assert.equal(page.form.elements.prompt.disabled, false);
  page.form.elements.prompt.value += "，继续编辑";
  page.form.oninput();
  await page.finish();
  assert.match(page.notices.at(-1)!, /已保存.*刷新状态失败/);
  assert.equal(page.app.state.personaSelection, "helper");
  assert.equal(page.form.elements.prompt.value, "另一份未保存的草稿，继续编辑");
  assert.equal(page.app.state.personaDrafts.three.prompt, page.draft.prompt);
  assert.equal(page.app.state.personaDrafts.new, undefined);
  assert.equal(page.app.state.config.activePersona, "whale");
  assert.equal(page.calls.length, 1);
});

async function pendingActivation(t: TestContext, readConfig?: () => Response | Promise<Response>) {
  const { bindPersonas, renderPersonas } = await import(
    new URL("../core/ui/personas.js", import.meta.url).href
  );
  const app = uiFixture();
  const original = app.state.config;
  const activated = { ...original, activePersona: "helper", revision: "revision-two" };
  const messages = [{ role: "user", text: "原会话" }];
  Object.assign(app.state, {
    page: "personas",
    session: "keep-me",
    messages,
    personaSelection: "helper",
    personaDrafts: {
      whale: { name: "鲸鲸", prompt: "另一份未保存的草稿", dirty: true, configRevision: original.revision },
      helper: {
        name: "研究助手",
        model: "",
        prompt: "助手",
        revision: "r",
        configRevision: original.revision,
      },
    },
  });
  const elements: any = [
    { value: "研究助手" },
    { value: "" },
    { value: "助手" },
  ];
  elements.name = elements[0];
  elements.model = elements[1];
  elements.prompt = elements[2];
  const errorBox = { textContent: "" };
  const form: any = { elements, querySelector: (key: string) => key === "#persona-error" ? errorBox : { textContent: "" } };
  app.content = {
    querySelector: (key: string) =>
      key === "#persona-form" ? form : key === "[data-new-persona]" ? {} : null,
    querySelectorAll: () => [],
  };
  app.newSession = () =>
    assert.fail("activation must retain the current session");
  app.refreshStatus = async () => {};
  let html = "";
  app.render = () => { html = renderPersonas(app); };
  const notices: string[] = [], calls: string[] = [];
  app.toast = (text: string) => notices.push(text);
  const ack = deferred<Response>();
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push((init.method ?? "GET") + " " + url);
    if (url === "/api/model-config" && readConfig) return readConfig();
    assert.equal(url, "/api/persona/config");
    assert.equal(JSON.parse(String(init.body)).activate, true);
    return ack.promise;
  });
  bindPersonas(app);
  const saving = form.onsubmit({ preventDefault() {}, submitter: { value: "activate" } });
  const finish = async () => {
    ack.resolve(Response.json({ config: activated, persona: {
      id: "helper", name: "研究助手", model: null, prompt: "助手", revision: "r",
    } }));
    await saving;
    assert.equal(errorBox.textContent, "");
    assert.equal(app.state.session, "keep-me");
    assert.equal(app.state.messages, messages);
    assert.equal(calls.filter(c => c.startsWith("POST")).length, 1);
  };
  return { app, original, activated, finish, calls, notices, get html() { return html; } };
}

test("persona save-and-activate keeps the current session and messages", async t => {
  const page = await pendingActivation(t);
  await page.finish();
  assert.equal(page.app.state.config.activePersona, "helper");
  assert.match(page.notices.at(-1)!, /已启用「研究助手」/);
  assert.deepEqual(page.calls, ["POST /api/persona/config"]);
});

test("恢复后到达的启用回执不会重新放回旧正文或推进另一份草稿的版本", async t => {
  const { invalidateRestoredPersonas } = await import(new URL("../core/ui/personas.js", import.meta.url).href);
  const { app, original, finish, calls, notices } = await pendingActivation(t);
  const s = app.state, other = s.personaDrafts.whale;
  s.page = "memory";
  invalidateRestoredPersonas(s);
  await finish();
  assert.equal(s.config, original);
  assert.equal(s.personaDrafts.helper, undefined);
  assert.equal(s.personaDrafts.whale, other);
  assert.equal(other.configRevision, original.revision);
  assert.equal(other.dirty, true);
  assert.deepEqual(calls, ["POST /api/persona/config"]);
  assert.deepEqual(notices, []);
});

test("a delayed activation updates the list without replacing the other draft's editor", async t => {
  const { watchEditors } = await import(new URL("../core/ui/persona-transfer.js", import.meta.url).href);
  const { app, activated, finish } = await pendingActivation(t);
  const { channel } = watchEditors(app);
  t.after(() => channel?.close());
  const s = app.state, other = s.personaDrafts.whale;
  s.personaSelection = "whale";
  other.prompt += "，刚刚补写";
  const fields: Record<string, any> = {
    "#persona-form": { querySelector: () => null },
    ".page-heading strong": {}, "[data-test-persona]": {}, "[data-delete-hint]": {}, "[data-delete-persona]": {},
  };
  const labels: Record<string, any> = { ".avatar": {}, strong: {}, small: {} };
  app.content = {
    querySelector: (key: string) => fields[key],
    querySelectorAll: () => [{ dataset: { persona: "helper" }, querySelector: (key: string) => labels[key] }],
  };
  app.render = () => assert.fail("replacing the active editor would lose focus and selection");
  await finish();
  assert.equal(s.personaDrafts.whale, other);
  assert.equal(other.prompt, "另一份未保存的草稿，刚刚补写");
  assert.equal(other.dirty, true);
  assert.equal(other.configRevision, activated.revision);
  assert.equal(labels.strong.textContent, "研究助手");
  assert.equal(labels.small.textContent, "当前聊天人格");
  assert.equal(fields["[data-delete-persona]"].disabled, false);
  assert.equal(fields["[data-test-persona]"].hidden, true);
});

test("a late activation cannot undo another tab's confirmed switch back, even at the original revision", async t => {
  const page = await pendingActivation(t, () => Response.json(page.original));
  const { app, original } = page;
  const other = app.state.personaDrafts.whale;
  app.state.page = "models";
  app.state.config = structuredClone(original);
  app.state.page = "personas";
  app.render();
  assert.match(page.html, /当前聊天人格：<strong>鲸鲸/);
  await page.finish();
  assert.equal(app.state.config.activePersona, "whale");
  assert.match(page.html, /当前聊天人格：<strong>鲸鲸/);
  assert.match(page.html, /研究助手<\/strong><small>未启用/);
  assert.match(page.notices.at(-1)!, /当前聊天人格为「鲸鲸」/);
  assert.doesNotMatch(page.notices.join(""), /已启用「研究助手」/);
  assert.equal(app.state.personaDrafts.whale, other);
  assert.equal(other.dirty, true);
  assert.equal(other.configRevision, original.revision);
  assert.equal(app.state.personaDrafts.helper.configRevision, "revision-two");
  assert.match(page.html, /配置已有更新/);
  assert.deepEqual(page.calls, ["POST /api/persona/config", "GET /api/model-config"]);
});

test("a refresh before the write completes still shows the successful activation", async t => {
  const page = await pendingActivation(t, () => Response.json(page.activated));
  page.app.state.config = structuredClone(page.original);
  await page.finish();
  assert.equal(page.app.state.config.activePersona, "helper");
  assert.equal(page.app.state.personaDrafts.whale.configRevision, page.activated.revision);
  assert.match(page.notices.at(-1)!, /已启用「研究助手」/);
});

test("status detecting another activation also reconciles an unrefreshed tab", async t => {
  const page = await pendingActivation(t, () => Response.json(page.original));
  page.app.refreshStatus = async () => { page.app.state.status = { persona: "whale" }; };
  await page.finish();
  assert.equal(page.app.state.config.activePersona, "whale");
  assert.match(page.notices.at(-1)!, /当前聊天人格为「鲸鲸」/);
});

test("an overlapping read cannot overwrite a newer config or a replacement editor", async t => {
  const reading = deferred<void>(), reply = deferred<Response>();
  const page = await pendingActivation(t, () => { reading.resolve(); return reply.promise; });
  const s = page.app.state;
  s.config = structuredClone(page.original);
  const edited = { ...s.personaDrafts.helper, prompt: "重新读取后补写", dirty: true };
  s.personaDrafts.helper = edited;
  const saving = page.finish();
  await reading.promise;
  const newer = { ...page.original, revision: "revision-three" };
  s.config = newer;
  reply.resolve(Response.json(page.activated));
  await saving;
  assert.equal(s.config, newer);
  assert.equal(s.personaDrafts.helper, edited);
  assert.match(page.html, /重新读取后补写/);
  assert.match(page.html, /配置已有更新/);
  assert.doesNotMatch(page.notices.join(""), /已启用「研究助手」/);
});

test("failed activation verification preserves refreshed config and never repeats the write", async t => {
  const page = await pendingActivation(t, () => Response.json({ error: "读取失败" }, { status: 503 }));
  const refreshed = structuredClone(page.original);
  page.app.state.config = refreshed;
  await page.finish();
  assert.equal(page.app.state.config, refreshed);
  assert.match(page.notices.at(-1)!, /已保存.*刷新.*失败/);
  assert.equal(page.app.state.personaSaving, false);
  assert.deepEqual(page.calls, ["POST /api/persona/config", "GET /api/model-config"]);
});

async function deletionPage(t: TestContext) {
  const { renderPersonas, bindPersonas } = await import(
    new URL("../core/ui/personas.js", import.meta.url).href
  );
  const app = uiFixture(), s = app.state, config = s.config;
  const messages = [{ role: "assistant", text: "原会话", personaName: "研究助手" }];
  const locks = {
    blocked: false,
    request: async (_key: string, _options: unknown, callback: (lock: unknown) => boolean) =>
      callback(locks.blocked ? null : {}),
  };
  const navigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  t.after(() => {
    if (navigator) Object.defineProperty(globalThis, "navigator", navigator);
    else Reflect.deleteProperty(globalThis, "navigator");
  });
  Object.defineProperty(globalThis, "navigator", { value: { locks }, configurable: true });
  const helper = { id: "helper", name: "研究助手", model: "chat-one", prompt: "助手", dirty: false,
    revision: "helper-original", configRevision: config.revision };
  Object.assign(s, {
    page: "personas", session: "keep-me", messages, personaSelection: "helper",
    personaDrafts: {
      helper,
      whale: { ...helper, id: "whale", name: "鲸鲸", prompt: "正在编辑", dirty: true, revision: "whale-original" },
      new: { name: "待创建", prompt: "旧草稿", dirty: true, configRevision: "older" },
    },
  });
  const calls: unknown[] = [], responses: (Response | Promise<Response>)[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "/api/persona/delete");
    assert.equal(init.method, "POST");
    calls.push(JSON.parse(String(init.body)));
    return responses.shift() ?? Response.json({ ...config, revision: "revision-two", personas: [config.personas[0]] });
  });
  let confirm: (() => Promise<void>) | undefined;
  let markup = "";
  app.dialog = (_title: string, body: string, submit: () => Promise<void>, _label: string, danger: boolean) => {
    assert.equal(danger, true);
    markup = body;
    confirm = submit;
  };
  app.toast = () => {};
  app.refreshStatus = async () => {};
  let click: (() => void) | undefined;
  app.render = () => {
    const html = renderPersonas(app);
    const tag = html.match(/<button\b[^>]*\bdata-delete-persona\b[^>]*>/)?.[0];
    if (tag) assert.match(tag, /\btype=["']button["']/);
    click = undefined;
    const button = {
      disabled: /\bdisabled\b/.test(tag ?? ""),
      addEventListener: (name: string, fn: () => void) => { if (name === "click") click = fn; },
    };
    const form = { elements: [button], querySelector: () => ({ textContent: "" }) };
    app.content = {
      querySelector: (key: string) => key === "#persona-form" ? form : key === "[data-new-persona]" ? {} :
        key === "[data-delete-persona]" && tag ? button : null,
      querySelectorAll: () => [],
    };
    bindPersonas(app);
    if (button.disabled) click = undefined;
    return tag;
  };
  const open = async () => {
    confirm = undefined;
    await click?.();
    return confirm as (() => Promise<void>) | undefined;
  };
  app.render();
  return { app, s, calls, responses, helper, messages, open, locks, get markup() { return markup; } };
}

test("persona deletion requires confirmation and preserves the chat and unrelated edits", async t => {
  const { s, open, calls, messages, helper } = await deletionPage(t);
  assert.ok(await open()); // Cancel by dismissing the dialog without submitting.
  assert.equal(calls.length, 0);
  assert.equal(s.personaDrafts.helper, helper);
  const confirm = await open();
  assert.ok(confirm);
  await confirm();
  assert.deepEqual(calls, [{ id: "helper", revision: "helper-original", configRevision: "revision-one", confirmed: true }]);
  assert.equal(s.config.activePersona, "whale");
  assert.equal(s.personaSelection, "whale");
  assert.deepEqual(s.config.personas.map((p: any) => p.id), ["whale"]);
  assert.equal(s.personaDrafts.helper, undefined);
  assert.equal(s.personaDrafts.whale.prompt, "正在编辑");
  assert.equal(s.personaDrafts.whale.dirty, true);
  assert.equal(s.personaDrafts.whale.configRevision, "revision-two");
  assert.equal(s.personaDrafts.whale.revision, "whale-original");
  assert.equal(s.personaDrafts.new.configRevision, "older");
  assert.equal(s.session, "keep-me");
  assert.equal(s.messages, messages);
  assert.equal(s.messages[0].text, "原会话");
});

test("a new, active or sole persona cannot be deleted from the editor", async t => {
  const { app, s, open, calls } = await deletionPage(t);
  s.personaSelection = "new";
  assert.equal(app.render(), undefined);
  s.personaSelection = "whale";
  s.personaDrafts.whale.dirty = false;
  app.render();
  assert.equal(await open(), undefined);
  s.config.personas = [s.config.personas[1]];
  s.config.activePersona = undefined;
  s.personaSelection = "helper";
  app.render();
  assert.equal(await open(), undefined);
  assert.equal(calls.length, 0);
});

test("an old deletion dialog cannot delete after navigation or a selection change", async t => {
  const { s, open, calls } = await deletionPage(t);
  const confirm = await open();
  assert.ok(confirm);
  s.page = "models";
  await assert.rejects(confirm);
  s.page = "personas";
  s.personaSelection = "whale";
  await assert.rejects(confirm);
  assert.equal(calls.length, 0);
});

test("failed deletion retains the editor and can be retried explicitly", async t => {
  const { s, open, responses, calls, helper } = await deletionPage(t);
  responses.push(Response.json({ error: "模拟写入失败" }, { status: 500 }));
  const confirm = await open();
  assert.ok(confirm);
  await assert.rejects(confirm, /模拟写入失败/);
  assert.equal(calls.length, 1);
  assert.equal(s.personaSelection, "helper");
  assert.equal(s.personaDrafts.helper, helper);
  assert.equal(s.config.revision, "revision-one");
  await confirm();
  assert.deepEqual(calls, [calls[0], calls[0]]);
  assert.equal(s.personaDrafts.helper, undefined);
});

test("late deletion does not take over a newly selected draft or clear a previous conflict", async t => {
  const { s, app, open, responses, calls } = await deletionPage(t);
  let release!: (response: Response) => void;
  responses.push(new Promise<Response>(resolve => { release = resolve; }));
  const confirm = await open();
  assert.ok(confirm);
  const deleting = confirm();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  s.personaSelection = "new";
  app.render();
  s.personaDrafts.new.prompt += "，继续写";
  release(Response.json({ ...s.config, revision: "revision-two", personas: [s.config.personas[0]] }));
  await deleting;
  assert.equal(s.personaSelection, "new");
  assert.equal(s.personaDrafts.new.prompt, "旧草稿，继续写");
  assert.equal(s.personaDrafts.new.configRevision, "older");
  assert.equal(s.personaDrafts.helper, undefined);
});

test("persona deletion blocks unsaved edits here and in another window at confirmation", async t => {
  const { s, helper, open, calls, locks } = await deletionPage(t);
  helper.dirty = true;
  assert.equal(await open(), undefined);
  helper.dirty = false;
  const confirm = await open();
  assert.ok(confirm);
  locks.blocked = true;
  await assert.rejects(confirm);
  locks.blocked = false;
  helper.dirty = true;
  await assert.rejects(confirm);
  assert.equal(calls.length, 0);
  assert.equal(s.personaDrafts.helper, helper);
});

test("the deletion dialog escapes the saved persona name", async t => {
  const page = await deletionPage(t);
  page.s.config.personas[1].name = page.helper.name = "A&B <img src=x>";
  page.app.render();
  assert.ok(await page.open());
  assert.match(page.markup, /A&amp;B &lt;img src=x&gt;/);
  assert.doesNotMatch(page.markup, /<img/);
  assert.equal(page.calls.length, 0);
});

test("bindings page offers a vision slot that can reuse an enabled dialogue model", () => {
  const app = uiFixture();
  delete app.state.config.bindings.vision;
  assert.doesNotMatch(renderBindings(app), /name="binding_vision"/);
  app.state.config.bindings.vision = null;
  assert.match(renderBindings(app), /name="binding_vision"/);
  app.state.config.bindings.vision = "chat-two";
  const html = renderBindings(app);
  assert.match(html, /name="binding_vision"/);
  const slot = html.slice(html.indexOf('name="binding_vision"'));
  assert.match(slot, /<option value="chat-two" selected>/);
  assert.match(slot, /<option value="chat-one"/);
});
