import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import { WebSocket } from "ws";
import { boot } from "../core/index.ts";
import { temporaryDirectory } from "./temporary-directory.ts";

const callTimeoutMs = 4000;

async function until(check: () => boolean | Promise<boolean>, label = "condition", ms = 4000) {
  const deadline = Date.now() + ms;
  while (!await check()) {
    assert.ok(Date.now() < deadline, "等待超时：" + label);
    await delay(15);
  }
}

const pluginSource = `export function apply(ctx) {
  const supported = typeof ctx.sessions.registerPromptGate === "function";
  const pending = new Map();
  const seen = [];
  let seq = 0;
  let dispose = null;
  if (supported) {
    dispose = ctx.sessions.registerPromptGate(async (input) => {
      const { signal, ...preview } = input;
      const id = "g" + (++seq);
      seen.push({
        id, keys: Object.keys(input).sort(), signalIsAbort: signal instanceof AbortSignal,
        hasSignalInPreview: Object.hasOwn(preview, "signal"),
        sessionId: preview.sessionId, personaId: preview.personaId, personaName: preview.personaName,
        channel: preview.channel, round: preview.round,
        provider: preview.provider, tools: preview.tools, messages: preview.messages, receivedAt: preview.receivedAt,
      });
      const lastUser = [...preview.messages].reverse().find((m) => m.role === "user");
      const userText = String(lastUser?.content ?? "");
      if (userText.includes("host-confirm")) {
        return await ctx.sessions.requestPromptConfirmation(preview, { timeoutMs: 3000, signal });
      }
      if (userText.includes("auto-allow")) return { allow: true };
      if (userText.includes("gate-crash")) throw new Error("GATE_PRIVATE_ERROR_9421");
      if (userText.includes("gate-deny")) return { allow: false, reason: "测试撤销" };
      return await new Promise((resolve) => {
        let settled = false;
        const finish = (decision) => { if (settled) return; settled = true; pending.delete(id); resolve(decision); };
        pending.set(id, { decide: (action) => finish(action === "send" ? { allow: true } : { allow: false, reason: "测试页面撤销" }) });
        signal.addEventListener("abort", () => finish({ allow: false, reason: "已取消" }), { once: true });
      });
    });
  }
  let disposeObserver = null;
  const events = [];
  const supportedObserver = typeof ctx.sessions.registerPromptObserver === "function";
  if (supportedObserver) {
    disposeObserver = ctx.sessions.registerPromptObserver((event) => {
      const text = JSON.stringify(event);
      if (event.type === "request" && text.includes("observer-hang")) return new Promise(() => {});
      if (text.includes("observer-crash")) return Promise.reject(Error("OBSERVER_PRIVATE_ERROR_7731"));
      events.push(event);
    });
  }
  ctx.tools.register({ name: "gate_probe_tool", danger: "safe", description: "Test only", schema: {}, run: () => "tool-ok" });
  ctx.provide("gateProbe", {
    supported,
    supportedObserver,
    seen: () => seen,
    events: () => events,
    pending: () => [...pending.keys()],
    decide: (id, action) => {
      const entry = pending.get(id);
      if (!entry) throw Error("missing pending " + id);
      entry.decide(action);
    },
    dispose: () => { if (dispose) { const d = dispose; dispose = null; d(); } },
    disposeObserver: () => { if (disposeObserver) { const d = disposeObserver; disposeObserver = null; d(); } },
  });
}`;

async function fixture(t: TestContext) {
  const root = await temporaryDirectory("whale-prompt-gate-");
  let app: any;
  t.after(async () => { await app?.close(); });
  const dir = join(root, "plugins/gate");
  await mkdir(dir, { recursive: true });
  await mkdir(join(root, "config"));
  await writeFile(join(dir, "plugin.yaml"), "id: gate\nname: Prompt gate probe\nversion: 1.0.0\ndescription: Test only\n");
  await writeFile(join(dir, "index.ts"), pluginSource);
  await writeFile(join(root, "p.md"), "测试人格");
  await writeFile(join(root, "config/config.json"), JSON.stringify({
    plugin_runtime: { callTimeoutMs },
    log: { level: "warn" },
    web: { host: "127.0.0.1", port: 0, open_browser_on_start: false },
    providers: [{ id: "fake", base_url: "https://unused.invalid/v1", api_key: "synthetic-key" }],
    models: [{ id: "chat", provider: "fake", model: "mock", type: "chat", enabled: true, context_window: 16000 }],
    model_bindings: { chat: "chat" },
    personas: { p: { name: "P", file: "p.md", model: "chat", permission: "full" } },
    channels: { web: { persona: "p", permission: "full" } },
    memory: { root: "memory", diary_enabled: false },
  }));
  app = await boot(root);
  const requests: string[] = [];
  let toolRounds = 0;
  app.llm.chat = async ({ messages }: any) => {
    const raw = JSON.stringify(messages);
    requests.push(raw);
    if (raw.includes("use-tool")) {
      toolRounds += 1;
      if (toolRounds === 1) return { text: "", toolCalls: [{ id: "call-1", name: "gate_probe_tool", arguments: "{}" }] };
    }
    return { text: "模拟回复", toolCalls: [] };
  };
  const id = await app.sessions.current();
  return {
    app, id, requests,
    api: () => app.runtime.services.get("gateProbe").value,
    web: (text: string) => app.channels.web(id, text, () => {}),
    errors: () => app.logger.lines.join("\n"),
  };
}

test("普通插件注册提示词把关：发模型前拿到完整预览，allow 后模型才被调用；工具续轮再次把关", async t => {
  const f = await fixture(t);
  const probe = f.api();
  assert.equal(await probe.supported, true);

  await f.web("auto-allow");
  assert.equal(f.requests.length, 1);
  let seen = await probe.seen();
  assert.equal(seen.length, 1);
  const first = seen[0];
  assert.deepEqual(first.keys, ["channel", "messages", "personaId", "personaName", "provider", "receivedAt", "round", "sessionId", "signal", "tools"]);
  assert.equal(first.signalIsAbort, true);
  assert.equal(first.hasSignalInPreview, false);
  assert.equal(first.sessionId, f.id);
  assert.equal(first.personaId, "p");
  assert.equal(first.personaName, "P");
  assert.equal(first.channel, "web");
  assert.equal(first.round, 1);
  assert.equal(first.provider.model, "mock");
  assert.ok(first.tools.some((tool: any) => tool.name === "gate_probe_tool"));
  assert.match(first.messages[0].content, /测试人格/, "预览包含完整系统提示词/人格");
  assert.equal(first.messages.at(-1).role, "user");
  assert.match(first.messages.at(-1).content, /auto-allow/);
  assert.ok(first.receivedAt);

  // 工具续轮：第一次模型返回工具调用，第二次请求前再次等待确认
  await f.web("auto-allow use-tool");
  assert.equal(f.requests.length, 3);
  seen = await probe.seen();
  assert.equal(seen.length, 3);
  assert.equal(seen[1].round, 1);
  assert.equal(seen[2].round, 2);
  assert.ok(seen[2].messages.some((message: any) => message.role === "tool" && /tool-ok/.test(message.content)),
    "第二轮预览应带上工具结果");
});

test("等待页面确认：未确认前不调用模型；发送后放行，撤销则不调用模型并标记 PROMPT_REVOKED", async t => {
  const f = await fixture(t);
  const probe = f.api();
  const countBefore = f.requests.length;

  const sending = f.web("please-review");
  await until(async () => (await probe.pending()).length === 1);
  assert.equal(f.requests.length, countBefore, "等待确认时不能调用模型");
  const id1 = (await probe.pending())[0];
  await probe.decide(id1, "send");
  await sending;
  assert.equal(f.requests.length, countBefore + 1);
  assert.match(f.requests.at(-1)!, /please-review/);

  const cancelling = f.web("cancel-me");
  await until(async () => (await probe.pending()).length === 1);
  const id2 = (await probe.pending())[0];
  await probe.decide(id2, "cancel");
  await assert.rejects(cancelling, (error: any) => error?.code === "PROMPT_REVOKED" && /测试页面撤销/.test(error.message));
  assert.equal(f.requests.length, countBefore + 1, "撤销后仍不能调用模型");

  // 插件直接拒绝（不需要页面）
  const direct = f.web("gate-deny");
  await assert.rejects(direct, (error: any) => error?.code === "PROMPT_REVOKED" && /测试撤销/.test(error.message));
  assert.equal(f.requests.length, countBefore + 1);
});

test("插件回调异常时跳过把关并继续聊天，不泄露异常文本，也不让插件失活", async t => {
  const f = await fixture(t);
  const probe = f.api();
  await f.web("gate-crash");
  assert.equal(f.requests.length, 1, "把关插件异常不能让正常聊天失败");
  assert.match(f.requests[0], /gate-crash/);
  assert.doesNotMatch(f.errors(), /GATE_PRIVATE_ERROR_9421/);
  assert.match(f.errors(), /已跳过提示词把关/);
  assert.equal(f.app.runtime.records.get("gate").status, "active");
  assert.equal(await f.app.sessions.promptGates.size, 1);
  // 之后仍可正常拦截并放行
  const call = f.web("auto-allow after-crash");
  await call;
  assert.equal((await probe.seen()).length, 2);
});

test("等待中插件撤销把关（停用回调）时宿主立即放行，不会卡住请求", async t => {
  const f = await fixture(t);
  const probe = f.api();
  const countBefore = f.requests.length;
  const call = f.web("plugin-disposed-pending");
  await until(async () => (await probe.pending()).length === 1);
  await probe.dispose();
  await call;
  assert.equal(f.requests.length, countBefore + 1, "把关回调被撤销后应继续发送");
  assert.equal(f.app.sessions.promptGates.size, 0);
});

test("静默观察：实际发给模型的提示词与模型返回的原始回复按交换通知；撤销的不通知；挂起/异常不阻拦不泄露", async t => {
  const f = await fixture(t);
  const probe = f.api();
  assert.equal(await probe.supportedObserver, true);

  await f.web("auto-allow observe-1");
  let events = await probe.events();
  assert.equal(events.length, 2);
  const [request, response] = events;
  assert.equal(request.type, "request");
  assert.equal(response.type, "response");
  assert.equal(request.exchangeId, response.exchangeId);
  assert.equal(response.personaName, "P");
  assert.equal(response.channel, "web");
  assert.equal(response.provider.model, "mock");
  assert.equal(request.sessionId, f.id);
  assert.equal(request.personaId, "p");
  assert.equal(request.personaName, "P");
  assert.equal(request.channel, "web");
  assert.equal(request.round, 1);
  assert.equal(request.provider.model, "mock");
  assert.ok(request.tools.some((tool: any) => tool.name === "gate_probe_tool"));
  assert.ok(request.messages.some((message: any) => /测试人格/.test(message.content)));
  assert.equal(request.messages.at(-1).role, "user");
  assert.match(request.messages.at(-1).content, /observe-1/);
  assert.deepEqual(response.reply, { text: "模拟回复", toolCalls: [] }, "原样记录模型返回的实际数据");
  assert.ok(response.durationMs >= 0);
  assert.ok(request.receivedAt && response.receivedAt);

  // 被把关撤销的请求：实际没有发给模型，观察者不应收到记录
  const beforeDenied = events.length;
  await assert.rejects(f.web("gate-deny"), (error: any) => error?.code === "PROMPT_REVOKED");
  events = await probe.events();
  assert.equal(events.length, beforeDenied);

  // 观察者挂起不能阻塞模型调用与聊天返回
  const started = Date.now();
  await f.web("auto-allow observer-hang");
  assert.ok(Date.now() - started < 1500, "静默观察不能阻滞提示词发送");
  assert.equal(f.requests.length, 2);

  // 观察者抛错不能影响聊天与插件存活，异常原文不进日志
  await f.web("auto-allow observer-crash");
  assert.equal(f.requests.length, 3);
  assert.doesNotMatch(f.errors(), /OBSERVER_PRIVATE_ERROR_7731/);
  assert.equal(f.app.runtime.records.get("gate").status, "active");

  // 注销观察者后不再通知，且不影响聊天
  await probe.disposeObserver();
  const countAfterDispose = (await probe.events()).length;
  await f.web("auto-allow after-observer-dispose");
  assert.equal((await probe.events()).length, countAfterDispose);
  assert.equal(f.app.sessions.promptObservers.size, 0);
  assert.equal(f.requests.length, 4);
});

test("聊天页弹出预览：宿主把待确认提示词推到 /ws/chat；撤销后回滚用户消息且界面不发 error；发送才调用模型", async t => {
  const f = await fixture(t);
  const address = f.app.web.server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}`;
  const login = await fetch(base + "/api/login", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws/chat`, { headers: { Cookie: cookie } });
  await once(ws, "open");
  t.after(() => { try { ws.close(); } catch {} });
  const frames: any[] = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
  const waitFrame = async (predicate: (frame: any) => boolean, label: string) => {
    await until(() => frames.some(predicate), label);
    return frames.find(predicate);
  };
  const send = (value: any) => ws.send(JSON.stringify(value));

  // 发送一条消息：在模型调用前，聊天页连接收到 prompt_confirm 预览
  send({ session: f.id, expectedSession: f.id, clientMessageId: "web_confirm0001", text: "host-confirm please" });
  const confirm1 = await waitFrame((frame) => frame.type === "prompt_confirm", "first prompt_confirm");
  assert.equal(confirm1.preview.personaName, "P");
  assert.equal(confirm1.preview.personaId, "p");
  assert.equal(confirm1.preview.channel, "web");
  assert.equal(confirm1.preview.round, 1);
  assert.equal(confirm1.preview.provider.model, "mock");
  assert.equal(confirm1.preview.sessionId, f.id);
  assert.match(confirm1.preview.messages.at(-1).content, /host-confirm please/);
  assert.ok(Array.isArray(confirm1.preview.tools) && confirm1.preview.tools.some((tool: any) => tool.name === "gate_probe_tool"));
  assert.equal(f.requests.length, 0, "等待确认时不能调用模型");

  // 点「撤销」：不调用模型，收到 prompt_revoked 而不是 error；用户消息已从历史回滚
  send({ promptDecision: { id: confirm1.id, action: "cancel" } });
  const ack = await waitFrame((frame) => frame.type === "prompt_confirm_ack" && frame.id === confirm1.id, "cancel ack");
  assert.equal(ack.ok, true);
  await waitFrame((frame) => frame.type === "prompt_confirm_closed" && frame.id === confirm1.id, "cancel closed");
  const revoked = await waitFrame((frame) => frame.type === "prompt_revoked", "prompt_revoked frame");
  assert.equal(revoked.clientMessageId, "web_confirm0001");
  assert.equal(frames.some((frame) => frame.type === "error"), false, "撤销不应产生错误气泡帧");
  assert.equal(f.requests.length, 0);
  const rowsAfterCancel = await f.app.memory.readSession(f.id);
  assert.equal(JSON.stringify(rowsAfterCancel).includes("host-confirm please"), false, "撤销后历史里不能留下这条用户消息");

  // 再发一条并点「发送」：模型被调用，收到 done，历史保留用户与助手消息
  frames.length = 0;
  send({ session: f.id, expectedSession: f.id, clientMessageId: "web_confirm0002", text: "host-confirm send me" });
  const confirm2 = await waitFrame((frame) => frame.type === "prompt_confirm", "second prompt_confirm");
  send({ promptDecision: { id: confirm2.id, action: "send" } });
  await waitFrame((frame) => frame.type === "prompt_confirm_closed" && frame.id === confirm2.id, "send closed");
  await waitFrame((frame) => frame.type === "done", "done after send");
  assert.equal(f.requests.length, 1);
  assert.match(f.requests[0], /host-confirm send me/);
  const rowsAfterSend = await f.app.memory.readSession(f.id);
  assert.equal(JSON.stringify(rowsAfterSend).includes("host-confirm send me"), true);
  assert.equal(rowsAfterSend.some((row: any) => row.role === "assistant"), true);
});

test("文本预览编辑后发送：按编辑后的消息调用模型；未编辑的消息保留原对象（图片/工具元数据不丢）", async t => {
  const { applyPromptEdits, promptGateMessages } = await import("../core/prompt-gate.ts");
  const original = [
    { role: "system", content: "系统" },
    { role: "user", content: [{ type: "text", text: "带图" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "t", arguments: "{}" } }] },
  ];
  const preview = promptGateMessages(original);
  assert.equal(preview[1].content.includes("[图片]"), true);
  // 只改系统消息：其余两条原样保留（包括图片数组和 tool_calls）
  const edited = preview.map((message, index) => index === 0 ? { role: "system", content: "系统（已编辑）" } : { role: message.role, content: message.content });
  const next = applyPromptEdits(original, preview, edited);
  assert.deepEqual(next[0], { role: "system", content: "系统（已编辑）" });
  assert.equal(next[1], original[1], "未编辑的带图消息保持原对象");
  assert.equal(next[2], original[2], "未编辑的工具调用消息保持原对象");
  // 修改消息数量：按编辑后的简单消息发送
  assert.deepEqual(applyPromptEdits(original, preview, [{ role: "user", content: "只有一条" }]), [{ role: "user", content: "只有一条" }]);

  const f = await fixture(t);
  const address = f.app.web.server.address();
  const base = `http://127.0.0.1:${address.port}`;
  const login = await fetch(base + "/api/login", { method: "POST", body: "{}", headers: { "Content-Type": "application/json" } });
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const ws = new WebSocket(`ws://127.0.0.1:${address.port}/ws/chat`, { headers: { Cookie: cookie } });
  await once(ws, "open");
  t.after(() => { try { ws.close(); } catch {} });
  const frames: any[] = [];
  ws.on("message", (raw) => frames.push(JSON.parse(raw.toString())));
  ws.send(JSON.stringify({ session: f.id, expectedSession: f.id, clientMessageId: "web_edit0001", text: "host-confirm edit me" }));
  await until(() => frames.some((frame) => frame.type === "prompt_confirm"), "prompt_confirm for edit");
  const confirm = frames.find((frame) => frame.type === "prompt_confirm");
  const editedMessages = confirm.preview.messages.map((message: any) => ({
    role: message.role,
    content: message.role === "user" ? "编辑后的用户消息（来自文本预览）" : message.content,
  }));
  // 非法格式应被拒绝，不发送
  ws.send(JSON.stringify({ promptDecision: { id: confirm.id, action: "send", messages: [{ role: "hacker", content: "x" }] } }));
  const badAck = await until(() => frames.some((frame) => frame.type === "prompt_confirm_ack" && frame.ok === false), "invalid edited messages rejected").then(() => frames.find((frame) => frame.type === "prompt_confirm_ack" && frame.ok === false));
  assert.match(badAck.error, /格式无效/);
  assert.equal(f.requests.length, 0);

  ws.send(JSON.stringify({ promptDecision: { id: confirm.id, action: "send", messages: editedMessages } }));
  await until(() => frames.some((frame) => frame.type === "done"), "done after edited send");
  assert.equal(f.requests.length, 1);
  assert.match(f.requests[0], /编辑后的用户消息（来自文本预览）/);
  assert.doesNotMatch(f.requests[0], /host-confirm edit me/);
});
