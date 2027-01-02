/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { api, escapeHTML as e } from "./api.js";

const EDGE_LABELS = { related: "相关", cause: "因果", evolves: "演变", contradicts: "矛盾", "part-of": "组成" };
const KIND_LABELS = { fact: "事实", event: "经历", conclusion: "结论", message: "对话", diary: "日记", core: "笔记" };
const ACTION_LABELS = { share: "发布共享引用", unshare: "撤回共享引用", join: "加入共享空间", leave: "退出共享空间", revise: "修订原记忆正文", archive: "归档原记忆", restore: "恢复原记忆" };
const PALETTE = ["#6cc8ff", "#9b8cff", "#63e2b7", "#ffca6c", "#ff8da1", "#7de3f0", "#c0a0ff", "#a4e685", "#ffa66c", "#8fb0ff"];

let activeController = null;
let activeConfirm = null;
let dialogHooksBound = null;
let dialogGeneration = 0;
let cssLoaded = false;

/**
 * Every deliberate dismissal of the active dialog (cancel button, close button,
 * Esc/native cancel, backdrop click via app.closeDialog) invalidates its one-time
 * confirmation ticket. Listening to the queued `close` event is avoided on purpose:
 * an old dialog's close event can arrive after a newer preview is shown.
 * dialogGeneration also invalidates in-flight reloads so a late response can never
 * reopen a superseded editor or overwrite a newer draft.
 */
function bindDialogCancelHook(app) {
  if (dialogHooksBound === app) return;
  dialogHooksBound = app;
  const invalidateActive = () => {
    if (app.dialogBusy) return;
    dialogGeneration++;
    activeConfirm?.invalidate();
  };
  const origCloseDialog = app.closeDialog.bind(app);
  app.closeDialog = () => { invalidateActive(); return origCloseDialog(); };
  document.getElementById("dialog")?.addEventListener("cancel", invalidateActive, true);
}

function diffSummary(base, current) {
  let prefix = 0;
  while (prefix < base.length && prefix < current.length && base[prefix] === current[prefix]) prefix++;
  let suffix = 0;
  while (suffix < base.length - prefix && suffix < current.length - prefix
    && base[base.length - 1 - suffix] === current[current.length - 1 - suffix]) suffix++;
  const before = base.slice(prefix, base.length - suffix) || "（无）";
  const after = current.slice(prefix, current.length - suffix) || "（无）";
  return `共同前缀 ${prefix} 字、共同后缀 ${suffix} 字；变动片段：${e(before)} → ${e(after)}`;
}

function ensureCss() {
  if (cssLoaded || document.querySelector('link[data-starmap-css]')) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "/ui/starmap.css";
  link.dataset.starmapCss = "1";
  document.head.appendChild(link);
  cssLoaded = true;
}

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
function clusterColor(cluster) {
  return PALETTE[parseInt(hashText(String(cluster || "")), 36) % PALETTE.length];
}
function freshTab() {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function mountStarmap(app, host) {
  if (activeController) activeController.dispose();
  bindDialogCancelHook(app);
  ensureCss();
  const ctrl = {
    app, host, tab: freshTab(),
    spaces: [], maps: [], sessions: [], suggestions: [],
    spaceId: "", mapId: "", map: null, overview: null,
    view: "graph", layoutSeed: "", seedInput: "", queryInput: "", targetCount: 80,
    filter: "", selectedNode: null, selectedEdge: null, focusHops: 0,
    linkFrom: null, linkMode: false, cam: { yaw: 0.5, pitch: 0.25, zoom: 1, panX: 0, panY: 0 },
    drag: null, hovered: null, disposed: false, projected: new Map(), stars: [],
  };
  activeController = ctrl;

  ctrl.dispose = () => {
    if (ctrl.disposed) return;
    ctrl.disposed = true;
    activeConfirm?.invalidate();
    cancelAnimationFrame(ctrl.raf);
    window.removeEventListener("pointermove", ctrl.onPointerMove);
    window.removeEventListener("pointerup", ctrl.onPointerUp);
    if (activeController === ctrl) activeController = null;
  };
  ctrl.onPointerMove = (event) => {
    if (!ctrl.canvas || !ctrl.canvas.isConnected) { ctrl.dispose(); return; }
    if (!ctrl.drag) return;
    const dx = event.clientX - ctrl.drag.x, dy = event.clientY - ctrl.drag.y;
    if (ctrl.drag.button === 2 || ctrl.drag.pan || Math.abs(dx) + Math.abs(dy) > 3) ctrl.drag.moved = true;
    if (ctrl.drag.pan) { ctrl.cam.panX += dx; ctrl.cam.panY += dy; }
    else { ctrl.cam.yaw -= dx * 0.006; ctrl.cam.pitch = Math.max(-1.45, Math.min(1.45, ctrl.cam.pitch + dy * 0.006)); }
    ctrl.drag.x = event.clientX;
    ctrl.drag.y = event.clientY;
    draw(ctrl);
  };
  ctrl.onPointerUp = () => {
    if (ctrl.drag && ctrl.canvas) ctrl.canvas.classList.remove("dragging");
    ctrl.drag = null;
  };

  host.innerHTML = `
    <div class="starmap-wrap">
      <div class="starmap-controls">
        <strong>共享空间管理</strong>
        <button type="button" class="btn small primary" data-space-create>新建共享空间</button>
        <label>空间 <select data-st-space></select></label>
        <button type="button" class="btn small" data-st-view-graph>星图视图</button>
        <button type="button" class="btn small" data-st-view-list>完整列表</button>
        <button type="button" class="btn small" data-st-members>成员与加入</button>
        <button type="button" class="btn small" data-st-suggestions>建议队列 <span data-st-sg-count></span></button>
        <span class="spacer"></span>
        <span class="starmap-badge ok" data-st-effective>原生召回生效中</span>
      </div>
      <div class="starmap-controls" data-st-graph-toolbar>
        <label>星图 <select data-st-select></select></label>
        <button type="button" class="btn small primary" data-st-create>新建星图视图</button>
        <button type="button" class="btn small" data-st-regen>种子重生成</button>
        <button type="button" class="btn small" data-st-rename>重命名</button>
        <button type="button" class="btn small danger" data-st-delete>删除星图视图</button>
        <span class="spacer"></span>
        <label>布局种子 <input type="text" data-st-seed placeholder="留空用星图种子"></label>
        <button type="button" class="btn small" data-st-layout>重排预览</button>
        <button type="button" class="btn small" data-st-save-seed>保存布局种子</button>
      </div>
      <div class="starmap-note">连线只表示记忆之间的关联，不授予共享权限。加入空间、发布/撤回记忆、修订或归档原记忆，都需由你预览并确认后才会生效；独立事实不会自动共享，对话始终按原生规则召回。</div>
      <div class="starmap-body" data-st-graph-body>
        <div class="starmap-stage">
          <div class="starmap-overlay">
            <input type="search" data-st-filter placeholder="筛选星点标题/标签">
            <button type="button" data-st-link-toggle>连线模式</button>
            <button type="button" data-st-dedupe title="合并相似度≥0.82的重复星点，不动原共享引用">去重</button>
            <button type="button" data-st-reset-cam>复位视角</button>
          </div>
          <canvas data-st-canvas></canvas>
          <div class="starmap-hud">拖拽旋转 · 右键或Shift拖拽平移 · 滚轮缩放 · 单击看详情 · 双击复习加权</div>
        </div>
        <aside class="starmap-side">
          <div class="starmap-card" data-st-map-info></div>
          <div class="starmap-card" data-st-detail></div>
        </aside>
      </div>
      <div class="starmap-list-view" data-st-list-body hidden></div>
    </div>`;

  const $ = (sel) => host.querySelector(sel);
  ctrl.canvas = $("[data-st-canvas]");
  bindCanvas(ctrl);

  $("[data-st-space]").onchange = async (ev) => {
    ctrl.spaceId = ev.target.value || "";
    ctrl.mapId = "";
    ctrl.selectedNode = null;
    ctrl.selectedEdge = null;
    await reloadOverview(ctrl);
  };
  $("[data-space-create]").onclick = () => app.dialog(
    "新建共享空间",
    '<label>空间名称<input name="name" required maxlength="60" placeholder="例如：共同项目"></label><p class="muted">创建后再选择需要加入的会话，并到「成员与加入」逐一确认。星图视图只绑定已有空间。</p>',
    async (data) => {
      const created = await api("/api/memory/spaces", { name: data.get("name") });
      ctrl.spaceId = created.id;
      ctrl.mapId = "";
      await reloadOverview(ctrl);
      app.toast("共享空间已创建");
    },
    "创建空间",
  );
  $("[data-st-view-graph]").onclick = () => { ctrl.view = "graph"; renderPanel(ctrl); draw(ctrl); };
  $("[data-st-view-list]").onclick = () => { ctrl.view = "list"; renderPanel(ctrl); };
  $("[data-st-members]").onclick = () => showMembersDialog(ctrl);
  $("[data-st-suggestions]").onclick = () => showSuggestionsDialog(ctrl);
  $("[data-st-select]").onchange = async (ev) => {
    ctrl.mapId = ev.target.value || "";
    ctrl.selectedNode = null;
    ctrl.selectedEdge = null;
    ctrl.layoutSeed = "";
    await loadMap(ctrl);
  };
  $("[data-st-create]").onclick = () => showCreateDialog(ctrl);
  $("[data-st-regen]").onclick = () => showRegenerateDialog(ctrl);
  $("[data-st-rename]").onclick = () => showRenameDialog(ctrl);
  $("[data-st-delete]").onclick = () => {
    if (!ctrl.map) return;
    app.dialog("删除星图视图", `<p>确定删除星图「${e(ctrl.map.name)}」吗？</p><p class="muted">仅删除这张图的星点与连线；共享空间、成员和逐条共享引用完整保留，可在「完整列表」中继续撤回。</p>`, async () => {
      const res = await api("/api/memory/starmaps/delete", { id: ctrl.map.id });
      ctrl.mapId = ""; ctrl.map = null; ctrl.selectedNode = null;
      await reloadOverview(ctrl);
      app.toast(res.impact || "已删除星图视图");
    }, "删除星图视图", true);
  };
  $("[data-st-seed]").oninput = (ev) => { ctrl.seedInput = ev.target.value; };
  $("[data-st-layout]").onclick = () => { if (!ctrl.map) return; ctrl.layoutSeed = ctrl.seedInput; loadMap(ctrl); };
  $("[data-st-save-seed]").onclick = async () => {
    if (!ctrl.map) return;
    try {
      await api("/api/memory/starmaps/update", { id: ctrl.map.id, seed: ctrl.seedInput || ctrl.map.seed, revision: ctrl.map.revision });
      await loadMap(ctrl);
      app.toast("布局种子已保存");
    } catch (err) { app.toast(err.message, true); }
  };
  $("[data-st-filter]").oninput = (ev) => { ctrl.filter = ev.target.value.trim().toLowerCase(); draw(ctrl); };
  $("[data-st-link-toggle]").onclick = () => {
    ctrl.linkFrom = null;
    ctrl.linkMode = !ctrl.linkMode;
    $("[data-st-link-toggle]").classList.toggle("active", !!ctrl.linkMode);
    ctrl.canvas.classList.toggle("link-mode", !!ctrl.linkMode);
    draw(ctrl);
  };
  $("[data-st-dedupe]").onclick = async () => {
    if (!ctrl.map) return;
    try {
      const result = await api("/api/memory/starmaps/dedupe", { id: ctrl.map.id, revision: ctrl.map.revision });
      await loadMap(ctrl);
      app.toast(`去重完成：合并 ${result.removed} 颗星点；共享引用未变`);
    } catch (err) { app.toast(err.message, true); }
  };
  $("[data-st-reset-cam]").onclick = () => { ctrl.cam = { yaw: 0.5, pitch: 0.25, zoom: 1, panX: 0, panY: 0 }; draw(ctrl); };

  host.addEventListener("click", (event) => {
    const target = event.target.closest?.("[data-st-action]");
    if (!target || ctrl.disposed) return;
    handlePanelAction(ctrl, target.dataset.stAction, target.dataset.stId || "").catch((err) => app.toast(err.message, true));
  });

  reloadOverview(ctrl).catch((err) => {
    if (!ctrl.disposed) host.insertAdjacentHTML("beforeend", `<p class="form-error">星图加载失败：${e(err.message)}</p>`);
  });
}

async function loadOverviewData(ctrl) {
  const [spaces, maps, suggestions, sessions] = await Promise.all([
    api("/api/memory/starmaps/spaces"),
    api("/api/memory/starmaps"),
    api("/api/memory/starmaps/suggestions").catch(() => []),
    api("/api/memory/starmaps/sessions").catch(() => []),
  ]);
  if (ctrl.disposed) return;
  ctrl.spaces = spaces || [];
  ctrl.maps = maps.maps || [];
  ctrl.suggestions = suggestions || [];
  ctrl.sessions = sessions || [];
  if (!ctrl.spaces.some((s) => s.id === ctrl.spaceId)) ctrl.spaceId = ctrl.spaces[0]?.id || "";
  const mapList = ctrl.maps.filter((m) => m.spaceId === ctrl.spaceId);
  if (!mapList.some((m) => m.id === ctrl.mapId)) ctrl.mapId = mapList[0]?.id || "";
  ctrl.overview = ctrl.spaceId
    ? await api("/api/memory/starmaps/space-detail?spaceId=" + encodeURIComponent(ctrl.spaceId))
    : null;
  ctrl.map = ctrl.mapId && ctrl.view === "graph"
    ? await api("/api/memory/starmaps/detail?id=" + encodeURIComponent(ctrl.mapId))
    : null;
}

async function reloadOverview(ctrl) {
  await loadOverviewData(ctrl);
  renderPanel(ctrl);
  draw(ctrl);
}
async function loadMap(ctrl) {
  await loadOverviewData(ctrl);
  renderPanel(ctrl);
  draw(ctrl);
}

function buildPreviewHtml(preview, names) {
  const limit = preview.action === "revise" ? 500 : 120;
  const rows = (preview.records || []).map((r) =>
    `<li><strong>${e(names[r.session] || r.session)}</strong>${preview.conflict ? "" : ` · ${e(String(r.text || "").slice(0, limit))}`}</li>`).join("");
  const access = [...new Set((preview.gainsAccess || []).concat(preview.losesAccess || []))];
  const spaces = (preview.affectedSpaces || []).map((s) => e(s.name)).join("、");
  const affected = (preview.affectedSessions || []).map((id) => e(names[id] || id)).join("、");
  const conflict = preview.conflict ? `<div class="starmap-conflict">
    <p class="starmap-badge warn">编辑基线已过期：开始编辑时的原文与其他窗口的写入不同。本次确认已失效，草稿已保留；请点「载入最新正文并重新编辑」，对照差异补回修改后再保存</p>
    <p class="muted" style="font-size:12px">${diffSummary(String(preview.baseText || ""), String(preview.oldText || ""))}</p>
    <p><strong>开始编辑时的原文（基线）</strong></p><pre style="white-space:pre-wrap;max-height:120px;overflow-y:auto">${e(preview.baseText || "")}</pre>
    <p><strong>当前最新正文（另一窗口已写入）</strong></p><pre style="white-space:pre-wrap;max-height:120px;overflow-y:auto">${e(preview.oldText || "")}</pre>
    <button type="button" id="starmap-reload-latest" class="btn small">载入最新正文并重新编辑</button>
  </div>` : "";
  return `<div class="starmap-preview">
    <p>操作：<strong>${e(ACTION_LABELS[preview.action] || preview.action)}</strong>${preview.space ? ` · 空间：<strong>${e(preview.space.name)}</strong>` : ""}</p>
    <p class="muted">涉及记录（${(preview.records || []).length}）：</p><ul class="muted" style="padding-left:18px;max-height:140px;overflow-y:auto">${rows || "<li>（无记录正文受影响）</li>"}</ul>
    ${conflict}
    ${preview.proposedText !== undefined ? `<p><strong>拟写入新正文（你的草稿）</strong>：${e(preview.proposedText)}</p>` : ""}
    ${spaces ? `<p class="muted">受影响空间：${spaces}${affected ? ` · 受影响会话：${affected}` : ""}</p>` : ""}
    ${access.length ? `<p class="muted">${preview.gainsAccess?.length ? "将获得访问权的会话" : "将失去访问权的会话"}：${access.map((id) => e(names[id] || id)).join("、") || "无"}</p>` : (preview.sessionIds || []).length ? `<p class="muted">所选会话已是目标状态，无需变更</p>` : ""}
    ${preview.warning ? `<p class="starmap-badge warn">${e(preview.warning)}</p>` : ""}
    <p class="muted" style="font-size:12px">本次确认绑定以上具体记录、读者与当前数据版本；取消、过期或另一窗口修改后均需重新预览确认。</p>
  </div>`;
}

/** Disable an invalidated confirm button; app.dialog re-enables it on submit errors, so call after that catch. */
function disableConfirmSubmit() {
  const btn = document.querySelector("#dialog-form [type=submit]");
  if (btn) btn.disabled = true;
}

function bindReloadLatest(ctrl, input, draft) {
  const reloadBtn = document.getElementById("starmap-reload-latest");
  if (!reloadBtn) return;
  reloadBtn.onclick = async () => {
    activeConfirm?.invalidate();
    const generation = dialogGeneration;
    try {
      await loadOverviewData(ctrl);
      if (ctrl.disposed || generation !== dialogGeneration) return;
      renderPanel(ctrl);
      draw(ctrl);
      showReviseDialog(ctrl, String(input.session || ""), String(input.record || ""), draft);
    } catch (err) {
      if (!ctrl.disposed && generation === dialogGeneration) ctrl.app.toast(err.message, true);
    }
  };
}

/** Recover from a 409 on the same action; only revise reloads body text, other actions re-preview.
 * A busy session (400) keeps the draft as well and offers the same re-read entry. */
function ensureConflictRecovery(ctrl, input, draft, title, label, danger, reason = "conflict") {
  if (document.getElementById("starmap-reload-latest") || document.getElementById("starmap-repreview")) return;
  const host = document.querySelector(".starmap-preview");
  if (!host) return;
  const wrap = document.createElement("div");
  wrap.className = "starmap-conflict";
  const busy = reason === "busy";
  if (input.action === "revise") {
    wrap.innerHTML = busy
      ? `<p class="starmap-badge warn">会话正在处理，草稿已保留，请结束后重新读取最新正文并重新编辑。</p>
      <button type="button" id="starmap-reload-latest" class="btn small">载入最新正文并重新编辑</button>`
      : `<p class="starmap-badge warn">当前预览已失效：草稿仍保留在下方，请载入最新正文并重新编辑后再保存。</p>
      <button type="button" id="starmap-reload-latest" class="btn small">载入最新正文并重新编辑</button>`;
    host.prepend(wrap);
    bindReloadLatest(ctrl, input, draft);
    return;
  }
  wrap.innerHTML = busy
    ? `<p class="starmap-badge warn">会话正在处理，草稿已保留，请结束后重新预览当前操作。</p>
    <button type="button" id="starmap-repreview" class="btn small">重新预览当前操作</button>`
    : `<p class="starmap-badge warn">共享范围已变化，当前预览已失效。请按最新共享范围重新预览确认，不会进入正文修订。</p>
    <button type="button" id="starmap-repreview" class="btn small">重新预览当前操作</button>`;
  host.prepend(wrap);
  document.getElementById("starmap-repreview").onclick = async () => {
    activeConfirm?.invalidate();
    const generation = dialogGeneration;
    try {
      await loadOverviewData(ctrl);
      if (ctrl.disposed || generation !== dialogGeneration) return;
      renderPanel(ctrl);
      draw(ctrl);
      ctrl.app.closeDialog();
      await confirmWithTicket(ctrl, title, input, label, danger);
    } catch (err) {
      if (!ctrl.disposed && generation === dialogGeneration && !err?.canceled) ctrl.app.toast(err.message, true);
    }
  };
}

/** Preview → one-time ticket → user-confirmed execution; every dismissal invalidates its own ticket. */
async function confirmWithTicket(ctrl, title, input, label = "确认执行", danger = false, extra = {}) {
  const generation = ++dialogGeneration;
  const preview = await api("/api/memory/starmaps/preview", { ...input, ...extra, tab: ctrl.tab });
  const payload = { tab: ctrl.tab, ticket: preview.ticket, action: input.action, target: preview.target };
  if (generation !== dialogGeneration) {
    api("/api/memory/starmaps/cancel", payload).catch(() => {});
    throw Object.assign(Error("已取消"), { canceled: true });
  }
  const names = ctrl.overview?.sessionNames || {};
  const token = Symbol("starmap-confirm");
  const draft = String(preview.proposedText ?? "");
  return new Promise((resolve, reject) => {
    let open = true;
    const invalidate = () => {
      if (!open || activeConfirm?.token !== token) return;
      open = false;
      activeConfirm = null;
      dialogGeneration++;
      api("/api/memory/starmaps/cancel", payload).catch(() => {});
      reject(Object.assign(Error("已取消"), { canceled: true }));
    };
    ctrl.app.dialog(title, buildPreviewHtml(preview, names), async () => {
      // Never return normally on a stale instance: app.dialog would close the dialog
      // and discard the unsaved draft as if the action had succeeded.
      if (activeConfirm?.token !== token)
        throw Object.assign(Error("本次预览已失效，请重新打开修订框"), { stale: true });
      try {
        const res = await api("/api/memory/starmaps/confirm", payload);
        open = false;
        activeConfirm = null;
        await reloadOverview(ctrl);
        ctrl.app.toast(res.visualSync?.warnings?.length ? "已按你的确认执行（星图同步有警告，可重生成视图）" : "已按你的确认执行");
        resolve(res);
        return res;
      } catch (err) {
        ctrl.app.toast(err.message, true);
        // The one-time ticket is already consumed: keep the dialog and draft,
        // disable the invalid submit button after app.dialog's catch re-enables it.
        const busy = err?.status === 400 && /会话正在处理/.test(String(err?.message || ""));
        if (err?.status === 409 || busy) {
          setTimeout(() => {
            disableConfirmSubmit();
            ensureConflictRecovery(ctrl, input, draft, title, label, danger, busy ? "busy" : "conflict");
          }, 0);
        }
        reject(err);
        throw err;
      }
    }, label, danger);
    activeConfirm = { token, invalidate };
    bindReloadLatest(ctrl, input, draft);
  });
}

function renderPanel(ctrl) {
  if (ctrl.disposed || !ctrl.host.isConnected) { ctrl.dispose(); return; }
  const $ = (sel) => ctrl.host.querySelector(sel);
  if (!$("[data-st-space]")) return;
  $("[data-st-space]").innerHTML = ctrl.spaces.length
    ? ctrl.spaces.map((s) => `<option value="${e(s.id)}" ${s.id === ctrl.spaceId ? "selected" : ""}>${e(s.name)}（${s.refCount} 条共享）</option>`).join("")
    : '<option value="">（还没有共享空间）</option>';
  $("[data-st-sg-count]").textContent = ctrl.suggestions.length ? `(${ctrl.suggestions.length})` : "";
  $("[data-st-effective]").textContent = "原生召回生效中";
  $("[data-st-view-graph]").classList.toggle("active", ctrl.view === "graph");
  $("[data-st-view-list]").classList.toggle("active", ctrl.view === "list");
  $("[data-st-graph-toolbar]").hidden = ctrl.view !== "graph";
  $("[data-st-graph-body]").hidden = ctrl.view !== "graph";
  $("[data-st-list-body]").hidden = ctrl.view !== "list";

  const spaceMaps = ctrl.maps.filter((m) => m.spaceId === ctrl.spaceId);
  const select = $("[data-st-select]");
  select.innerHTML = spaceMaps.length
    ? spaceMaps.map((m) => `<option value="${e(m.id)}" ${m.id === ctrl.mapId ? "selected" : ""}>${e(m.name)}（${m.nodeCount} 星 · ${m.edgeCount} 连线）</option>`).join("")
    : '<option value="">（该空间暂无星图视图）</option>';

  const infoEl = $("[data-st-map-info]"), detailEl = $("[data-st-detail]");
  const map = ctrl.map, overview = ctrl.overview;
  if (ctrl.view === "list") {
    const entries = overview?.entries || [];
    $("[data-st-list-body]").innerHTML = `
      <div class="starmap-card">
        <h3>${e(overview?.space?.name || "共享空间")} · 完整共享列表（${entries.length} 条）</h3>
        <p class="muted">这里列出空间内全部逐条共享引用，包括星图上未展示的记录；撤回在确认后生效，不会因星图删点而丢失。</p>
        <p class="muted">成员会话（${(overview?.members || []).length}）：${(overview?.members || []).map((id) => e(overview.sessionNames[id] || id)).join("、") || "暂无"}</p>
      </div>
      <div class="starmap-list">
        ${entries.map((row) => {
          const invalid = !!row.missing;
          return `<div class="starmap-list-row">
          <div><span class="starmap-badge ${invalid ? "warn" : row.onMap ? "ok" : ""}">${invalid ? "引用失效" : row.onMap ? "图上可见" : "仅列表"}</span> <strong>${e(row.sessionName || row.session)}</strong> <small class="muted">${e(row.record)}</small></div>
          <div class="starmap-list-text">${e(row.text ? String(row.text).slice(0, 180) : invalid ? "来源会话或原记忆已删除，正文不可读；此条失效引用不影响其他共享记忆，也无需手动修改数据文件。若需清理，请先备份记忆目录并联系维护者协助处理" : row.unauthorized ? "无权限查看正文" : "来源已不可用")}</div>
          <div class="starmap-actions">
            <button type="button" class="btn small danger" data-st-action="unshare-ref" data-st-id="${e(row.session)}|${e(row.record)}" ${invalid ? "disabled" : ""}>确认撤回共享</button>
            <button type="button" class="btn small" data-st-action="revise-ref" data-st-id="${e(row.session)}|${e(row.record)}" ${invalid ? "disabled" : ""}>修订原记忆正文</button>
          </div>
        </div>`;
        }).join("") || '<p class="muted">该空间暂无共享记录。</p>'}
      </div>`;
    return;
  }

  if (!map) {
    infoEl.innerHTML = `<h3>尚未选择星图视图</h3><p class="muted">星图只展示本共享空间里已共享的记忆；完整列表仍可查全并撤回。</p>`;
    detailEl.innerHTML = `<h3>星点详情</h3><p class="muted">点击画布上的星点查看来源与实时正文。</p>`;
    return;
  }
  infoEl.innerHTML = `<h3>${e(map.name)}</h3>
    <p class="muted" style="margin:4px 0">${e(map.description || "（无描述）")}</p>
    <div><span class="starmap-badge">${map.nodes.length} 颗星</span><span class="starmap-badge">${map.edges.length} 条关联连线</span><span class="starmap-badge">空间共享 ${map.space?.refCount ?? 0} 条</span></div>
    <div style="margin-top:4px"><span class="starmap-badge">种子：${e(map.seed || "默认")}</span>${map.query ? `<span class="starmap-badge">主题词：${e(map.query)}</span>` : ""}</div>
    <p class="muted" style="margin:6px 0 0">虚线：自动主题关联；实线：手动关联。两者都只表示有关联。</p>`;

  const node = ctrl.selectedNode ? map.nodes.find((n) => n.id === ctrl.selectedNode) : null;
  const edge = !node && ctrl.selectedEdge ? map.edges.find((ed) => ed.id === ctrl.selectedEdge) : null;
  if (node) {
    const live = map.live[node.id] || {};
    const statusLabel = live.missing ? "来源已删除" : live.unauthorized ? "无权限查看正文" : live.status !== "active" ? `原记忆状态：${live.status}` : "原记忆有效";
    detailEl.innerHTML = `<h3>${e(node.label)}</h3>
      <div><span class="starmap-badge">${e(KIND_LABELS[node.kind] || node.kind)}</span><span class="starmap-badge">${node.source === "manual" ? "手动" : "自动生成"}</span>${node.pinned ? '<span class="starmap-badge ok">恒星</span>' : ""}</div>
      <p class="muted" style="margin:6px 0 2px">来源会话：${e(map.sessionNames[node.session] || node.session)}</p>
      <div class="starmap-detail-text">${e(live.text !== undefined ? live.text : statusLabel)}</div>
      <p class="muted" style="font-size:12px">状态：${e(statusLabel)} · 权重 ${node.weight} · 标签：${node.tags.map(e).join("、") || "无"}</p>
      <p class="muted" style="font-size:12px">共享引用：${live.sharedInSpace ? "已在本空间共享" : "未共享（请到完整列表确认发布）"}</p>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="focus-1" data-st-id="${e(node.id)}">1跳聚焦</button>
        <button type="button" class="btn small" data-st-action="focus-2" data-st-id="${e(node.id)}">2跳聚焦</button>
        <button type="button" class="btn small" data-st-action="focus-all">全景</button>
      </div>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="edit-node" data-st-id="${e(node.id)}">编辑星点标签</button>
        <button type="button" class="btn small" data-st-action="pin-node" data-st-id="${e(node.id)}">${node.pinned ? "取消恒星" : "设为恒星"}</button>
        <button type="button" class="btn small" data-st-action="link-start" data-st-id="${e(node.id)}">从这颗星连线…</button>
        <button type="button" class="btn small danger" data-st-action="remove-node" data-st-id="${e(node.id)}">移出星图</button>
      </div>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="unshare-node" data-st-id="${e(node.id)}">确认撤回共享</button>
        <button type="button" class="btn small" data-st-action="revise-node" data-st-id="${e(node.id)}">修订原记忆正文</button>
        <button type="button" class="btn small danger" data-st-action="archive-node" data-st-id="${e(node.id)}">归档原记忆</button>
      </div>`;
  } else if (edge) {
    const fromNode = map.nodes.find((n) => n.id === edge.from), toNode = map.nodes.find((n) => n.id === edge.to);
    detailEl.innerHTML = `<h3>星间关联</h3>
      <p>${e(fromNode?.label || edge.from)} <span class="muted">→</span> ${e(toNode?.label || edge.to)}</p>
      <div><span class="starmap-badge ${edge.source === "auto" ? "" : "ok"}">${edge.source === "auto" ? "自动主题关联（虚线）" : "手动关联（实线）"}</span><span class="starmap-badge">${e(EDGE_LABELS[edge.kind] || edge.kind)}</span><span class="starmap-badge">强度 ${edge.weight}</span></div>
      ${edge.note ? `<p class="muted">${e(edge.note)}</p>` : ""}
      <p class="muted" style="font-size:12px">连线仅表示关联，不改变共享权限。</p>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="edit-edge" data-st-id="${e(edge.id)}">编辑关联</button>
        <button type="button" class="btn small danger" data-st-action="remove-edge" data-st-id="${e(edge.id)}">删除连线</button>
      </div>`;
  } else {
    detailEl.innerHTML = `<h3>星点详情</h3><p class="muted">点击画布上的星点查看来源与实时正文；双击星点可复习加权。连线只表示关联。</p>`;
  }
}

async function handlePanelAction(ctrl, action, id) {
  const { app, map, overview } = ctrl;
  if (action === "focus-1" || action === "focus-2") { ctrl.focusNode = id; ctrl.focusHops = action === "focus-1" ? 1 : 2; draw(ctrl); return; }
  if (action === "focus-all") { ctrl.focusNode = null; ctrl.focusHops = 0; draw(ctrl); return; }
  if (!map && !overview) return;
  if (action === "edit-node" && map) return showNodeDialog(ctrl, map.nodes.find((n) => n.id === id));
  if (action === "pin-node" && map) {
    const node = map.nodes.find((n) => n.id === id);
    if (!node) return;
    await api("/api/memory/starmaps/node/update", { mapId: map.id, nodeId: node.id, pinned: !node.pinned, revision: map.revision });
    await loadMap(ctrl);
    return;
  }
  if (action === "link-start" && map) {
    ctrl.linkMode = true;
    ctrl.linkFrom = id;
    ctrl.host.querySelector("[data-st-link-toggle]")?.classList.add("active");
    ctrl.canvas.classList.add("link-mode");
    app.toast("请点击另一颗星以建立关联连线（不授予共享权限）");
    draw(ctrl);
    return;
  }
  if (action === "remove-node" && map) {
    const node = map.nodes.find((n) => n.id === id);
    if (!node) return;
    app.dialog("把星点移出星图", `<p>只把「${e(node.label)}」从本星图移除，<strong>不撤回共享引用</strong>，也不改动原记忆。完整列表中仍可查到并撤回。</p>`, async () => {
      const res = await api("/api/memory/starmaps/node/remove", { mapId: map.id, nodeId: node.id, revision: map.revision });
      ctrl.selectedNode = null;
      await reloadOverview(ctrl);
      app.toast(res.impact || "已移出星图展示");
    }, "移出星图");
    return;
  }
  if (action === "unshare-node" && map) {
    const node = map.nodes.find((n) => n.id === id);
    if (!node) return;
    return confirmWithTicket(ctrl, "确认撤回共享引用", {
      action: "unshare", spaceId: map.spaceId, refs: [{ session: node.session, record: node.refId }],
    }, "确认撤回", true);
  }
  if (action === "unshare-ref") {
    const [session, record] = id.split("|");
    return confirmWithTicket(ctrl, "确认撤回共享引用", {
      action: "unshare", spaceId: ctrl.spaceId, refs: [{ session, record }],
    }, "确认撤回", true);
  }
  if (action === "revise-node" && map) {
    const node = map.nodes.find((n) => n.id === id);
    if (!node) return;
    return showReviseDialog(ctrl, node.session, node.refId);
  }
  if (action === "revise-ref") {
    const [session, record] = id.split("|");
    return showReviseDialog(ctrl, session, record);
  }
  if (action === "archive-node" && map) {
    const node = map.nodes.find((n) => n.id === id);
    if (!node) return;
    return confirmWithTicket(ctrl, "确认归档原记忆", {
      action: "archive", session: node.session, record: node.refId,
    }, "确认归档", true);
  }
  if (action === "edit-edge" && map) return showEdgeDialog(ctrl, map.edges.find((ed) => ed.id === id));
  if (action === "remove-edge" && map) {
    await api("/api/memory/starmaps/edge/remove", { mapId: map.id, edgeId: id, revision: map.revision });
    ctrl.selectedEdge = null;
    await loadMap(ctrl);
  }
}

function showReviseDialog(ctrl, session, record, draft = "") {
  dialogGeneration++;
  const entry = ctrl.overview?.entries?.find((x) => x.session === session && x.record === record);
  const original = entry?.text || "";
  const limit = entry?.kind === "cognition" ? 80 : 500;
  const keepDraft = draft && draft !== original
    ? `<label>上次未保存草稿（可复制后手动合并）<textarea rows="3" readonly style="width:100%">${e(draft)}</textarea></label>`
    : "";
  ctrl.app.dialog("修订原记忆正文（需确认）", `
    <p class="muted">此处修改的是主干长期记忆正文，不是星点标签。若该记录被日记引用，日记将按来源版本规则失效待重建。</p>
    ${keepDraft}
    <label>原正文<textarea rows="3" readonly style="width:100%">${e(original || "（无法读取原文，请刷新）")}</textarea></label>
    <label>新正文（1–${limit}字）<textarea name="text" rows="4" maxlength="${limit}" required style="width:100%">${e(original)}</textarea></label>`,
  async (data) => {
    // Release the first dialog's busy lock so the confirmation preview can replace it.
    ctrl.app.dialogBusy = false;
    // Lock input while the preview is in flight so later keystrokes cannot be silently dropped.
    const box = document.querySelector("#dialog-form textarea[name=text]");
    let note;
    if (box) {
      box.disabled = true;
      note = document.createElement("p");
      note.className = "muted";
      note.textContent = "正在生成确认预览，编辑内容已暂时锁定；如需补改请取消后重新编辑。";
      box.after(note);
    }
    try {
      return await confirmWithTicket(ctrl, "确认修订原记忆", {
        action: "revise", session, record, text: data.get("text"),
      }, "预览并确认修订", false, { baseText: original });
    } catch (err) {
      if (box?.isConnected) { box.disabled = false; note?.remove(); }
      if (err?.canceled) return;
      throw err;
    }
  }, "下一步：预览");
}

function showCreateDialog(ctrl) {
  const spaces = ctrl.spaces || [];
  if (!spaces.length) { ctrl.app.toast("请先建立至少一个共享空间", true); return; }
  ctrl.app.dialog("新建星图视图", `
    <p class="muted">星图只呈现所选共享空间中已共享的记忆；不会新建空间，也不会改变成员或授权范围。</p>
    <label>绑定共享空间<select name="spaceId">${spaces.map((s) => `<option value="${e(s.id)}" ${s.id === ctrl.spaceId ? "selected" : ""}>${e(s.name)}（${s.refCount} 条共享）</option>`).join("")}</select></label>
    <label>星图名称<input name="name" maxlength="60" required value="${e(ctrl.overview?.space?.name || "记忆星图")}"></label>
    <label>描述（可选）<input name="description" maxlength="200"></label>
    <label>种子词 / 主题（可选）<input name="query" maxlength="200" placeholder="留空则按主题分层抽样"></label>
    <label>随机种子<input name="seed" maxlength="120" value="2026"></label>
    <label>目标星点数量<input name="targetCount" type="number" min="1" max="500" value="80"></label>`,
  async (data) => {
    const created = await api("/api/memory/starmaps/create", {
      spaceId: data.get("spaceId"), name: data.get("name"), description: data.get("description"),
      query: data.get("query") || "", seed: data.get("seed") || "默认", targetCount: Number(data.get("targetCount")) || 80,
    });
    ctrl.spaceId = created.spaceId;
    ctrl.mapId = created.id;
    ctrl.view = "graph";
    await reloadOverview(ctrl);
    ctrl.app.toast("星图视图已生成（共享授权未变）");
  }, "生成星图视图");
}

function showRegenerateDialog(ctrl) {
  if (!ctrl.map) return;
  ctrl.app.dialog("按种子重新生成星图视图", `
    <p class="muted">只重排本空间已共享记忆的星点与自动关联；保留手动星点与手动连线，不改动共享引用。</p>
    <label>种子词 / 主题<input name="query" maxlength="200" value="${e(ctrl.map.query || "")}"></label>
    <label>随机种子<input name="seed" maxlength="120" value="${e(ctrl.map.seed || "2026")}"></label>
    <label>目标星点数量<input name="targetCount" type="number" min="1" max="500" value="${Math.min(200, Math.max(20, ctrl.map.nodes.length || 60))}"></label>`,
  async (data) => {
    const res = await api("/api/memory/starmaps/regenerate", {
      id: ctrl.map.id, query: data.get("query"), seed: data.get("seed"),
      targetCount: Number(data.get("targetCount")) || 80, revision: ctrl.map.revision,
    });
    await reloadOverview(ctrl);
    ctrl.app.toast(`已重生成（仅视图变化，共享引用 ${res.sharedRefsAffected} 条受影响）`);
  }, "重新生成");
}

function showRenameDialog(ctrl) {
  if (!ctrl.map) return;
  ctrl.app.dialog("编辑星图信息", `
    <label>星图名称<input name="name" maxlength="60" required value="${e(ctrl.map.name)}"></label>
    <label>描述<input name="description" maxlength="200" value="${e(ctrl.map.description || "")}"></label>`,
  async (data) => {
    await api("/api/memory/starmaps/update", { id: ctrl.map.id, name: data.get("name"), description: data.get("description"), revision: ctrl.map.revision });
    await reloadOverview(ctrl);
  }, "保存");
}

function showNodeDialog(ctrl, existing) {
  if (!existing) { ctrl.app.toast("请从「完整列表」确认发布共享后再添加星点，或按种子重生成星图"); return; }
  ctrl.app.dialog("编辑星点标签（不改原记忆）", `
    <p class="muted">这里只修改星图上的标题、主题、标签、权重与恒星标记；修改原记忆正文请使用「修订原记忆正文」并单独确认。</p>
    <label>星点标题<input name="label" maxlength="120" value="${e(existing.label || "")}"></label>
    <label>主题簇<input name="cluster" maxlength="24" value="${e(existing.cluster || "")}"></label>
    <label>标签（逗号分隔，最多6个）<input name="tags" value="${e((existing.tags || []).join("，"))}"></label>
    <label>权重（1–9）<input name="weight" type="number" min="1" max="9" step="0.1" value="${existing.weight ?? 3}"></label>
    <label><input type="checkbox" name="pinned" ${existing.pinned ? "checked" : ""}> 恒星（高亮置顶）</label>`,
  async (data) => {
    const tags = String(data.get("tags") || "").split(/[,，\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 6);
    await api("/api/memory/starmaps/node/update", {
      mapId: ctrl.map.id, nodeId: existing.id, label: data.get("label"), cluster: data.get("cluster"),
      tags, weight: Number(data.get("weight")) || 3, pinned: data.has("pinned"), revision: ctrl.map.revision,
    });
    await loadMap(ctrl);
    ctrl.app.toast("星点标签已保存（原记忆未改动）");
  }, "保存标签");
}

function showEdgeDialog(ctrl, edge) {
  ctrl.app.dialog("编辑星间关联", `
    <p class="muted">连线只表示关联，不授予共享权限。</p>
    <label>关系类型<select name="kind">${Object.entries(EDGE_LABELS).map(([k, label]) => `<option value="${k}" ${edge.kind === k ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    <label>连线强度（0.1–2）<input name="weight" type="number" min="0.1" max="2" step="0.05" value="${edge.weight}"></label>
    <label>备注（可选）<input name="note" maxlength="200" value="${e(edge.note || "")}"></label>`,
  async (data) => {
    await api("/api/memory/starmaps/edge/update", {
      mapId: ctrl.map.id, edgeId: edge.id, kind: data.get("kind"),
      weight: Number(data.get("weight")) || 1, note: data.get("note"), revision: ctrl.map.revision,
    });
    await loadMap(ctrl);
  }, "保存关联");
}

function showMembersDialog(ctrl) {
  const space = ctrl.spaces.find((s) => s.id === ctrl.spaceId);
  if (!space) return;
  const memberSet = new Set(space.members || []);
  ctrl.app.dialog("共享空间成员（加入需逐一确认）", `
    <p class="muted">会话加入空间后，可按原生规则读取该空间内已共享的记忆；独立事实不会自动共享。退出只改变所选会话的检索范围，不删除空间内的记录。每次加入或退出都需你逐条预览确认。</p>
    <div style="max-height:280px;overflow-y:auto">
    ${(ctrl.sessions || []).map((s) => `<label style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)">
      <span>${e(s.name)}</span>
      <span>${memberSet.has(s.id) ? `<button type="button" class="btn small danger" data-st-action="leave-member" data-st-id="${e(s.id)}">退出空间</button>` : `<button type="button" class="btn small" data-st-action="join-member" data-st-id="${e(s.id)}">加入空间</button>`}</span>
    </label>`).join("")}
    </div>`,
  async () => { ctrl.app.closeDialog(); return null; }, "关闭");
  const content = document.getElementById("dialog-content");
  if (content) content.onclick = (event) => {
    const btn = event.target.closest?.("[data-st-action]");
    if (!btn) return;
    const action = btn.dataset.stAction === "join-member" ? "join" : "leave";
    ctrl.app.closeDialog();
    confirmWithTicket(ctrl, action === "join" ? "确认加入共享空间" : "确认退出共享空间", {
      action, spaceId: ctrl.spaceId, sessionIds: [btn.dataset.stId],
    }, "确认").catch((err) => { if (!err?.canceled) ctrl.app.toast(err.message, true); });
  };
}

function showSuggestionsDialog(ctrl) {
  const list = ctrl.suggestions || [];
  ctrl.app.dialog("共享建议（尚未授权）", list.length
    ? `<p class="muted">这些只是 WL 在已有权限内提出的建议，<strong>没有改变任何共享授权，也不包含建议目标的正文</strong>。确认具体内容和目标空间后才会生效。</p>
       <div style="max-height:320px;overflow-y:auto">${list.map((s) => `<div class="starmap-card" style="margin-bottom:8px">
         <p><span class="starmap-badge warn">${e(s.kind)}</span> 来自：${e(ctrl.sessions.find((x) => x.id === s.fromSession)?.name || s.fromSession)} · ${e(s.reason)}</p>
         <p class="muted" style="font-size:12px">引用 ${s.refs.length} 条${s.edgeKind ? " · 关系：" + e(EDGE_LABELS[s.edgeKind] || s.edgeKind) : ""}${s.spaceId ? " · 目标空间：" + e(s.spaceId) : ""}</p>
         ${s.kind === "share" && s.spaceId ? `<button type="button" class="btn small" data-st-action="suggest-preview" data-st-id="${e(s.id)}">预览并确认共享</button>` : ""}
         <button type="button" class="btn small danger" data-st-action="suggest-dismiss" data-st-id="${e(s.id)}">忽略建议</button>
       </div>`).join("")}</div>`
    : '<p class="muted">当前没有待处理的共享建议。</p>',
  async () => { ctrl.app.closeDialog(); return null; }, "关闭");
  const content = document.getElementById("dialog-content");
  if (content) content.onclick = (event) => {
    const btn = event.target.closest?.("[data-st-action]");
    if (!btn) return;
    const id = btn.dataset.stId;
    ctrl.app.closeDialog();
    if (btn.dataset.stAction === "suggest-dismiss") {
      api("/api/memory/starmaps/suggestion/dismiss", { id }).then(() => reloadOverview(ctrl)).catch((err) => ctrl.app.toast(err.message, true));
    } else {
      const s = list.find((x) => x.id === id);
      if (s) confirmWithTicket(ctrl, "确认共享建议", { action: "share", spaceId: s.spaceId, refs: s.refs }, "预览并确认").catch((err) => { if (!err?.canceled) ctrl.app.toast(err.message, true); });
    }
  };
}

function visibleNeighborSet(ctrl) {
  if (!ctrl.focusNode || !ctrl.focusHops || !ctrl.map) return null;
  const allowed = new Set([ctrl.focusNode]);
  let frontier = [ctrl.focusNode];
  for (let hop = 0; hop < ctrl.focusHops; hop++) {
    const next = [];
    for (const edge of ctrl.map.edges) {
      if (frontier.includes(edge.from) && !allowed.has(edge.to)) { allowed.add(edge.to); next.push(edge.to); }
      if (frontier.includes(edge.to) && !allowed.has(edge.from)) { allowed.add(edge.from); next.push(edge.from); }
    }
    frontier = next;
  }
  return allowed;
}

function projectNodes(ctrl) {
  const map = ctrl.map;
  ctrl.projected = new Map();
  if (!map) return;
  const canvas = ctrl.canvas;
  const width = canvas.clientWidth || 800, height = canvas.clientHeight || 560;
  const cy = Math.cos(ctrl.cam.yaw), sy = Math.sin(ctrl.cam.yaw);
  const cp = Math.cos(ctrl.cam.pitch), sp = Math.sin(ctrl.cam.pitch);
  const fov = 520 * ctrl.cam.zoom;
  for (const node of map.nodes) {
    const { x, y, z } = node.position;
    const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
    const y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    const factor = fov / Math.max(60, fov + z2 + 260);
    ctrl.projected.set(node.id, {
      x: width / 2 + x1 * factor + ctrl.cam.panX,
      y: height / 2 + y1 * factor + ctrl.cam.panY,
      depth: z2, scale: factor,
    });
  }
}

function draw(ctrl) {
  if (ctrl.disposed || !ctrl.canvas || !ctrl.canvas.isConnected) { ctrl.dispose(); return; }
  if (ctrl.view !== "graph") return;
  const canvas = ctrl.canvas;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = canvas.clientWidth || 800, height = 560;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!ctrl.stars.length) {
    for (let i = 0; i < 120; i++) ctrl.stars.push({ x: Math.random(), y: Math.random(), r: 0.4 + Math.random() * 1.1, a: 0.15 + Math.random() * 0.4 });
  }
  for (const s of ctrl.stars) {
    ctx.fillStyle = `rgba(210,225,255,${s.a})`;
    ctx.beginPath(); ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2); ctx.fill();
  }
  if (!ctrl.map) return;
  projectNodes(ctrl);
  const nodeById = new Map(ctrl.map.nodes.map((n) => [n.id, n]));
  const focusSet = visibleNeighborSet(ctrl);
  const filter = ctrl.filter;
  const orderedEdges = [...ctrl.map.edges].sort((a, b) => Number(a.source !== "auto") - Number(b.source !== "auto"));
  for (const edge of orderedEdges) {
    const pa = ctrl.projected.get(edge.from), pb = ctrl.projected.get(edge.to);
    if (!pa || !pb) continue;
    const dim = focusSet && !(focusSet.has(edge.from) && focusSet.has(edge.to));
    const selected = ctrl.selectedEdge === edge.id;
    const manual = edge.source !== "auto";
    const cross = nodeById.get(edge.from)?.session !== nodeById.get(edge.to)?.session;
    ctx.beginPath();
    ctx.setLineDash(manual ? [] : [4, 5]);
    ctx.lineWidth = selected ? 3 : manual ? Math.min(3, 0.8 + edge.weight * 0.8) : 1;
    ctx.strokeStyle = selected ? "rgba(255,220,120,0.95)"
      : manual ? cross ? "rgba(255,186,120,0.52)" : `rgba(150,190,255,${0.28 + edge.weight * 0.2})`
        : "rgba(150,175,220,0.2)";
    if (dim) ctx.globalAlpha = 0.12;
    ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.setLineDash([]);
  const sortedNodes = [...ctrl.map.nodes].sort((a, b) => (ctrl.projected.get(a.id)?.depth || 0) - (ctrl.projected.get(b.id)?.depth || 0));
  for (const node of sortedNodes) {
    const p = ctrl.projected.get(node.id);
    if (!p) continue;
    const live = ctrl.map.live[node.id] || {};
    const dim = (focusSet && !focusSet.has(node.id)) || (filter && !(node.label + " " + (live.text || "") + " " + node.tags.join(" ")).toLowerCase().includes(filter));
    const radius = Math.max(2.5, Math.min(16, (node.pinned ? 7 : 3.2 + node.weight * 0.6) * p.scale));
    ctx.globalAlpha = dim ? 0.16 : (live.missing || live.unauthorized || live.status !== "active") ? 0.35 : 0.95;
    const color = node.pinned ? "#ffd76a" : clusterColor(node.cluster);
    const glow = ctx.createRadialGradient(p.x, p.y, radius * 0.2, p.x, p.y, radius * 3.2);
    glow.addColorStop(0, color); glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(p.x, p.y, radius * 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.fill();
    if (node.pinned) {
      ctx.strokeStyle = "rgba(255,235,170,0.85)"; ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x - radius * 2.1, p.y); ctx.lineTo(p.x + radius * 2.1, p.y);
      ctx.moveTo(p.x, p.y - radius * 2.1); ctx.lineTo(p.x, p.y + radius * 2.1);
      ctx.stroke();
    }
    if (ctrl.selectedNode === node.id || ctrl.hovered === node.id || ctrl.linkFrom === node.id) {
      ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, radius + 4, 0, Math.PI * 2); ctx.stroke();
    }
    const showLabel = !dim && (node.pinned || ctrl.selectedNode === node.id || ctrl.hovered === node.id || (focusSet && focusSet.has(node.id)) || (node.weight >= 5 && ctrl.cam.zoom >= 0.7));
    if (showLabel) {
      ctx.font = "12px system-ui, sans-serif"; ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(5,10,22,0.85)";
      const label = node.label.length > 16 ? node.label.slice(0, 16) + "…" : node.label;
      ctx.strokeText(label, p.x + radius + 5, p.y + 4);
      ctx.fillStyle = "#eef4ff"; ctx.fillText(label, p.x + radius + 5, p.y + 4);
    }
    ctx.globalAlpha = 1;
  }
}

function bindCanvas(ctrl) {
  const canvas = ctrl.canvas;
  const pickNode = (event) => {
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left, my = event.clientY - rect.top;
    let best = null, bestDist = Infinity;
    for (const [id, p] of ctrl.projected) {
      const dist = Math.hypot(p.x - mx, p.y - my);
      if (dist < Math.max(12, 12 * p.scale) && dist < bestDist) { best = id; bestDist = dist; }
    }
    if (best) return { kind: "node", id: best };
    const nodeById = new Map(ctrl.map?.nodes.map((n) => [n.id, n]) || []);
    let bestEdge = null, bestEdgeDist = 8;
    for (const edge of ctrl.map?.edges || []) {
      const pa = ctrl.projected.get(edge.from), pb = ctrl.projected.get(edge.to);
      if (!pa || !pb) continue;
      const dx = pb.x - pa.x, dy = pb.y - pa.y, len2 = dx * dx + dy * dy;
      if (!len2) continue;
      const t = Math.max(0, Math.min(1, ((mx - pa.x) * dx + (my - pa.y) * dy) / len2));
      if (Math.hypot(mx - (pa.x + t * dx), my - (pa.y + t * dy)) < bestEdgeDist && nodeById.has(edge.from) && nodeById.has(edge.to)) {
        bestEdge = edge.id;
      }
    }
    return bestEdge ? { kind: "edge", id: bestEdge } : null;
  };

  canvas.onpointerdown = (event) => {
    canvas.setPointerCapture?.(event.pointerId);
    ctrl.drag = { x: event.clientX, y: event.clientY, button: event.button, pan: event.shiftKey || event.button === 2, moved: false };
    canvas.classList.add("dragging");
  };
  window.addEventListener("pointermove", ctrl.onPointerMove);
  window.addEventListener("pointerup", ctrl.onPointerUp);
  canvas.oncontextmenu = (event) => event.preventDefault();
  canvas.onpointerleave = () => { if (!ctrl.drag && ctrl.hovered) { ctrl.hovered = null; draw(ctrl); } };
  canvas.addEventListener("pointermove", (event) => {
    if (ctrl.drag || ctrl.disposed) return;
    const hit = pickNode(event);
    const hovered = hit?.kind === "node" ? hit.id : null;
    if (hovered !== ctrl.hovered) { ctrl.hovered = hovered; draw(ctrl); }
  });
  canvas.onpointerup = async (event) => {
    if (!ctrl.drag || ctrl.drag.moved || !ctrl.map) return;
    const hit = pickNode(event);
    if (ctrl.linkMode && hit?.kind === "node") {
      if (!ctrl.linkFrom) { ctrl.linkFrom = hit.id; draw(ctrl); return; }
      if (ctrl.linkFrom !== hit.id) {
        const from = ctrl.linkFrom;
        ctrl.linkFrom = null;
        openNewEdgeDialog(ctrl, from, hit.id);
        return;
      }
    }
    ctrl.selectedNode = hit?.kind === "node" ? hit.id : null;
    ctrl.selectedEdge = hit?.kind === "edge" ? hit.id : null;
    renderPanel(ctrl);
    draw(ctrl);
  };
  canvas.ondblclick = async (event) => {
    const hit = pickNode(event);
    if (hit?.kind !== "node" || !ctrl.map) return;
    try {
      const result = await api("/api/memory/starmaps/node/review", { mapId: ctrl.map.id, nodeId: hit.id });
      await loadMap(ctrl);
      ctrl.app.toast(`已复习加权，当前权重 ${result.weight}`);
    } catch (err) { ctrl.app.toast(err.message, true); }
  };
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    ctrl.cam.zoom = Math.max(0.35, Math.min(6, ctrl.cam.zoom * (event.deltaY < 0 ? 1.1 : 0.9)));
    draw(ctrl);
  }, { passive: false });
}

function openNewEdgeDialog(ctrl, fromId, toId) {
  const map = ctrl.map;
  const fromNode = map.nodes.find((n) => n.id === fromId), toNode = map.nodes.find((n) => n.id === toId);
  const cross = fromNode && toNode && fromNode.session !== toNode.session;
  ctrl.app.dialog("建立星间关联", `
    <p>${e(fromNode?.label || fromId)} <span class="muted">→</span> ${e(toNode?.label || toId)}</p>
    ${cross ? '<p class="starmap-badge warn">跨会话关联</p>' : ""}
    <p class="muted">连线只表示有关联，不会让另一会话看到任何记忆正文，也不会修改共享权限。</p>
    <label>关系类型<select name="kind">${Object.entries(EDGE_LABELS).map(([k, label]) => `<option value="${k}">${label}</option>`).join("")}</select></label>
    <label>连线强度（0.1–2）<input name="weight" type="number" min="0.1" max="2" step="0.1" value="1"></label>
    <label>备注（可选）<input name="note" maxlength="200"></label>`,
  async (data) => {
    await api("/api/memory/starmaps/edge/add", {
      mapId: map.id, from: fromId, to: toId, kind: data.get("kind"),
      weight: Number(data.get("weight")) || 1, note: data.get("note"), revision: map.revision,
    });
    ctrl.linkMode = false;
    ctrl.host.querySelector("[data-st-link-toggle]")?.classList.remove("active");
    ctrl.canvas.classList.remove("link-mode");
    await loadMap(ctrl);
    ctrl.app.toast("已建立关联连线（共享授权未变）");
  }, "建立关联");
}
