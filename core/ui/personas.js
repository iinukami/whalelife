/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { api, escapeHTML as e } from "./api.js";
import { icon } from "./icons.js";
import { imageFileToAvatarPng, AVATAR_WIDTH, AVATAR_HEIGHT } from "./avatar-image.js";
import { bindPersonaTransfer, checkPersonaEdits, markPersonaEdit, watchEditors } from "./persona-transfer.js";

const savedStatus = active => active ? "已保存 · 当前聊天正在使用" : "已保存 · 尚未指定为聊天人格";

// 头像也是人格草稿的一部分：选图成功/移除后即使没有文字内容，也应视为未保存修改。
function avatarPending(draft) {
  return !!draft && (draft.avatarPngBase64 !== undefined || draft.avatarProcessing === true);
}
function newDraftDirty(draft) {
  return !!(String(draft?.name || "").trim() || draft?.model || String(draft?.prompt || "").trim() || avatarPending(draft));
}

// 恢复会替换人格文件，配置版本却可能不变。保留草稿及其读取时的版本，
// 让保存时仍能发现正文冲突。恢复前在途的读取不得重新填回旧副本。
export function invalidateRestoredPersonas(s) {
  s.personaRestoreEpoch = (s.personaRestoreEpoch || 0) + 1;
  invalidateSavedPersonas(s);
}

function cleanEditor(s, id, draft) {
  return draft && id !== "new" && draft !== s.personaSaving && !draft.dirty && !avatarPending(draft);
}

// 只改正文不会改变配置版本。重新进入或主动刷新时只丢弃可重读的副本。
export function invalidateSavedPersonas(s) {
  s.personaLoading = null;
  s.personaLoadError = "";
  for (const [id, draft] of Object.entries(s.personaDrafts || {})) {
    if (cleanEditor(s, id, draft)) delete s.personaDrafts[id];
  }
}

// 切回窗口时不重绘未变化的表单，也不干扰读取期间开始的输入。
export async function checkPersonaOnFocus(app) {
  const s = app.state, id = s.personaSelection, draft = s.personaDrafts?.[id];
  if (s.page !== "personas" || s.personaLoading || !cleanEditor(s, id, draft)) return;
  const file = await api("/api/persona?id=" + encodeURIComponent(id));
  if (s.page !== "personas" || s.personaSelection !== id || s.personaLoading ||
      s.personaDrafts[id] !== draft || !cleanEditor(s, id, draft) || file.revision === draft.revision) return;
  delete s.personaDrafts[id];
  app.render();
}

function savedEditor(file, meta, configRevision) {
  const saved = { ...file, name: meta.name, model: meta.model || "" };
  return { ...saved, saved, configRevision, dirty: false };
}

// 同一窗口保存 A 可能更新整份配置。B 的配置版本只跟随这一次已确认的变更，
// 正文版本仍用读取 B 时的值，让服务端能发现另一窗口对 B 的修改。
function syncOtherDrafts(state, before, result) {
  const after = result.config;
  if (before.revision === after.revision || state.config.revision !== after.revision) return;
  const advance = (id, draft) => {
    if (id === result.persona.id || draft.configRevision !== before.revision) return;
    if (id !== "new") {
      const old = before.personas.find(p => p.id === id);
      const current = after.personas.find(p => p.id === id);
      if (!old || !current || old.name !== current.name || old.model !== current.model) return;
    }
    draft.configRevision = after.revision;
  };
  for (const [id, draft] of Object.entries(state.personaDrafts)) advance(id, draft);
  if (state.personaLoading) advance(state.personaLoading.id, state.personaLoading);
}

export function syncPersonaBinding(app, before) {
  const s = app.state, { config, personaDrafts } = s;
  if (!personaDrafts || JSON.stringify(before.personas) !== JSON.stringify(config.personas)) return;
  // 只接续本窗口保存前的配置版本。正文仍须用读取时的独立版本校验。
  for (const draft of [s.personaLoading, ...Object.values(personaDrafts)])
    if (draft?.configRevision === before.revision) draft.configRevision = config.revision;
  if (s.page === "personas") refreshPersonaStatus(app);
}

export function refreshPersonaStatus(app, saved) {
  const s = app.state, { config, personaDrafts, personaSelection: id } = s;
  // 当前聊天人格可以变化，正在编辑的人格和输入框保持原样。
  const root = app.content, active = config.activePersona;
  const savedMeta = saved ? config.personas.find(p => p.id === saved.id) : null;
  const heading = root.querySelector(".page-heading strong");
  if (heading) heading.textContent = config.personas.find(p => p.id === active)?.name || "未指定";
  for (const row of root.querySelectorAll("[data-persona]")) {
    if (row.dataset.persona === saved?.id) {
      const avatar = row.querySelector(".avatar");
      if (avatar?.classList && typeof avatar.innerHTML === "string") {
        if (savedMeta?.avatar) {
          avatar.classList.remove("default");
          avatar.innerHTML = `<img src="${e(savedMeta.avatar)}" alt="" data-avatar-fallback="1">`;
        } else {
          avatar.classList.add("default");
          avatar.innerHTML = `<img src="${DEFAULT_AVATAR}" alt="">`;
        }
      } else if (avatar) avatar.textContent = saved.name.slice(0, 1);
      row.querySelector("strong").textContent = saved.name;
    }
    row.querySelector("small").textContent = row.dataset.persona === active ? "当前聊天人格" : "未启用";
  }
  const form = root.querySelector("#persona-form"), draft = personaDrafts[id];
  if (!form || !draft) return;
  if (draft.configRevision === config.revision) form.querySelector(".configuration-warning")?.remove();
  if (id === "new") return;
  const protectedPersona = id === active || config.personas.length <= 1;
  root.querySelector("[data-test-persona]").hidden = id !== active;
  root.querySelector("[data-delete-hint]").hidden = !protectedPersona;
  const remove = root.querySelector("[data-delete-persona]");
  if (s.personaSaving === draft) {
    if (protectedPersona) remove.dataset.keepDisabled = "true";
    else delete remove.dataset.keepDisabled;
  } else {
    remove.disabled = protectedPersona;
    if (!draft.dirty) form.querySelector("#persona-save-state").textContent = savedStatus(id === active);
  }
}

const DEFAULT_AVATAR = "/ui/default-avatar.png";

export function renderPersonas(app) {
  const c = app.state.config;
  app.state.personaDrafts ||= {};
  const creating = app.state.personaSelection === "new";
  const p =
    c.personas.find((p) => p.id === app.state.personaSelection) ||
    c.personas.find((p) => p.id === c.activePersona) ||
    c.personas[0];
  const selected = creating ? "new" : p?.id;
  app.state.personaSelection = selected;
  const d = app.state.personaDrafts[selected];
  const current = c.personas.find((p) => p.id === c.activePersona);
  const protectedPersona = selected === c.activePersona || c.personas.length <= 1;
  const models = c.models.filter(
    (m) =>
      m.type === "chat" &&
      (c.providers.find((p) => p.id === m.provider)?.protocol ?? "openai-compatible") === "openai-compatible" &&
      m.enabled &&
      !m.configuration_error &&
      c.providers.find((p) => p.id === m.provider)?.enabled,
  );
  const selectedPersona = creating ? undefined : p;
  const avatarSrc =
    d?.avatarPngBase64 === null
      ? DEFAULT_AVATAR
      : d?.avatarPreview || selectedPersona?.avatar || DEFAULT_AVATAR;
  const hasAvatar = d?.avatarPngBase64 === null ? false : Boolean(d?.avatarPngBase64 || selectedPersona?.avatar);
  const avatarBusy = d?.avatarProcessing === true;
  const reloading = selected && app.state.personaLoading?.id === selected;
  return `<div class="page-heading"><div><h1>人格配置</h1><p>当前聊天人格：<strong>${e(current?.name || "未指定")}</strong></p></div>
  <div class="heading-actions"><button class="btn" data-persona-transfer aria-haspopup="dialog">导入 / 导出</button><button class="btn primary" data-new-persona>${icon("plus")}新建人格</button></div></div><div class="persona-layout"><aside class="panel persona-list">${creating ? '<div class="connection-item active"><strong>新建人格 · 未保存</strong></div>' : ""}${c.personas.map((p) => `<button class="connection-item ${p.id === selected ? "active" : ""}" data-persona="${e(p.id)}"><span class="avatar${p.avatar ? "" : " default"}"><img src="${e(p.avatar || DEFAULT_AVATAR)}" alt=""${p.avatar ? ' data-avatar-fallback="1"' : ""}></span><span><strong>${e(p.name)}</strong><small>${p.id === c.activePersona ? "当前聊天人格" : "未启用"}</small></span></button>`).join("")}</aside><section class="panel persona-editor">${
    !selected
      ? '<div class="panel-body">点击“新建人格”开始。</div>'
      : !d
        ? `<div class="panel-body">${e(app.state.personaLoadError || "正在读取人格…")}<button class="btn small" data-reload-persona>重新读取</button></div>`
        : `
  <form id="persona-form"><div class="panel-header"><h2>${creating ? "新建人格" : e(d.name)}</h2><button type="button" class="btn small link" data-reload-persona>放弃修改</button></div>
  ${d.configRevision !== c.revision ? '<div class="configuration-warning">配置已有更新。请重新读取后再保存，当前输入尚未丢弃。</div>' : ""}
  <div class="persona-avatar-row"><label class="persona-avatar-pick" title="点击更换头像"><span class="persona-avatar${avatarSrc === DEFAULT_AVATAR ? " default" : ""}"><img src="${e(avatarSrc)}" alt="人设头像"${avatarSrc === DEFAULT_AVATAR ? "" : ' data-avatar-fallback="1"'}></span><input type="file" accept="image/*" data-avatar-file hidden></label><div class="persona-avatar-copy"><strong>头像</strong><p class="hint">点击头像更换图片：支持 JPG / PNG / WebP / GIF 等常见格式，会自动转成 PNG 并裁剪为 ${AVATAR_WIDTH}×${AVATAR_HEIGHT}；未设置时显示默认头像。</p>${avatarBusy ? '<p class="hint" id="persona-avatar-state" role="status">头像处理中，请稍候…</p>' : ""}<button type="button" class="btn small link" data-remove-avatar ${hasAvatar ? "" : "hidden"}>移除头像，恢复默认</button></div></div>
  <div class="persona-meta-fields"><label class="form-field"><span>人格名称</span><input name="name" required maxlength="100" placeholder="例如：写作助手" value="${e(d.name)}"></label><label class="form-field"><span>对话模型</span><select name="model"><option value="">跟随工作空间选择</option>${models.map((m) => `<option value="${e(m.id)}" ${m.id === d.model ? "selected" : ""}>${e(m.name)}</option>`).join("")}</select></label></div>
  <div class="persona-prompt-body"><label for="persona-prompt-text"><strong>人格内容</strong></label><p class="hint">具体写明身份、性格、回答方式和行为要求。这段内容会作为系统提示词发送给模型。</p><textarea id="persona-prompt-text" name="prompt" aria-label="人格内容" spellcheck="false" required placeholder="例如：你是一位严谨的写作助手。回答简洁，先给结论，再说明理由。">${e(d.prompt)}</textarea>
  <p class="form-error" id="persona-error" role="alert"></p><div class="persona-save-row row"><span class="muted" id="persona-save-state">${avatarBusy ? "头像处理中…" : d.dirty ? "有未保存的修改" : creating ? "新建人格（未填写内容）" : reloading ? "正在重新读取…" : savedStatus(selected === c.activePersona)}</span><div class="row"><button class="btn" type="submit" value="save"${avatarBusy ? " disabled" : ""}>保存</button><button class="btn primary" type="submit" value="activate"${avatarBusy ? " disabled" : ""}>${icon("check")}保存并启用</button></div></div><p class="hint persona-help">保存：保留配置。保存并启用：同时指定给聊天，保持当前会话不变。</p>
  ${creating ? "" : `<div class="row persona-save-row">
    <button type="button" class="btn small tonal" data-test-persona${selected === c.activePersona ? "" : " hidden"}>开始新会话测试</button>
    <div class="row"><small data-delete-hint${protectedPersona ? "" : " hidden"}>启用其他人格后可删除</small>
    <button type="button" class="btn small danger" data-delete-persona${protectedPersona ? " disabled" : ""}>删除人格</button></div>
  </div>`}</div></form>`
  }</section></div>`;
}
async function loadPersona(app, id) {
  if (app.state.personaLoading?.id === id) return;
  const loading = { id };
  app.state.personaLoading = loading;
  app.state.personaLoadError = "";
  try {
    await app.load();
    if (app.state.personaLoading !== loading) return;
    const p = app.state.config.personas.find((p) => p.id === id);
    if (!p) return;
    loading.configRevision = app.state.config.revision;
    const file = await api("/api/persona?id=" + encodeURIComponent(id));
    if (app.state.personaLoading !== loading) return;
    app.state.personaDrafts[id] = savedEditor(file, p, loading.configRevision);
  } catch (error) {
    if (app.state.personaLoading === loading) {
      // 重读失败时显示错误和重试入口，不把等待期间展示的旧副本标为已保存。
      if (cleanEditor(app.state, id, app.state.personaDrafts[id])) delete app.state.personaDrafts[id];
      app.state.personaLoadError = error.message;
    }
  } finally {
    if (app.state.personaLoading === loading) {
      app.state.personaLoading = null;
      if (app.state.page === "personas" && app.state.personaSelection === id) app.render();
    }
  }
}
function setSaving(form, saving) {
  for (const control of form.elements) {
    if (saving && control.disabled) control.dataset.keepDisabled = "true";
    control.disabled = saving || !!control.dataset?.keepDisabled;
    if (!saving && control.dataset) delete control.dataset.keepDisabled;
  }
  form.querySelector("#persona-save-state").textContent = saving ? "正在保存…" : "有未保存的修改";
}

function confirmDeletion(app, id, draft) {
  const s = app.state;
  const target = s.config.personas.find(p => p.id === id);
  if (!target || id === s.config.activePersona || s.config.personas.length <= 1) return;
  if (draft.dirty) return app.toast("请先保存或放弃该人格的修改，再删除。", true);
  if (s.personaSaving || s.personaLoading) return app.toast("请等待人格读写完成。", true);
  const { revision, configRevision } = draft;
  const duplicate = s.config.personas.some(p => p.id !== id && p.name === target.name);
  app.dialog(
    "删除人格？",
    `<p>确定删除「<strong>${e(target.name)}</strong>」${duplicate ? `（${e(id)}）` : ""} 吗？</p>
     <p>删除后无法在控制台撤销。已有聊天记录、记忆和人格原文文件都会保留。</p>`,
    async () => {
      await checkPersonaEdits(app, id, configRevision);
      if (s.page !== "personas" || s.personaSelection !== id || s.personaDrafts[id] !== draft ||
          s.personaSaving || s.personaLoading || s.config.revision !== configRevision)
        throw Error("当前人格或页面已变化，请重新确认。");
      const config = await api("/api/persona/delete", { id, revision, configRevision, confirmed: true });
      delete s.personaDrafts[id];
      if (s.personaSelection === id) s.personaSelection = config.activePersona;
      // Only this registration changed. Preserve unrelated edits and older conflicts.
      for (const other of Object.values(s.personaDrafts))
        if (other.configRevision === configRevision) other.configRevision = config.revision;
      s.config = config;
      if (s.page === "personas") app.render();
      app.toast("已删除人格，聊天记录和记忆已保留。");
    },
    "确认删除",
    true,
  );
}

export function bindPersonas(app) {
  const root = app.content;
  bindPersonaTransfer(app);
  root.querySelector("[data-new-persona]").onclick = () => {
    app.state.personaDrafts.new ||= {
      name: "",
      model: "",
      prompt: "",
      configRevision: app.state.config.revision,
      dirty: false,
    };
    app.state.personaSelection = "new";
    app.render();
  };
  root.querySelectorAll("[data-persona]").forEach(
    (b) =>
      (b.onclick = () => {
        app.state.personaSelection = b.dataset.persona;
        app.state.personaLoadError = "";
        const cached = app.state.personaDrafts[b.dataset.persona];
        if (cleanEditor(app.state, b.dataset.persona, cached))
          delete app.state.personaDrafts[b.dataset.persona];
        app.render();
      }),
  );
  const id = app.state.personaSelection,
    d = app.state.personaDrafts[id];
  if (!id) return;
  root.querySelector("[data-reload-persona]")?.addEventListener("click", () => {
    const reload = () => {
      if (id === "new") {
        delete app.state.personaDrafts.new;
        app.state.personaSelection = app.state.config.activePersona;
        app.render();
      } else {
        // 先回到上次读取的版本，等待服务器时可以继续写，不把已放弃的字段混进新稿。
        const current = app.state.personaDrafts[id];
        if (current && current === app.state.personaSaving) return;
        if (current?.saved)
          app.state.personaDrafts[id] = savedEditor(current.saved, current.saved, current.configRevision);
        else delete app.state.personaDrafts[id];
        void loadPersona(app, id);
        app.render();
      }
    };
    if (d?.dirty)
      app.dialog(
        "放弃当前修改？",
        "<p>重新读取已保存的人格配置。</p>",
        reload,
        "放弃修改",
      );
    else reload();
  });
  if (!d) {
    if (!app.state.personaLoadError) void loadPersona(app, id);
    return;
  }
  const form = root.querySelector("#persona-form");
  // 主动重读期间的新编辑仍属于用户实际看到的旧版本，不能接续迟到响应的版本。
  const cancelRead = () => {
    if (app.state.personaLoading?.id === id) app.state.personaLoading = null;
  };
  root.querySelector("[data-delete-persona]")?.addEventListener("click", () => confirmDeletion(app, id, d));
  // Navigation replaces the form. Only the draft being submitted stays locked.
  if (app.state.personaSaving === d) setSaving(form, true);
  form.oninput = (event) => {
    if (app.state.personaSaving === d) return;
    if (event?.target?.matches?.('input[type="file"]')) return;
    cancelRead();
    d.name = form.elements.name.value;
    d.model = form.elements.model.value;
    d.prompt = form.elements.prompt.value;
    d.dirty = id === "new" ? newDraftDirty(d) : true;
    markPersonaEdit(app, id);
    form.querySelector("#persona-save-state").textContent = d.dirty ? "有未保存的修改" : (app.state.personaSelection === "new" ? "新建人格（未填写内容）" : "已保存");
  };
  const renderEditor = () => {
    if (app.state.page === "personas" && app.state.personaSelection === id) app.render();
  };
  root.querySelector("[data-avatar-file]")?.addEventListener("change", async (event) => {
    const input = event.currentTarget;
    const file = input.files && input.files[0];
    if (!file) return;
    cancelRead();
    const avatarEpoch = app.state.personaRestoreEpoch;
    // 以最后一次选图/移除操作为准：每次操作递增令牌，迟到的读取结果直接丢弃。
    const token = (d.avatarToken || 0) + 1;
    d.avatarToken = token;
    d.avatarProcessing = true;
    renderEditor();
    try {
      const avatar = await imageFileToAvatarPng(file);
      if (d.avatarToken !== token || app.state.personaDrafts[id] !== d) return;
      d.avatarPngBase64 = avatar.base64;
      d.avatarPreview = avatar.dataUrl;
      d.avatarProcessing = false;
      d.dirty = id === "new" ? newDraftDirty(d) : true;
      markPersonaEdit(app, id);
      // 离开人格页后只更新原头像草稿，不能重绘当前页面而抹掉其他页面尚未保存的输入。
      renderEditor();
    } catch (error) {
      if (d.avatarToken !== token || app.state.personaDrafts[id] !== d) return;
      d.avatarProcessing = false;
      // 失败时保留选图前的头像、文字草稿与未保存状态，不额外标记修改。
      if (id === "new") d.dirty = newDraftDirty(d);
      else if (avatarEpoch !== app.state.personaRestoreEpoch && cleanEditor(app.state, id, d))
        delete app.state.personaDrafts[id];
      renderEditor();
      app.toast(error.message || "读取图片失败", true);
    }
  });
  root.querySelector("[data-remove-avatar]")?.addEventListener("click", () => {
    cancelRead();
    // 让仍在读取的旧选图结果失效；移除是用户最后一次操作。
    d.avatarToken = (d.avatarToken || 0) + 1;
    d.avatarProcessing = false;
    d.avatarPngBase64 = null;
    delete d.avatarPreview;
    d.dirty = id === "new" ? newDraftDirty(d) : true;
    markPersonaEdit(app, id);
    renderEditor();
  });
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (app.state.personaSaving) return;
    const activate = event.submitter?.value === "activate";
    const errorBox = form.querySelector("#persona-error");
    if (d.avatarProcessing) {
      errorBox.textContent = "头像正在处理中，请稍候再保存。";
      return;
    }
    if (activate && app.state.chatBusy) {
      errorBox.textContent = "请等待当前回复结束后切换人格。";
      return;
    }
    const payload = {
      id: id === "new" ? undefined : id,
      name: form.elements.name.value.trim(),
      model: form.elements.model.value || null,
      prompt: form.elements.prompt.value,
      revision: d.revision,
      configRevision: d.configRevision,
      activate,
      ...(d.avatarPngBase64 !== undefined ? { avatarPngBase64: d.avatarPngBase64 } : {}),
    };
    const submittedConfig = app.state.config;
    cancelRead();
    const submittedEpoch = app.state.personaRestoreEpoch;
    app.state.personaSaving = d;
    errorBox.textContent = "";
    setSaving(form, true);
    let result;
    try {
      result = await api("/api/persona/config", payload);
    } catch (error) {
      const current = app.state.personaSelection === id && app.state.personaDrafts[id] === d
        ? app.content.querySelector("#persona-form") : null;
      if (current) {
        setSaving(current, false);
        current.querySelector("#persona-error").textContent = error.message;
      } else app.toast(error.message, true);
      return;
    } finally {
      app.state.personaSaving = false;
    }
    // 保存已完成，但回执可能晚于恢复。先前提交的内容不能再标为当前正文。
    if (submittedEpoch !== app.state.personaRestoreEpoch) {
      const s = app.state;
      if (s.personaDrafts[id] === d) {
        delete s.personaDrafts[id];
        if (id === "new" && s.personaSelection === id) s.personaSelection = result.persona.id;
      }
      if (s.page === "personas") app.render();
      return;
    }
    // A refresh can observe A → B → A with the original revision hash.
    // Never replace a snapshot read during the save with its delayed receipt.
    if (app.state.config === submittedConfig) app.state.config = result.config;
    const savedId = result.persona.id;
    const editor = app.state.personaDrafts[savedId];
    if (!editor || editor === d) {
      app.state.personaDrafts[savedId] = savedEditor(result.persona, result.persona, result.config.revision);
    }
    if (id === "new" && app.state.personaDrafts.new === d) {
      delete app.state.personaDrafts.new;
      if (app.state.personaSelection === id) app.state.personaSelection = savedId;
    }
    const syncDrafts = () => {
      if (payload.configRevision === submittedConfig.revision)
        syncOtherDrafts(app.state, submittedConfig, result);
    };
    syncDrafts();
    // A status refresh failure cannot undo a completed create or make it retryable.
    try {
      await app.refreshStatus();
      const current = app.state.config;
      const active = app.state.status?.persona;
      // A concurrent refresh may also have read *before* the write. Resolve
      // conflicting snapshots with a read, unless a newer one arrives meanwhile.
      if (current.revision !== result.config.revision || (active && active !== current.activePersona)) {
        const latest = await api("/api/model-config");
        if (app.state.config === current) {
          app.state.config = latest;
          syncDrafts();
        }
      }
      const config = app.state.config;
      const confirmed = config.personas.find(p => p.id === config.activePersona);
      if (!activate || !confirmed) app.toast("人格已保存");
      else if (confirmed.id === savedId) app.toast(`已启用「${confirmed.name}」，继续使用当前会话`);
      else app.toast(`人格已保存，当前聊天人格为「${confirmed.name}」`);
    } catch {
      app.toast("人格已保存，刷新状态失败，请勿重复提交。", true);
    } finally {
      const s = app.state;
      // 保存回执到达时可能已在输入另一份草稿。只更新列表与状态，保留输入框和光标。
      if (s.page === "personas" && id !== "new" && s.personaSelection !== savedId &&
          s.config.revision === result.config.revision &&
          s.personaDrafts[s.personaSelection]?.configRevision === s.config.revision &&
          app.content.querySelector("#persona-form")) {
        watchEditors(app);
        refreshPersonaStatus(app, result.persona);
      } else if (s.page === "personas" || activate) app.render();
    }
  };
  root.querySelector("[data-test-persona]")?.addEventListener("click", async () => {
    if (id !== app.state.config.activePersona) return;
    if (d.dirty) {
      app.toast("请先保存修改，再测试人格。", true);
      return;
    }
    if (app.state.chatBusy) {
      app.toast("请等待当前回复结束。", true);
      return;
    }
    await app.newSession();
    location.hash = "chat";
  });
}
