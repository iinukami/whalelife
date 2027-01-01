/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { api, escapeHTML as e, extensionPlugins } from "./api.js";
import { icon } from "./icons.js";
import { cancelPluginSettingsOpen } from "./plugin-timeouts.js";

const endpoint = "/api/plugin-hibernation";
const currentButton = app => app.content.querySelector?.("#plugin-hibernation-open");

export function pluginHibernationButton() {
  return `<button type="button" id="plugin-hibernation-open" class="btn small" aria-haspopup="dialog" disabled>${icon("sliders")}插件休眠</button>`;
}

function memoryLabel(plugin) {
  if (plugin?.state === "sleeping") return "内存已释放";
  if (plugin?.state === "inactive") return "内存 —";
  if (!Number.isFinite(plugin?.rssBytes) || plugin.rssBytes <= 0) return "内存暂无数据";
  return `内存 ${(plugin.rssBytes / 1048576).toFixed(1)} MiB`;
}

// 休眠只影响进程标记，不改变插件的启用状态和操作入口。
function showSnapshot(app, button, data) {
  const plugins = new Map(data.plugins.map(p => [p.id, p]));
  for (const node of app.content.querySelectorAll("[data-plugin-rss]")) {
    node.textContent = memoryLabel(plugins.get(node.dataset.pluginRss));
  }
  const labels = { sleeping: "休眠中", waking: "唤醒中", "sleeping-pending": "正在休眠", running: "运行中", inactive: "未运行" };
  for (const node of app.content.querySelectorAll("[data-plugin-process]")) {
    const state = plugins.get(node.dataset.pluginProcess)?.state;
    if (!state) continue;
    node.textContent = labels[state];
    node.className = "badge " + (state === "running" ? "green" : state === "inactive" ? "" : "purple");
  }
  button.innerHTML = `${icon("sliders")}插件休眠 · ${data.enabled ? "开" : "关"}`;
  button.disabled = false;
  button.onclick = () => openSettings(app, button, data);
}

// 闲置时间三档：跟随全局 / 出厂默认（plugin.yaml 的 hibernation.idleMinutes 或 idleSeconds）/ 自定义。
// 现代宿主（快照带 idleSecondsByPlugin 或 idleSeconds）另给单位：分钟 1–1440 或秒 1–86400。
const isModern = data => data.idleSecondsByPlugin !== undefined || data.idleSeconds !== undefined;
const globalIdle = data => Number.isFinite(data.idleSeconds) ? { value: data.idleSeconds, unit: "seconds" } : { value: data.idleMinutes, unit: "minutes" };
const unitName = unit => unit === "seconds" ? "秒" : "分钟";

function idleControls(id, plugin, data) {
  const setting = data.idleMinutesByPlugin?.[id];
  const customSeconds = data.idleSecondsByPlugin?.[id];
  const mode = setting?.mode === "custom" ? "custom" : setting?.mode === "plugin" ? "plugin" : "global";
  const factorySeconds = Number.isFinite(plugin.pluginIdleSeconds) ? plugin.pluginIdleSeconds : null;
  const factoryMinutes = Number.isFinite(plugin.pluginIdleMinutes) ? plugin.pluginIdleMinutes : null;
  const factory = factorySeconds !== null ? { value: factorySeconds, unit: "seconds" }
    : factoryMinutes !== null ? { value: factoryMinutes, unit: "minutes" } : null;
  // 选过「出厂默认」但插件这份版本暂时没声明：仍保留这一档、注明暂用全局，保存时不当成「跟随全局」删掉；
  // 插件恢复声明后原选择照旧生效。
  const pending = mode === "plugin" && factory === null;
  const g = globalIdle(data);
  const options = [
    `<option value="global"${mode === "global" ? " selected" : ""}>跟随全局</option>`,
    ...(factory === null && !pending ? [] : [`<option value="plugin"${mode === "plugin" ? " selected" : ""}>${pending ? `出厂默认（暂用全局 ${e(g.value)} ${unitName(g.unit)}）` : "出厂默认"}</option>`]),
    `<option value="custom"${mode === "custom" ? " selected" : ""}>自定义</option>`,
  ];
  const unit = mode === "custom" ? (customSeconds !== undefined ? "seconds" : "minutes") : mode === "plugin" ? (factory?.unit ?? g.unit) : g.unit;
  const shown = mode === "custom" ? (customSeconds !== undefined ? customSeconds : setting.idleMinutes) : mode === "plugin" ? (factory?.value ?? g.value) : g.value;
  const unitSelect = isModern(data)
    ? `<select name="idleUnitFor:${e(id)}" data-hibernation-unit="${e(id)}" aria-label="闲置时间单位"${mode === "custom" ? "" : " disabled"}><option value="minutes"${unit === "minutes" ? " selected" : ""}>分</option><option value="seconds"${unit === "seconds" ? " selected" : ""}>秒</option></select>`
    : '<span class="hibernation-unit">分</span>';
  return `<span class="hibernation-idle"><select name="idleMode:${e(id)}" data-hibernation-mode="${e(id)}" data-hibernation-default="${factory ? e(factory.value) : ""}" data-hibernation-default-unit="${factory ? e(factory.unit) : ""}" aria-label="闲置时间">${options.join("")}</select>
    <span class="hibernation-minutes"><input type="number" min="1" max="${unit === "seconds" ? 86400 : 1440}" step="1" name="idleMinutesFor:${e(id)}" value="${e(shown)}" aria-label="自定义闲置时间" title="自定义闲置时间（分钟 1–1440，秒 1–86400）"${mode === "custom" ? "" : " disabled"}>${unitSelect}</span></span>`;
}

function bindIdleModes(app) {
  const root = app.content.ownerDocument?.getElementById?.("plugin-hibernation-options");
  const selects = root?.querySelectorAll?.("select[data-hibernation-mode]");
  if (!selects?.length) return;
  const global = root.querySelector?.("input[name=idleMinutes]");
  const globalUnit = root.querySelector?.("select[name=idleUnit]");
  const field = select => root.querySelector(`input[name="idleMinutesFor:${select.dataset.hibernationMode}"]`);
  const unitField = select => root.querySelector(`select[data-hibernation-unit="${select.dataset.hibernationMode}"]`);
  // 本次在「自定义」里填过的数及单位：切走再切回来还留着。
  const drafts = new Map();
  const range = (input, unit) => { if (input) input.max = unit === "seconds" ? "86400" : "1440"; };
  const sync = select => {
    const input = field(select);
    if (!input) return;
    const unit = unitField(select);
    const mode = select.value;
    input.disabled = mode !== "custom";
    if (unit) unit.disabled = mode !== "custom";
    // 非自定义时，数字框显示这一档实际会用到的值：出厂默认取插件声明值（缺声明时暂用全局），跟随全局取全局框当前值。
    if (mode === "plugin") {
      input.value = select.dataset.hibernationDefault || (global?.value ?? "");
      if (unit) unit.value = select.dataset.hibernationDefaultUnit || globalUnit?.value || "minutes";
    } else if (mode === "global") {
      input.value = global?.value ?? "";
      if (unit) unit.value = globalUnit?.value ?? "minutes";
    } else if (drafts.has(select)) {
      const draft = drafts.get(select);
      input.value = draft.value;
      if (unit) unit.value = draft.unit;
    }
    range(input, unit ? unit.value : "minutes");
  };
  for (const select of selects) {
    const input = field(select);
    const unit = unitField(select);
    // 已保存的自定义值先记进草稿：没改数字就切走再切回，不至于被全局值顶掉。
    if (input && select.value === "custom") drafts.set(select, { value: input.value, unit: unit ? unit.value : "minutes" });
    input?.addEventListener?.("input", () => { if (select.value === "custom") drafts.set(select, { value: input.value, unit: unit ? unit.value : "minutes" }); });
    unit?.addEventListener?.("change", () => {
      if (select.value !== "custom") return;
      drafts.set(select, { value: input?.value ?? "", unit: unit.value });
      range(input, unit.value);
    });
    select.addEventListener("change", () => sync(select));
  }
  const syncGlobals = () => {
    // 换了单位，全局数字框的上限跟着变（分钟 1440 / 秒 86400）。
    if (global) global.max = globalUnit?.value === "seconds" ? "86400" : "1440";
    for (const select of selects) {
      const input = field(select);
      const unit = unitField(select);
      if (select.value === "global") {
        if (input) input.value = global?.value ?? "";
        if (unit) unit.value = globalUnit?.value ?? "minutes";
        range(input, unit ? unit.value : "minutes");
      } else if (select.value === "plugin" && !select.dataset.hibernationDefault) {
        // 「出厂默认（暂用全局）」：数字框、单位和那一档的文字都跟着全局框走，别停在打开时的旧值。
        if (input) input.value = global?.value ?? "";
        if (unit) unit.value = globalUnit?.value ?? "minutes";
        if (input) range(input, unit ? unit.value : (globalUnit?.value ?? "minutes"));
        const option = [...(select.options ?? [])].find?.(item => item.value === "plugin");
        if (option) option.textContent = `出厂默认（暂用全局 ${global?.value ?? ""} ${unitName(globalUnit?.value === "seconds" ? "seconds" : "minutes")}）`;
      }
    }
  };
  global?.addEventListener?.("input", syncGlobals);
  globalUnit?.addEventListener?.("change", syncGlobals);
}

// 搜索框：按插件名或 id 过滤候选行；被隐藏的行不卸载控件，表单里已填的内容照旧留用。
function bindFilter(app) {
  const root = app.content.ownerDocument?.getElementById?.("plugin-hibernation-options");
  const search = root?.querySelector?.("#plugin-hibernation-search");
  if (!search) return;
  const items = [...root.querySelectorAll(".hibernation-item")];
  const details = root.querySelector(".hibernation-unavailable");
  const noMatch = root.querySelector("#plugin-hibernation-nomatch");
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    let shown = 0, inDetails = 0;
    for (const item of items) {
      const name = item.querySelector(".hibernation-name");
      const hit = !q || (name?.textContent || "").toLowerCase().includes(q);
      item.hidden = !hit;
      if (!hit) continue;
      shown++;
      if (details?.contains?.(item)) inDetails++;
    }
    if (details && q && inDetails > 0) details.open = true;
    if (noMatch) noMatch.hidden = !(q && shown === 0);
  };
  search.addEventListener("input", apply);
  // 搜索框在表单里，回车默认会提交整张表单；这里只当作确认筛选。
  search.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    apply();
  });
}

function settingsBody(data, names) {
  const choices = [], unavailable = [];
  const alwaysOn = new Set(data.alwaysOn);
  for (const plugin of data.plugins) {
    const { id, eligible, reason, parent } = plugin;
    const name = names.get(id);
    const title = name && name !== id ? `${e(name)} <code>${e(id)}</code>` : e(id);
    // 子插件标一个「子插件」，一眼看出它不是顶层
    const mark = parent ? ` <small class="hibernation-parent" title="子插件，属于 ${e(parent)}">子插件</small>` : "";
    if (eligible) {
      choices.push(`<div class="hibernation-item"><span class="hibernation-meta"><span class="hibernation-name">${title}${mark}</span><label class="hibernation-always"><input type="checkbox" name="alwaysOn" value="${e(id)}" ${alwaysOn.has(id) ? "checked" : ""}><span>保持常驻</span></label></span>${idleControls(id, plugin, data)}</div>`);
    } else {
      unavailable.push(`<div class="hibernation-item"><span class="hibernation-meta"><span class="hibernation-name">${title}${mark}</span><small class="pref-description">${e(reason || "当前不支持休眠")}</small></span></div>`);
    }
  }
  return `<fieldset id="plugin-hibernation-options">
    <label class="pref-row"><span><span class="pref-title">空闲时自动休眠</span>
      <span class="pref-description">仅释放支持休眠的插件进程。下次使用时自动唤醒，首次响应可能稍慢。已停用的插件不会被唤醒。</span></span>
      <input class="pref-toggle" type="checkbox" role="switch" name="enabled" ${data.enabled ? "checked" : ""}></label>
    <label class="pref-row"><span><span class="pref-title">闲置时间</span><span class="pref-description">${isModern(data) ? "分钟可填 1–1440 的整数（默认 5）；秒可填 1–86400 的整数。秒级阈值每次唤醒都要重建进程，别设得比常用调用间隔还短。" : "可填 1–1440 的整数，默认 5 分钟。"}</span></span>
      <span class="hibernation-global"><input type="number" min="1" max="${globalIdle(data).unit === "seconds" ? 86400 : 1440}" step="1" name="idleMinutes" required value="${e(globalIdle(data).value)}">${isModern(data) ? `<select name="idleUnit" aria-label="闲置时间单位"><option value="minutes"${globalIdle(data).unit === "minutes" ? " selected" : ""}>分</option><option value="seconds"${globalIdle(data).unit === "seconds" ? " selected" : ""}>秒</option></select>` : '<span class="hibernation-unit">分</span>'}</span></label>
    ${choices.length ? `<div class="hibernation-filter"><h3 class="pref-title">可休眠的插件</h3>
      <input type="search" id="plugin-hibernation-search" placeholder="搜索插件名或 id" aria-label="搜索插件（按名称或 id 过滤）" autocomplete="off"></div>
      <p class="pref-description">每个可休眠插件的闲置时间可选：跟随全局、出厂默认（插件自带的阈值）或自定义（分钟或秒）。勾「保持常驻」后，即使开启自动休眠也不会休眠。</p>
      <div class="hibernation-list">${choices.join("")}</div>` : '<p class="pref-description">当前没有可休眠的插件。</p>'}
    ${unavailable.length ? `<details class="hibernation-unavailable"><summary>暂不参与休眠（${unavailable.length}）</summary><div class="hibernation-list">${unavailable.join("")}</div></details>` : ""}
    ${choices.length ? '<p id="plugin-hibernation-nomatch" class="pref-description" hidden>没有匹配的插件。</p>' : ""}
    <p class="pref-description">内存为插件进程的常驻内存（RSS），不含外部程序。点击页面顶部刷新可更新读数。</p>
  </fieldset>`;
}

function openSettings(app, button, data) {
  cancelPluginSettingsOpen(app);
  const names = new Map(extensionPlugins(app.state.status).map(p => [p.id, p.name]));
  const editable = new Set(data.plugins.filter(p => p.eligible).map(p => p.id));
  const optionsRoot = () => app.content.ownerDocument?.getElementById?.("plugin-hibernation-options");
  // 校验失败的那一行可能被搜索框藏起来了：清掉筛选并聚焦，用户才看得到要改哪一格。
  const revealRow = id => {
    const root = optionsRoot();
    const search = root?.querySelector?.("#plugin-hibernation-search");
    if (search && search.value) {
      search.value = "";
      search.dispatchEvent?.(new Event("input", { bubbles: true }));
    }
    const input = root?.querySelector?.(`input[name="idleMinutesFor:${id}"]`);
    input?.focus?.();
    input?.select?.();
  };
  app.dialog("插件休眠", settingsBody(data, names), async form => {
    const modern = isModern(data);
    const unit = modern && String(form.get("idleUnit") || "minutes") === "seconds" ? "seconds" : "minutes";
    const idleValue = Number(form.get("idleMinutes"));
    if (!Number.isInteger(idleValue) || idleValue < 1 || idleValue > (unit === "seconds" ? 86400 : 1440))
      throw Error(unit === "seconds" ? "请填写 1–86400 之间的整数秒。" : "请填写 1–1440 之间的整数分钟。");
    // 未安装、已停用或暂不支持休眠的插件没有可编辑项，原有偏好随版本一起提交。
    const alwaysOn = data.alwaysOn.filter(id => !editable.has(id));
    alwaysOn.push(...form.getAll("alwaysOn").filter(id => editable.has(id)));
    const idleMinutesByPlugin = {};
    const idleSecondsByPlugin = {};
    for (const [id, setting] of Object.entries(data.idleMinutesByPlugin ?? {})) if (!editable.has(id)) idleMinutesByPlugin[id] = setting;
    for (const [id, seconds] of Object.entries(data.idleSecondsByPlugin ?? {})) if (!editable.has(id)) idleSecondsByPlugin[id] = seconds;
    for (const id of editable) {
      const mode = String(form.get(`idleMode:${id}`) || "global");
      if (mode === "plugin") idleMinutesByPlugin[id] = { mode: "plugin" };
      else if (mode === "custom") {
        const rowUnit = modern && String(form.get(`idleUnitFor:${id}`) || "minutes") === "seconds" ? "seconds" : "minutes";
        const raw = form.get(`idleMinutesFor:${id}`);
        const value = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
        if (!Number.isInteger(value) || value < 1 || value > (rowUnit === "seconds" ? 86400 : 1440)) {
          revealRow(id);
          throw Error(`「${names.get(id) || id}」的自定义闲置时间须为 ${rowUnit === "seconds" ? "1–86400 之间的整数秒" : "1–1440 之间的整数分钟"}。`);
        }
        if (rowUnit === "seconds") {
          // 旧版只认 idleMinutesByPlugin：兼容分钟向上取整，精确秒数另存平级 idleSecondsByPlugin
          idleMinutesByPlugin[id] = { mode: "custom", idleMinutes: Math.max(1, Math.ceil(value / 60)) };
          idleSecondsByPlugin[id] = value;
        } else idleMinutesByPlugin[id] = { mode: "custom", idleMinutes: value };
      }
    }
    const options = app.content.ownerDocument.getElementById("plugin-hibernation-options");
    options.disabled = true;
    try {
      const payload = { revision: data.revision, enabled: form.has("enabled"), alwaysOn,
        idleMinutes: unit === "seconds" ? data.idleMinutes : idleValue, idleMinutesByPlugin };
      // 秒级字段只有新版宿主才认（快照里有）：旧宿主只发生它认识的。
      if (modern) {
        payload.idleSeconds = unit === "seconds" ? idleValue : null;
        payload.idleSecondsByPlugin = idleSecondsByPlugin;
      }
      const saved = await app.savePluginSettings(endpoint, payload);
      if (currentButton(app) === button) showSnapshot(app, button, saved);
      else if (currentButton(app)) void bindPluginHibernation(app);
      app.toast("插件休眠设置已保存");
    } finally {
      options.disabled = false;
    }
  });
  // 浏览器原生校验遇到被搜索隐藏的无效控件时只写一行控制台、点了保存没反应；改由提交回调统一校验并提示。
  const dialogForm = app.content.ownerDocument?.getElementById?.("dialog-form");
  if (dialogForm) dialogForm.noValidate = true;
  bindIdleModes(app);
  bindFilter(app);
}

// 只在进入或刷新插件页时读取。迟到的响应不能覆盖重新进入的页面或已打开的表单。
const reads = new WeakMap();
export async function bindPluginHibernation(app) {
  const button = currentButton(app);
  if (!button) return;
  const read = Symbol();
  reads.set(button, read);
  const current = () => currentButton(app) === button && reads.get(button) === read;
  button.disabled = true;
  try {
    const data = await api(endpoint);
    if (current()) showSnapshot(app, button, data);
  } catch (error) {
    if (!current()) return;
    if (error.status === 404) { button.hidden = true; return; }
    button.textContent = "重试读取休眠和内存";
    button.disabled = false;
    button.onclick = () => bindPluginHibernation(app);
  }
}
