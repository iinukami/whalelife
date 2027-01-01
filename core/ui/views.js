/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { openHistory } from "./history.js";
import { pluginCard, visiblePluginCards, bindPluginActions } from "./extensions.js";
import {
  api,
  escapeHTML as e,
  typeNames,
  availableModels,
  coreChatModel,
  extensionPlugins,
  sessionName,
} from "./api.js";
import { icon, whale } from "./icons.js";
import { syncModelBinding } from "./models.js";
import { syncPersonaBinding } from "./personas.js";
import { bindManagementIcons } from "./plugin-store.js";
import { renderContextMeter } from "./context.js";
import { bindHostUpdate, hostUpdateContent } from "./host-updates.js";
import { bindConsoleAccess, consoleAccessContent, refreshConsoleAccess, setStartupControlsBusy } from "./console-access.js";
import { bindNetworkSettings, networkSettingsContent } from "./network-settings.js";
import { bindPluginUpdateCheck, checkPluginsButton, checkPluginsStatus } from "./plugin-updates.js";
import { bindMarketplace, marketplaceButton } from "./marketplace.js";
import { bindPluginTimeouts, bindScanConcurrency, pluginTimeoutsButton, scanConcurrencyButton } from "./plugin-timeouts.js";
import { bindPluginHibernation, pluginHibernationButton } from "./plugin-hibernation.js";
import { personaAvatarMarkup } from "./rich.js";

const typeIcon = (type) =>
  type === "embedding" ? "vector" : type === "chat" ? "chat" : type === "vision" ? "eye" : "sliders";
const activeChat = (app) => {
  const persona = app.state.config.personas.find(
    (p) => p.id === app.state.status.persona,
  );
  return app.state.config.models.find(
    (m) => m.id === (persona?.model || app.state.config.bindings.chat),
  );
};
export function renderOverviewSummary(app) {
  const { status: s, config: c } = app.state;
  const chat = activeChat(app);
  const embed = c.models.find((m) => m.id === c.bindings.embedding);
  const extensions = extensionPlugins(s);
  const active = extensions.filter((p) => p.status === "active").length;
  return `<div class="stats-grid">${[
   [
     "可用模型",
     availableModels(c).length + "",
     "已启用且配置有效的模型",
     "cube",
   ],
   [
     "当前对话",
     chat?.name || "尚未选择",
     chat?.model || "前往使用配置选择模型",
     "chat",
   ],
   [
     "记忆会话",
     s.memory.files + "",
     formatBytes(s.memory.bytes) + " 已保存",
     "database",
   ],
   [
     "运行中的扩展插件",
     active + "",
     extensions.length + " 个扩展插件",
     "puzzle",
     "#market",
   ],
 ]
   .map(
     ([name, value, foot, ico, store]) =>
       `<div class="panel stat-card"><span class="stat-icon">${icon(ico)}</span><small>${name}</small><div class="stat-value ${name === "当前对话" ? "text" : ""}">${e(value)}</div><div class="stat-foot">${e(foot)}${store ? ` · <a class="btn link small" href="${store}">插件商店</a>` : ""}</div></div>`,
   )
   .join("")}</div>
 <div class="overview-grid"><div><section class="panel welcome-panel"><div class="eyebrow">HELLO, WHALELIFE</div><h2>让鲸鲸拥有适合自己的能力</h2><p>接入模型服务，为对话和向量检索分别选择模型，再到聊天页面试一试。</p><div class="row"><a href="#models" class="btn primary">${icon("plus")}管理模型</a><a href="#chat" class="btn">开始聊天 ${icon("arrow")}</a></div><span class="brand-mark">${whale}</span></section><section class="panel" style="margin-top:22px"><div class="panel-header"><h2>模型分工</h2><a class="btn link small" href="#bindings">调整配置 ${icon("arrow")}</a></div><div class="panel-body">${[
   ["chat", "对话模型", chat],
   ["embedding", "向量模型", embed],
 ]
   .map(
     ([type, label, m]) =>
       `<div class="service-line"><span class="square-icon">${icon(typeIcon(type))}</span><div><div class="label">${label}</div><small>${e(m?.name || "尚未配置")}</small></div><span class="badge ${m ? "green" : ""}">${m ? "已选择" : "待选择"}</span></div>`,
   )
   .join("")}</div></section></div>
 <section class="panel"><div class="panel-header"><h2>工作空间状态</h2><span class="badge">本地</span></div><div class="panel-body">${[
   ["grid", "核心服务", "WhaleLife · M0", "运行中"],
   ["database", "记忆存储", s.memory.files + " 个会话已归档", "已连接"],
   ["chat", "当前人格", s.personaName || s.persona, "已启用"],
   ["database", "当前会话", sessionName(app.state) + " · " + (app.state.session || ""), "正在使用"],
   [
     "lock",
     "会话权限",
     { off: "工具已关闭", ask: "安全工具可直接执行", full: "工具可直接执行" }[
       s.permission
     ] || s.permission,
     "已配置",
   ],
 ]
   .map(
     ([ico, title, detail, state]) =>
       `<div class="service-line"><span class="square-icon">${icon(ico)}</span><div><div class="label">${title}</div><small>${e(detail)}</small></div><span class="badge green">${state}</span></div>`,
   )
   .join(
     "",
   )}<div class="hint" style="margin-top:22px">${icon("info")}<span>连接测试结果可在模型服务页面查看。使用配置只会切换之后发起的请求。</span></div></div></section></div>`;
}
export function renderOverview(app) {
  const c = app.state.config;
  return `<div class="page-heading"><div><div class="eyebrow">YOUR LOCAL WORKSPACE</div><h1>欢迎回来</h1><p>鲸鲸已就绪。模型、记忆与插件，都在这里。</p></div><div class="heading-actions"><span class="badge green"><i class="status-dot"></i>核心运行中</span></div></div>
 <section class="host-update panel" aria-label="WhaleLife 本体更新" data-host-update>${hostUpdateContent(app)}</section>
 <div data-overview-summary>${renderOverviewSummary(app)}</div>
 <section class="panel startup-preference" aria-labelledby="console-preferences-title"><div class="panel-header"><h2 id="console-preferences-title">控制台设置</h2></div>
 <div class="panel-body"><fieldset data-startup-controls aria-labelledby="console-preferences-title"${app.pendingOpenBrowser !== undefined || app.consoleAccess?.saving ? " disabled" : ""}>
 <div class="pref-row"><div class="pref-info"><label class="pref-title" for="open-browser-on-start">启动时自动打开控制台</label>
 <small class="pref-description" id="open-browser-help">启动 WhaleLife 时，在这台电脑上打开网页。</small></div>
 <div class="pref-action"><input class="pref-toggle" id="open-browser-on-start" type="checkbox" role="switch" aria-describedby="open-browser-help" ${(app.pendingOpenBrowser ?? c.openBrowserOnStart) !== false ? "checked" : ""} ${app.pendingOpenBrowser !== undefined ? "disabled" : ""}></div></div>
 <div data-console-access>${consoleAccessContent(app)}</div></fieldset></div></section>
 <section class="panel startup-preference network-panel" aria-labelledby="network-preferences-title"><div class="panel-header" role="button" tabindex="0" aria-expanded="false" aria-controls="network-panel-body"><h2 id="network-preferences-title">网络代理与下载源</h2><span class="panel-chevron" aria-hidden="true"></span></div>
 <div class="panel-body" id="network-panel-body" hidden><fieldset><div data-network-proxy>${networkSettingsContent(app)}</div></fieldset></div></section>`;
}
export function bindOverview(app) {
  bindHostUpdate(app);
  bindConsoleAccess(app);
  bindNetworkSettings(app);
  const toggle = app.content.querySelector("#open-browser-on-start");
  toggle.onchange = async () => {
    if (app.pendingOpenBrowser !== undefined || app.consoleAccess?.saving) return;
    app.pendingOpenBrowser = toggle.checked;
    toggle.disabled = true;
    setStartupControlsBusy(app);
    try {
      app.state.config = await api("/api/console/startup", { openBrowserOnStart: toggle.checked });
      await refreshConsoleAccess(app);
      app.toast("启动设置已保存");
    } catch (error) {
      app.toast(error.message, true);
    } finally {
      delete app.pendingOpenBrowser;
      setStartupControlsBusy(app);
      const visible = app.content.querySelector("#open-browser-on-start");
      if (visible) {
        visible.checked = app.state.config.openBrowserOnStart !== false;
        visible.disabled = false;
      }
    }
  };
}
function formatBytes(bytes) {
  return bytes < 1024
    ? bytes + " B"
    : bytes < 1048576
      ? (bytes / 1024).toFixed(1) + " KB"
      : (bytes / 1048576).toFixed(1) + " MB";
}

function personaRoutingText(config, personaId) {
  const persona = config.personas.find((p) => p.id === personaId);
  if (!persona) return "先到人格配置页创建人格，再指定给聊天使用。";
  if (persona.model) {
    const model = config.models.find((m) => m.id === persona.model);
    return `「${persona.name}」的专用模型「${model?.name || persona.model}」优先于工作空间的对话模型。更改工作空间模型不会覆盖这项专用设置。`;
  }
  return `「${persona.name}」未设置专用模型，将使用左侧选择的工作空间对话模型。人格专用模型一旦设置，会优先于工作空间选择。`;
}

function bindingSessionOptions(app) {
  const sessions = app.state.sessions?.length ? app.state.sessions : app.state.session ? [{ id: app.state.session, name: sessionName(app.state) }] : [];
  return sessions.map(item => `<option value="${e(item.id)}" ${item.id === app.state.session ? "selected" : ""}>${e(item.name || item.id)}${item.id === app.state.session ? "（正在使用）" : ""}</option>`).join("");
}

export function updateSessionChoice(app, select, apply, errorBox) {
  select.disabled = app.state.chatBusy || !!app.sessionChanging;
  apply.disabled = select.disabled || !select.value || (select.value === app.state.session && !app.sessionFollowPaused);
  if (errorBox && app.sessionFollowPaused) {
    errorBox.textContent = select.value
      ? "有未发图片，当前窗口仍停在原会话。点击「切换会话」切回原会话后即可继续发送。"
      : "原会话已不在列表中。请先处理未发图片，再选择其他会话。";
  }
}

// 解码或会话同步结束后可能已在编辑模型或人格，只刷新会话信息。
export function refreshBindingSession(app, { applied = false } = {}) {
  const select = document.querySelector("#active-session");
  if (!select) return;
  const picked = select.selectedOptions[0];
  const current = document.querySelector("#binding-current-session");
  current.querySelector("strong").textContent = sessionName(app.state);
  current.querySelector("small").textContent = app.state.session;
  select.innerHTML = bindingSessionOptions(app);
  select.value = !applied && picked && !picked.defaultSelected ? picked.value : app.state.session;
  const errorBox = document.querySelector("#session-switch-error");
  errorBox.textContent = "";
  updateSessionChoice(app, select, document.querySelector("#apply-session"), errorBox);
}

export function renderBindings(app) {
  const time = app.state.status?.clock;
  const timeSettings = `<div class="binding-field"><div class="binding-label"><h3>时间与日期</h3></div><p class="hint">主干当前时间（读取时）：${time ? e(`${time.local} ${time.weekday}`) : "刷新后查看"}</p></div>`;
  const c = app.state.config;
  const sessionSettings = `<section class="panel panel-body" style="margin-bottom:22px"><h2>当前会话</h2><p id="binding-current-session">正在使用：<strong>${e(sessionName(app.state))}</strong> <small>${e(app.state.session)}</small></p><div class="row context-session-select"><label for="active-session">切换到</label><select id="active-session" ${app.state.chatBusy ? "disabled" : ""}>${bindingSessionOptions(app)}</select><button id="apply-session" class="btn primary small" type="button" disabled>切换会话</button><button id="new-session" class="btn small" type="button" ${app.state.chatBusy ? "disabled" : ""}>${icon("plus")}新建并使用</button></div><p class="hint">选好后点击“切换会话”才生效。网页和跟随当前会话的插件共用此选择，正在处理的请求仍留在原会话。浏览记忆档案不会切换这里。</p><p id="session-switch-error" class="form-error" role="alert"></p></section>`;
  const activePersona = c.activePersona || app.state.status?.persona || "";
  const personaSettings = `<label class="form-field"><span>当前聊天人格</span><select id="active-persona" name="activePersona" required ${app.state.chatBusy || !c.personas.length ? "disabled" : ""}>${!activePersona ? '<option value="">请选择人格</option>' : ""}${c.personas.map((p) => `<option value="${e(p.id)}" ${p.id === activePersona ? "selected" : ""}>${e(p.name)}</option>`).join("")}</select></label><p id="active-persona-routing" class="hint" style="margin-top:16px">${e(personaRoutingText(c, activePersona))}</p><p class="hint" style="margin-top:12px">与模型选择一起保存后生效。切换人格保持当前会话和聊天记录；请等待当前回复结束后切换。</p><a href="#personas" class="btn tonal" style="margin-top:18px">编辑人格 ${icon("arrow")}</a>`;
  // 识图借用对话模型：同一个对话配置可以同时用于对话与识图。
  const roleType = (type) => (type === "vision" ? "chat" : type);
  const options = (type, selected, inherit = false) =>
    `<option value="">${inherit ? "使用工作空间的对话模型" : "未配置"}</option>` +
    c.models
      .filter(
        (m) =>
          m.type === roleType(type) &&
          (roleType(type) !== "chat" || coreChatModel(c, m)) &&
          m.enabled &&
          !m.configuration_error &&
          c.providers.find((p) => p.id === m.provider)?.enabled,
      )
      .map(
        (m) =>
          `<option value="${e(m.id)}" ${m.id === selected ? "selected" : ""}>${e(m.name)} · ${e(c.providers.find((p) => p.id === m.provider)?.name || m.provider)}</option>`,
      )
      .join("");
  const field = (type, description) =>
    type === "vision" && !Object.hasOwn(c.bindings, type) ? "" :
    `<div class="binding-row"><div class="row">${icon(typeIcon(type))}<h3>${typeNames[type]}模型</h3></div><select name="binding_${type}" aria-label="${typeNames[type]}模型">${options(type, c.bindings[type])}</select><p>${description}</p></div>`;
  const channelSetting = `<section class="panel panel-body" style="margin-top:22px"><h2>渠道消息</h2>
    <label class="checkbox-label"><input type="checkbox" id="channel-reasoning" aria-describedby="channel-reasoning-hint" ${c.channelReasoningVisible === true ? "checked" : ""}>向聊天渠道显示思考过程</label>
    <p class="hint" id="channel-reasoning-hint">开启后，支持此功能的渠道可以把模型返回的思考过程发给聊天对象。此开关立即保存，网页对话始终可以展开查看。</p>
    <p class="form-error" id="channel-reasoning-error" role="alert"></p></section>`;
  return `<div class="page-heading"><div><div class="eyebrow">MODEL ROUTING</div><h1>使用配置</h1><p>明确选择每种能力使用的模型。未配置的用途保持关闭。</p></div><div class="heading-actions"><button type="submit" form="bindings-form" class="btn primary" id="save-bindings">${icon("check")}保存配置</button></div></div><div class="info-banner">${icon("info")}选择已启用的模型，保存后从下一次请求开始生效。</div>${sessionSettings}<form id="bindings-form"><div class="bindings-grid"><section class="panel"><div class="panel-header"><h2>工作空间模型</h2><a href="#models" class="btn small link">管理模型 ${icon("arrow")}</a></div><div class="panel-body">${field("chat", "用于鲸鲸的日常对话和会话摘要。")}${field("vision", "供识图插件（看图、图片理解）使用的模型；可复用已启用的对话模型。")}${field("embedding", "供插件使用的向量模型。当前支持配置与接口测试；检索由插件实现。")}${field("rerank", "供重排序插件使用的模型选择，可留空。")}<details style="margin-top:20px"><summary class="muted">更多模型用途</summary><div style="margin-top:20px">${field("image", "图像生成服务的模型选择。")}${field("stt", "语音识别服务的模型选择。")}${field("tts", "语音合成服务的模型选择。")}<p class="hint" style="margin-top:16px">这里保存模型选择，图像、语音与重排序的具体调用由对应插件实现。</p></div></details></div></section>
    <div class="bindings-side">
      <section class="panel"><div class="panel-header"><h2>人格配置</h2></div><div class="panel-body">${personaSettings}${timeSettings}</div></section>
      <section class="panel">
        <div class="panel-header"><h2>控制台界面</h2><span class="badge">Beta</span></div>
        <div class="panel-body console-preference">
          <p>社区贡献的 Vue 新版支持深色模式。两版共用本地数据，切换后此浏览器会记住你的选择。</p>
          <a id="switch-new-console" class="btn" href="/new">体验新版控制台 ${icon("arrow")}</a>
        </div>
      </section>
    </div>
  </div><p id="bindings-error" class="form-error" role="alert"></p></form>${channelSetting}`;
}
// 只接续本窗口已确认的绑定、渠道显示或插件运行设置。其他保存可能修改了编辑对象本身。
export function syncBindingEditors(app, before, savedRevision) {
  const { config, modelDraft, modelSaving, page } = app.state;
  const confirmed = config.revision === savedRevision;
  if (confirmed && before.revision !== savedRevision) syncPersonaBinding(app, before);
  if (modelSaving || !modelDraft || modelDraft.revision === config.revision) return;
  if (confirmed && modelDraft.revision === before.revision) syncModelBinding(app, before);
  else if (page === "models" && !app.content.querySelector("[data-model-revision-warning]")) app.render();
}

// 版本跟随表单。后台同步拿到的新版本不能替旧选项通过冲突检查。
const bindingRevisions = new WeakMap();
// 核对失败只标记当时的快照。刷新拿到新配置后自然恢复。
const unverifiedChannelSettings = new WeakMap();
const channelRefreshNotice = "渠道思考显示设置已保存，最新状态待确认，请刷新核对。";

function syncChannelToggle(app, toggle) {
  const config = app.state.config;
  const unverified = unverifiedChannelSettings.get(config);
  toggle.indeterminate = unverified !== undefined;
  toggle.disabled = !!app.channelReasoningPending || toggle.indeterminate;
  toggle.checked = app.channelReasoningPending?.enabled ?? unverified ?? (config.channelReasoningVisible === true);
  if (toggle.indeterminate) document.querySelector("#channel-reasoning-error").textContent = channelRefreshNotice;
}

async function saveChannelReasoning(app, toggle) {
  if (app.channelReasoningPending || toggle.disabled) return;
  const before = app.state.config;
  const revision = before.revision;
  const enabled = toggle.checked;
  app.channelReasoningPending = { enabled };
  document.querySelector("#channel-reasoning-error").textContent = "";
  toggle.disabled = true;
  let saved, checking;
  try {
    saved = await api("/api/config/channel-reasoning", { enabled, revision });
    const current = app.state.config;
    if (current === before && current.revision === revision) app.state.config = saved;
    else if (current.revision !== saved.revision) {
      // 切页读取可能早于写入，也可能是其他窗口已经改回原值。只补读，不重发。
      checking = current;
      const latest = await api("/api/model-config");
      if (app.state.config === current) app.state.config = latest;
    }
    const form = document.querySelector("#bindings-form");
    if (form && app.state.config.revision === saved.revision && bindingRevisions.get(form) === revision)
      bindingRevisions.set(form, saved.revision);
    if (before.revision === revision) syncBindingEditors(app, before, saved.revision);
    if ((app.state.config.channelReasoningVisible === true) === enabled) app.toast("渠道思考显示设置已保存");
    else app.toast("渠道思考显示设置已有其他更改，请核对当前开关。", true);
  } catch (error) {
    if (checking && app.state.config === checking) unverifiedChannelSettings.set(checking, enabled);
    const message = saved ? channelRefreshNotice
      : "渠道思考显示设置保存失败。" + error.message;
    const errorBox = document.querySelector("#channel-reasoning-error");
    if (errorBox) errorBox.textContent = message;
    app.toast(message, true);
  } finally {
    delete app.channelReasoningPending;
    const currentToggle = document.querySelector("#channel-reasoning");
    if (currentToggle) syncChannelToggle(app, currentToggle);
  }
}

export function bindBindings(app) {
  app.bindingsDirty = false;
  app.bindingFieldsDirty = false;
  const form = document.querySelector("#bindings-form");
  bindingRevisions.set(form, app.state.config.revision);
  const channelToggle = document.querySelector("#channel-reasoning");
  if (channelToggle) {
    if (app.channelReasoningPending || unverifiedChannelSettings.has(app.state.config))
      syncChannelToggle(app, channelToggle);
    channelToggle.onchange = () => saveChannelReasoning(app, channelToggle);
  }
  const sessionSelect = document.querySelector("#active-session");
  const applySession = document.querySelector("#apply-session");
  if (sessionSelect && applySession) {
    if (app.sessionFollowPaused) {
      // 原会话若已删除，不要默认选中列表中的另一个会话。
      sessionSelect.value = app.state.session;
    }
    updateSessionChoice(app, sessionSelect, applySession, document.querySelector("#session-switch-error"));
    sessionSelect.onchange = () => {
      app.bindingsDirty = true;
      updateSessionChoice(app, sessionSelect, applySession);
    };
    applySession.onclick = async () => {
      if (applySession.disabled) return;
      const errorBox = document.querySelector("#session-switch-error");
      errorBox.textContent = "";
      applySession.disabled = true;
      try { await app.useSession(sessionSelect.value); app.toast("当前会话已切换"); }
      catch (error) { errorBox.textContent = error.message; sessionSelect.onchange(); }
    };
    const create = document.querySelector("#new-session");
    create.disabled = sessionSelect.disabled;
    create.onclick = () => app.newSession();
  }
  const switchLink = form.querySelector("#switch-new-console");
  if (switchLink) switchLink.onclick = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (app.hasUnsentComposer()) app.confirmSwitchConsole();
    else app.openNewConsole();
  };
  // 会话选择和模型、人格分开提交。切换会话时只刷新上方列表，保留下方草稿及其版本。
  const markEdited = () => { app.bindingsDirty = app.bindingFieldsDirty = true; };
  form.oninput = markEdited;
  const select = form.querySelector("#active-persona");
  select.onchange = () => {
    markEdited();
    form.querySelector("#active-persona-routing").textContent =
      personaRoutingText(app.state.config, select.value);
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = document.querySelector("#save-bindings") || form.querySelector("[type=submit]");
    if (button.disabled) return;
    const errorBox = form.querySelector("#bindings-error");
    errorBox.textContent = "";
    if (app.state.config.revision !== bindingRevisions.get(form)) {
      errorBox.textContent = "配置已更新，请刷新后重新选择。";
      return;
    }
    const data = new FormData(form);
    const currentPersona =
      app.state.config.activePersona || app.state.status?.persona;
    const selectedPersona = data.get("activePersona") || currentPersona;
    const switching = selectedPersona !== currentPersona;
    if (switching && app.state.chatBusy) {
      errorBox.textContent = "请等待当前回复结束后切换人格。";
      return;
    }
    button.disabled = true;
    form.inert = true;
    markEdited();
    const next = app.configDraft();
    if (selectedPersona) next.activePersona = selectedPersona;
    for (const key of ["chat", "vision", "embedding", "rerank", "image", "stt", "tts"]) {
      if (key === "vision" && !Object.hasOwn(app.state.config.bindings, key)) continue;
      next.bindings[key] = data.get("binding_" + key) || null;
    }
    try {
      await app.saveConfig(next, { bindingsOnly: true });
    } catch (error) {
      if (form.isConnected === false) app.toast(error.message, true);
      else errorBox.textContent = error.message;
      return;
    } finally {
      form.inert = false;
      button.disabled = false;
    }
    if (!form.isConnected) return;
    // 保存期间仍可选择会话，按回执到达时的选择恢复，不触发切换。
    const target = sessionSelect?.value;
    app.render();
    if (!target || target === app.state.session) return;
    const current = document.querySelector("#active-session");
    if (!current || current === sessionSelect) return;
    if (app.state.sessions?.some(item => item.id === target)) {
      current.value = target;
      current.onchange();
    } else {
      document.querySelector("#session-switch-error").textContent = "目标会话已不在列表中，请重新选择。";
    }
  };
}

export function renderPlugins(app) {
  const plugins = extensionPlugins(app.state.status);
  const cards = visiblePluginCards(app.state.status);
  return `<header class="page-heading plugin-hub-heading">
    <div><h1>插件管理</h1><p>${plugins.length} 个扩展插件${cards.length !== plugins.length ? ` · ${cards.length} 个入口` : ""}</p></div>
    <div class="plugin-heading-actions">${pluginHibernationButton()}${pluginTimeoutsButton()}${scanConcurrencyButton()}${marketplaceButton()}${checkPluginsButton(app.state)}
      <a class="btn primary store-launch" href="#market" aria-haspopup="dialog" aria-controls="store-drawer">${icon("cube")}插件商店</a></div>
  </header>
  <section id="marketplace-panel" class="panel" aria-label="AI 商店权限" hidden></section>
  <section id="installed-plugins" aria-label="已安装插件">
    <div data-package-progress hidden></div>
    ${checkPluginsStatus(app.state)}
    <div data-official-read-status role="status"></div>
    <div class="plugin-grid">${cards.map(p => pluginCard(app.state.status, p, app.state)).join("")}</div>${plugins.length ? "" : '<div class="panel empty">尚未安装扩展插件</div>'}
  </section>
  <footer class="community-plugin-notice">
    <strong>社区插件免责声明</strong>
    <p>社区插件由第三方作者自由创作并维护。官方插件延续 WhaleLife 主干的设计风格和操作习惯，社区插件的使用体验可能与主干有所不同，请在安装前自行斟酌。</p>
    <p>商店审核仅覆盖所测版本和环境，WhaleLife 不保证社区插件的安全性或稳定性。遇到问题，可在商店的插件详情中点「反馈问题」联系作者。</p>
  </footer>`;
}
export function bindPlugins(app) {
  bindMarketplace(app);
  bindPluginActions(app);
  bindPluginUpdateCheck(app, app.content);
  bindPluginTimeouts(app);
  bindScanConcurrency(app);
  bindPluginHibernation(app);
  bindManagementIcons(app);
}

export function renderChat(app) {
  const model = activeChat(app);
  const personaName = app.state.status.personaName || "助手";
  const target = JSON.stringify([app.generation, app.state.session, app.state.status.persona, model?.id]);
  return `<div class="page-heading"><div><div class="eyebrow">PLAYGROUND</div><h1>和${e(personaName)}聊聊</h1><p>测试当前人格的回复，也可以要求记下一条事实。</p></div><div class="heading-actions"><button type="button" class="btn small" id="chat-history">${icon("search")}查找记录</button><button type="button" class="btn small" id="rename-session" title="给这个会话改名">${icon("edit")}改名</button><a class="btn" href="#bindings">当前会话：${e(sessionName(app.state))} ${icon("sliders")}</a></div></div><section class="panel chat-panel"><div class="chat-header">${personaAvatarMarkup(app.state, { activeFallback: true, className: "avatar" })}<div><h3>${e(app.state.status.personaName || "鲸鲸")}</h3><small>${e(model?.name || "请先选择对话模型")} <span>·</span> ${e(app.state.status.persona)}</small></div><div class="spacer"></div><a href="#bindings" class="btn small link">更换模型 ${icon("sliders")}</a></div><div id="chat-context">${renderContextMeter(app.state.sessionContext, true)}</div><div class="chat-body"><div id="chat-rail" class="chat-rail" role="navigation" aria-label="会话导航" hidden></div><div id="messages" class="messages" aria-live="polite"></div></div><div id="nudge-unsent" class="nudge-unsent" hidden></div><form id="chat-form" class="composer" data-chat-target="${e(target)}"><textarea id="chat-input" aria-label="聊天消息" placeholder="和${e(personaName)}说点什么…" rows="2"></textarea><div id="composer-images" class="composer-images" hidden></div><div class="composer-footer"><small>Enter 发送 · Shift + Enter 换行</small><label class="btn small attach" title="添加图片（也可直接粘贴或拖进来）">图片<input id="image-input" type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label><button id="send" class="btn primary small" type="submit" ${!app.chatConnected || !model ? "disabled" : ""}>${app.state.chatBusy ? "补充" : "发送"} ${icon("send")}</button></div></form></section>`;
}

function refreshChatMessages(app) {
  app.refreshSessionContext();
  app.renderMessages();
  const historyBtn = document.querySelector("#chat-history");
  if (historyBtn) historyBtn.onclick = () => openHistory(app);
  const renameBtn = document.querySelector("#rename-session");
  if (renameBtn) renameBtn.onclick = () => app.renameSession();
}

// 切回聊天时历史可能在输入或按下发送键之后才返回。保留原表单及其事件，
// 让浏览器完成本次输入或点击。切换会话、人格、模型或重新登录仍整页重建。
export function refreshChat(app, markup) {
  const content = app.content;
  const form = content.querySelector("#chat-form");
  if (!form) return false;
  const template = content.ownerDocument.createElement("template");
  template.innerHTML = markup;
  const next = template.content;
  if (form.dataset.chatTarget !== next.querySelector("#chat-form").dataset.chatTarget) return false;
  for (const selector of [".page-heading", ".chat-header", "#chat-context"])
    content.querySelector(selector).replaceWith(next.querySelector(selector));
  const input = form.querySelector("#chat-input");
  input.placeholder = next.querySelector("#chat-input").placeholder;
  refreshChatMessages(app);
  app.updateChatControls();
  return true;
}

export function bindChat(app) {
  refreshChatMessages(app);
  const input = document.querySelector("#chat-input");
  const session = app.state.session;
  input.value = app.state.chatDraft || "";
  input.oninput = () => app.editChatDraft(input.value);
  app.bindImageComposer();
  input.onkeydown = (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (event.repeat) return;
      document.querySelector("#chat-form").requestSubmit();
    }
  };
  document.querySelector("#chat-form").onsubmit = (event) => {
    event.preventDefault();
    if (app.sessionChanging || app.state.session !== session) return;
    app.sendMessage();
  };
}

export function renderLogs(app) {
  return `<div class="page-heading"><div><div class="eyebrow">OBSERVABILITY</div><h1>运行日志</h1><p>与启动窗口同源的实时日志，最近 1000 条。</p></div><div class="heading-actions"><button type="button" class="btn small" id="log-tool-failures">${icon("info")}工具诊断</button><span class="badge ${app.logConnected ? "green" : ""}"><i class="status-dot"></i>${app.logConnected ? "实时连接" : "等待连接"}</span></div></div><section class="panel panel-body"><div class="logs-toolbar"><div class="search-wrap">${icon("search")}<input type="search" id="log-search" aria-label="搜索日志" placeholder="搜索日志内容…" value="${e(app.state.logSearch || "")}"></div><select id="log-level" aria-label="日志级别">${[
    ["all", "所有级别"],
    ["INFO", "INFO"],
    ["WARN", "WARN"],
    ["ERROR", "ERROR"],
    ["DEBUG", "DEBUG"],
  ]
    .map(
      ([value, label]) =>
        `<option value="${value}" ${(app.state.logLevel || "all") === value ? "selected" : ""}>${label}</option>`,
    )
    .join(
      "",
    )}</select><div class="spacer"></div><label class="checkbox-label" style="margin:0"><input type="checkbox" id="log-follow" ${app.state.logFollow ? "checked" : ""}>跟随最新</label><button id="log-export" class="btn small">${icon("download")}导出当前日志</button></div><div id="log-output" class="log-output" role="log" aria-label="实时日志"></div><div id="log-meta" class="log-meta"></div></section>`;
}
export function bindLogs(app) {
  const diagnostics = document.querySelector("#log-tool-failures");
  if (diagnostics) diagnostics.onclick = () => openHistory(app, { diagnostics: true });
  const update = () => {
    app.state.logSearch = document.querySelector("#log-search").value;
    app.state.logLevel = document.querySelector("#log-level").value;
    app.state.logFollow = document.querySelector("#log-follow").checked;
    app.renderLogs();
  };
  document.querySelector("#log-search").oninput = update;
  document.querySelector("#log-level").onchange = update;
  document.querySelector("#log-follow").onchange = update;
  document.querySelector("#log-export").onclick = () => {
    const url = URL.createObjectURL(
      new Blob([app.filteredLogs().join("\n")], {
        type: "text/plain;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "whalelife-logs.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  app.renderLogs();
}
