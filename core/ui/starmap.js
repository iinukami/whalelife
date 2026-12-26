/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { api, escapeHTML as e } from "./api.js";

const EDGE_LABELS = { related: "相关", cause: "因果", evolves: "演变", contradicts: "矛盾", "part-of": "组成" };
const KIND_LABELS = { fact: "事实", event: "经历", conclusion: "结论", message: "对话", diary: "日记", core: "笔记" };
const PALETTE = ["#6cc8ff", "#9b8cff", "#63e2b7", "#ffca6c", "#ff8da1", "#7de3f0", "#c0a0ff", "#a4e685", "#ffa66c", "#8fb0ff"];

let activeController = null;
let cssLoaded = false;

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

export function mountStarmap(app, host) {
  if (activeController) activeController.dispose();
  ensureCss();
  const viewerSession = app.state.memorySession || app.state.session;
  const ctrl = {
    app,
    host,
    viewerSession,
    maps: [],
    config: { enabled: false, defaultRecallMode: "native" },
    sessions: [],
    map: null,
    mapId: null,
    layoutSeed: "",
    seedInput: "",
    queryInput: "",
    targetCount: 80,
    filter: "",
    selectedNode: null,
    selectedEdge: null,
    focusHops: 0,
    linkFrom: null,
    cam: { yaw: 0.5, pitch: 0.25, zoom: 1, panX: 0, panY: 0 },
    drag: null,
    hovered: null,
    disposed: false,
    raf: 0,
    stars: [],
    projected: new Map(),
    starDust: [],
  };
  activeController = ctrl;

  ctrl.dispose = () => {
    if (ctrl.disposed) return;
    ctrl.disposed = true;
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
    if (ctrl.drag.pan) {
      ctrl.cam.panX += dx;
      ctrl.cam.panY += dy;
    } else {
      ctrl.cam.yaw -= dx * 0.006;
      ctrl.cam.pitch = Math.max(-1.45, Math.min(1.45, ctrl.cam.pitch + dy * 0.006));
    }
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
        <label><input type="checkbox" data-st-global-enabled> 启用记忆星图（总开关）</label>
        <label>全局默认召回规则
          <select data-st-global-mode>
            <option value="native">原生规则（会话隔离 + 显式共享空间）</option>
            <option value="starmap">星图规则（实线拓扑扩散联想）</option>
          </select>
        </label>
        <label>当前会话召回规则
          <select data-st-session-mode>
            <option value="">跟随全局默认</option>
            <option value="native">原生规则</option>
            <option value="starmap">星图规则</option>
          </select>
        </label>
        <span class="starmap-badge warn" data-st-effective></span>
      </div>
      <div class="starmap-controls">
        <label>星图 <select data-st-select></select></label>
        <button type="button" class="btn small primary" data-st-create>新建星图</button>
        <button type="button" class="btn small" data-st-regen>种子重生成</button>
        <button type="button" class="btn small" data-st-rename>重命名</button>
        <button type="button" class="btn small danger" data-st-delete>删除星图</button>
        <span class="spacer"></span>
        <label>布局种子 <input type="text" data-st-seed placeholder="留空用星图种子"></label>
        <button type="button" class="btn small" data-st-layout>重排预览</button>
        <button type="button" class="btn small" data-st-save-seed>保存布局种子</button>
      </div>
      <div class="starmap-body">
        <div class="starmap-stage">
          <div class="starmap-overlay">
            <input type="search" data-st-filter placeholder="筛选星点文字/标签">
            <button type="button" data-st-link-toggle>连线模式</button>
            <button type="button" data-st-dedupe title="合并相似度≥0.82的非恒星重复星点">去重</button>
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
    </div>`;

  const $ = (sel) => host.querySelector(sel);
  ctrl.canvas = $("[data-st-canvas]");
  bindCanvas(ctrl);

  $("[data-st-global-enabled]").onchange = async (ev) => {
    try {
      await api("/api/memory/starmaps/config", { enabled: ev.target.checked });
      await reloadOverview(ctrl, false);
      app.toast(ev.target.checked ? "记忆星图总开关已开启" : "记忆星图总开关已关闭，不再参与对话召回");
    } catch (err) { app.toast(err.message, true); renderPanel(ctrl); }
  };
  $("[data-st-global-mode]").onchange = async (ev) => {
    try {
      await api("/api/memory/starmaps/config", { defaultRecallMode: ev.target.value });
      ctrl.config.defaultRecallMode = ev.target.value;
      renderPanel(ctrl);
      app.toast("全局默认召回规则已保存");
    } catch (err) { app.toast(err.message, true); renderPanel(ctrl); }
  };
  $("[data-st-session-mode]").onchange = async (ev) => {
    const value = ev.target.value || null;
    try {
      await api("/api/memory/starmaps/session-config", { sessionId: viewerSession, recallMode: value });
      if (app.state.memoryContext?.policy) {
        if (value) app.state.memoryContext.policy.recall_mode = value;
        else delete app.state.memoryContext.policy.recall_mode;
      }
      renderPanel(ctrl);
      app.toast("当前会话召回规则已更新");
    } catch (err) { app.toast(err.message, true); renderPanel(ctrl); }
  };
  $("[data-st-select]").onchange = async (ev) => {
    ctrl.mapId = ev.target.value || null;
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
    app.dialog("删除记忆星图", `<p>确定删除星图「${e(ctrl.map.name)}」吗？</p><p class="muted">只会删除这张星图的视图和连线，不会删除任何会话的长期记忆或原始对话。</p>`, async () => {
      await api("/api/memory/starmaps/delete", { id: ctrl.map.id });
      ctrl.mapId = null;
      ctrl.map = null;
      ctrl.selectedNode = null;
      await reloadOverview(ctrl, true);
      app.toast("已删除星图（原记忆未受影响）");
    }, "删除星图", true);
  };
  $("[data-st-seed]").oninput = (ev) => { ctrl.seedInput = ev.target.value; };
  $("[data-st-layout]").onclick = () => {
    if (!ctrl.map) return;
    ctrl.layoutSeed = ctrl.seedInput;
    loadMap(ctrl);
  };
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
      const result = await api("/api/memory/starmaps/dedupe", { id: ctrl.map.id });
      await loadMap(ctrl);
      app.toast(`去重完成：合并了 ${result.merged} 颗相似星点`);
    } catch (err) { app.toast(err.message, true); }
  };
  $("[data-st-reset-cam]").onclick = () => {
    ctrl.cam = { yaw: 0.5, pitch: 0.25, zoom: 1, panX: 0, panY: 0 };
    draw(ctrl);
  };

  // Refresh membership / session recall mode when detail panel buttons are clicked via delegation.
  host.addEventListener("click", (event) => {
    const target = event.target.closest?.("[data-st-action]");
    if (!target || ctrl.disposed) return;
    handlePanelAction(ctrl, target.dataset.stAction, target.dataset.stId || "").catch((err) => app.toast(err.message, true));
  });

  reloadOverview(ctrl, true).catch((err) => {
    if (!ctrl.disposed) host.insertAdjacentHTML("beforeend", `<p class="form-error">星图加载失败：${e(err.message)}</p>`);
  });
}

async function reloadOverview(ctrl, loadDetail) {
  const [overview, sessions, context] = await Promise.all([
    api("/api/memory/starmaps"),
    api("/api/memory/starmaps/sessions").catch(() => []),
    api("/api/session/context?id=" + encodeURIComponent(ctrl.viewerSession)).catch(() => null),
  ]);
  if (ctrl.disposed) return;
  ctrl.maps = overview.maps || [];
  ctrl.config = overview.config || ctrl.config;
  ctrl.sessions = sessions;
  ctrl.sessionPolicy = context?.policy || appPolicyFallback(ctrl);
  if (loadDetail && !ctrl.mapId) ctrl.mapId = ctrl.maps[0]?.id || null;
  if (ctrl.mapId && !ctrl.maps.some((m) => m.id === ctrl.mapId)) ctrl.mapId = ctrl.maps[0]?.id || null;
  if (loadDetail) await loadMap(ctrl);
  else { renderPanel(ctrl); draw(ctrl); }
}
function appPolicyFallback() { return {}; }

async function loadMap(ctrl) {
  if (!ctrl.mapId) { ctrl.map = null; renderPanel(ctrl); draw(ctrl); return; }
  const params = new URLSearchParams({ id: ctrl.mapId, viewerSession: ctrl.viewerSession });
  if (ctrl.layoutSeed) params.set("layoutSeed", ctrl.layoutSeed);
  const map = await api("/api/memory/starmaps/detail?" + params);
  if (ctrl.disposed) return;
  ctrl.map = map;
  ctrl.sessions = await api("/api/memory/starmaps/sessions?mapId=" + encodeURIComponent(ctrl.mapId)).catch(() => ctrl.sessions);
  renderPanel(ctrl);
  draw(ctrl);
}

function renderPanel(ctrl) {
  if (ctrl.disposed || !ctrl.host.isConnected) { ctrl.dispose(); return; }
  const $ = (sel) => ctrl.host.querySelector(sel);
  if (!$("[data-st-global-enabled]")) return;
  $("[data-st-global-enabled]").checked = !!ctrl.config.enabled;
  $("[data-st-global-mode]").value = ctrl.config.defaultRecallMode || "native";
  const sessionMode = ctrl.sessionPolicy?.recall_mode || "";
  $("[data-st-session-mode]").value = sessionMode;
  const effectiveMode = sessionMode || ctrl.config.defaultRecallMode || "native";
  const eff = $("[data-st-effective]");
  const activeRecall = ctrl.config.enabled && effectiveMode === "starmap";
  eff.textContent = activeRecall ? "本星图规则正在生效" : ctrl.config.enabled ? "星图开启 · 原生规则召回中" : "星图总开关关闭 · 纯原生记忆";
  eff.className = "starmap-badge " + (activeRecall ? "ok" : ctrl.config.enabled ? "" : "warn");

  const select = $("[data-st-select]");
  select.innerHTML = ctrl.maps.length
    ? ctrl.maps.map((m) => `<option value="${e(m.id)}" ${m.id === ctrl.mapId ? "selected" : ""}>${e(m.name)}（${m.nodeCount}星 · ${m.sessionCount}会话）</option>`).join("")
    : '<option value="">（暂无星图，点击“新建星图”）</option>';

  const map = ctrl.map;
  const infoEl = $("[data-st-map-info]");
  if (!map) {
    infoEl.innerHTML = `<h3>尚未选择星图</h3><p class="muted">星图可以把多个会话的记忆用星点和连线组织起来。</p>
      <ul class="muted" style="padding-left:18px;line-height:1.7">
        <li><strong>虚线</strong>：自动关键词相似建议，仅用于看图，不参与跨会话召回。</li>
        <li><strong>实线</strong>：你或宿主确认的关联，星图规则下会沿实线扩散联想。</li>
        <li><strong>跨会话召回</strong>：除了实线，还要求目标记忆已分享进星图空间、且当前会话加入该空间。</li>
        <li><strong>恒星（金色）</strong>：高亮置顶星；<strong>仅展示</strong>：参与桥接连线但不注入对话。</li>
      </ul>`;
  } else {
    const joined = ctrl.sessions.filter((s) => s.joined);
    infoEl.innerHTML = `<h3>${e(map.name)}</h3>
      <p class="muted" style="margin:4px 0">${e(map.description || "（无描述）")}</p>
      <div><span class="starmap-badge">${map.nodes.length} 颗星</span><span class="starmap-badge">${map.edges.length} 条连线（实线 ${map.edges.filter((x) => x.confirmed).length}）</span></div>
      <div style="margin-top:4px"><span class="starmap-badge">种子：${e(map.seed || "默认")}</span>${map.query ? `<span class="starmap-badge">主题词：${e(map.query)}</span>` : ""}</div>
      <p class="muted" style="margin:6px 0 4px">加入本星图共享空间的会话（${joined.length}）：${joined.map((s) => e(s.name)).join("、") || "暂无"}</p>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="add-node">添加星点</button>
        <button type="button" class="btn small" data-st-action="manage-sessions">会话与共享空间</button>
      </div>`;
  }

  const detailEl = $("[data-st-detail]");
  if (!map) {
    detailEl.innerHTML = `<h3>星点详情</h3><p class="muted">选中一颗星或一条连线后在这里查看和修改。</p>`;
    return;
  }
  const node = ctrl.selectedNode ? map.nodes.find((n) => n.id === ctrl.selectedNode) : null;
  const edge = !node && ctrl.selectedEdge ? map.edges.find((ed) => ed.id === ctrl.selectedEdge) : null;
  if (node) {
    const live = map.live[node.id] || {};
    const statusLabel = live.missing ? "来源已缺失" : live.status !== "active" ? `原记忆状态：${live.status}` : "原记忆有效";
    detailEl.innerHTML = `<h3>${e(node.label)}</h3>
      <div><span class="starmap-badge">${e(KIND_LABELS[node.kind] || node.kind)}</span><span class="starmap-badge">${node.source === "manual" ? "手动" : node.source === "host" ? "宿主AI" : "自动生成"}</span>${node.pinned ? '<span class="starmap-badge ok">恒星</span>' : ""}${node.displayOnly ? '<span class="starmap-badge warn">仅展示不注入</span>' : ""}${live.crossSession ? '<span class="starmap-badge warn">跨会话星点</span>' : ""}</div>
      <p class="muted" style="margin:6px 0 2px">来源会话：${e(map.sessionNames[node.session] || node.session)}</p>
      <div class="starmap-detail-text">${e(live.text ?? node.text)}</div>
      ${live.stale ? '<p class="muted" style="font-size:12px">注：星点缓存与最新记忆正文不同，当前显示的是实时正文。</p>' : ""}
      <p class="muted" style="font-size:12px">状态：${e(statusLabel)} · 权重 ${node.weight} · 标签：${node.tags.map(e).join("、") || "无"}</p>
      <p class="muted" style="font-size:12px">跨会话共享引用：${live.sharedInSpace ? "已写入共享空间" : "未写入共享空间（仅本会话或看图可用）"}</p>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="focus-1" data-st-id="${e(node.id)}">1跳聚焦</button>
        <button type="button" class="btn small" data-st-action="focus-2" data-st-id="${e(node.id)}">2跳聚焦</button>
        <button type="button" class="btn small" data-st-action="focus-all">全景</button>
      </div>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="edit-node" data-st-id="${e(node.id)}">编辑</button>
        <button type="button" class="btn small" data-st-action="pin-node" data-st-id="${e(node.id)}">${node.pinned ? "取消恒星" : "设为恒星"}</button>
        <button type="button" class="btn small" data-st-action="display-node" data-st-id="${e(node.id)}">${node.displayOnly ? "取消仅展示" : "设为仅展示"}</button>
        <button type="button" class="btn small" data-st-action="share-node" data-st-id="${e(node.id)}">${live.sharedInSpace ? "撤回共享引用" : "授权共享引用"}</button>
      </div>
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="link-start" data-st-id="${e(node.id)}">从这颗星连线…</button>
        <button type="button" class="btn small danger" data-st-action="remove-node" data-st-id="${e(node.id)}">移出星图</button>
        <button type="button" class="btn small danger" data-st-action="archive-node" data-st-id="${e(node.id)}">归档原记忆</button>
      </div>`;
  } else if (edge) {
    const fromNode = map.nodes.find((n) => n.id === edge.from), toNode = map.nodes.find((n) => n.id === edge.to);
    detailEl.innerHTML = `<h3>星间连线</h3>
      <p>${e(fromNode?.label || edge.from)} <span class="muted">→</span> ${e(toNode?.label || edge.to)}</p>
      <div><span class="starmap-badge ${edge.confirmed ? "ok" : "warn"}">${edge.confirmed ? "实线（参与联想）" : "虚线（仅可视化）"}</span><span class="starmap-badge">${e(EDGE_LABELS[edge.kind] || edge.kind)}</span><span class="starmap-badge">强度 ${edge.weight}</span></div>
      ${edge.note ? `<p class="muted">${e(edge.note)}</p>` : ""}
      <div class="starmap-actions">
        <button type="button" class="btn small" data-st-action="toggle-edge" data-st-id="${e(edge.id)}">${edge.confirmed ? "转为虚线" : "确认为实线"}</button>
        <button type="button" class="btn small" data-st-action="edit-edge" data-st-id="${e(edge.id)}">编辑关系</button>
        <button type="button" class="btn small danger" data-st-action="remove-edge" data-st-id="${e(edge.id)}">删除连线</button>
      </div>`;
  } else {
    detailEl.innerHTML = `<h3>星点详情</h3><p class="muted">点击画布上的星点查看来源、编辑内容或建立跨会话连接。双击星点可复习加权。</p>`;
  }
}

async function handlePanelAction(ctrl, action, id) {
  const { app, map } = ctrl;
  if (action === "add-node") return showNodeDialog(ctrl);
  if (action === "manage-sessions") return showSessionsDialog(ctrl);
  if (!map) return;
  if (action === "focus-1" || action === "focus-2") { ctrl.focusNode = id; ctrl.focusHops = action === "focus-1" ? 1 : 2; draw(ctrl); }
  if (action === "focus-all") { ctrl.focusNode = null; ctrl.focusHops = 0; draw(ctrl); }
  const node = map.nodes.find((n) => n.id === id);
  if (action === "edit-node" && node) return showNodeDialog(ctrl, node);
  if (action === "pin-node" && node) {
    await api("/api/memory/starmaps/node/update", { mapId: map.id, nodeId: node.id, pinned: !node.pinned });
    await loadMap(ctrl);
  }
  if (action === "display-node" && node) {
    await api("/api/memory/starmaps/node/update", { mapId: map.id, nodeId: node.id, displayOnly: !node.displayOnly });
    await loadMap(ctrl);
  }
  if (action === "share-node" && node) {
    const granted = !!map.live[node.id]?.sharedInSpace;
    await api("/api/memory/starmaps/node/update", { mapId: map.id, nodeId: node.id, shareToSpace: !granted });
    await loadMap(ctrl);
  }
  if (action === "link-start" && node) {
    ctrl.linkMode = true;
    ctrl.linkFrom = node.id;
    ctrl.host.querySelector("[data-st-link-toggle]")?.classList.add("active");
    ctrl.canvas.classList.add("link-mode");
    app.toast("请点击另一颗星以建立连线");
    draw(ctrl);
  }
  if (action === "remove-node" && node) {
    app.dialog("把星点移出星图", `<p>只把「${e(node.label)}」从本星图移除，并撤回它在星图共享空间中的引用。原记忆保持不变。</p>`, async () => {
      await api("/api/memory/starmaps/node/remove", { mapId: map.id, nodeId: node.id, archiveRecord: false });
      ctrl.selectedNode = null;
      await reloadOverview(ctrl, false);
      await loadMap(ctrl);
      app.toast("已移出星图（原记忆未改动）");
    }, "移出星图");
  }
  if (action === "archive-node" && node) {
    app.dialog("归档原记忆并移出星图", `<p>将调用主干归档接口归档「${e(node.label)}」，使它退出日常召回并移出星图。可随时在记忆检索中恢复。</p>`, async () => {
      await api("/api/memory/starmaps/node/remove", { mapId: map.id, nodeId: node.id, archiveRecord: true });
      ctrl.selectedNode = null;
      await reloadOverview(ctrl, false);
      await loadMap(ctrl);
      app.toast("已归档原记忆并移出星图");
    }, "归档原记忆", true);
  }
  const edge = map.edges.find((ed) => ed.id === id);
  if (action === "toggle-edge" && edge) {
    await api("/api/memory/starmaps/edge/update", { mapId: map.id, edgeId: edge.id, confirmed: !edge.confirmed });
    await loadMap(ctrl);
  }
  if (action === "edit-edge" && edge) return showEdgeDialog(ctrl, edge);
  if (action === "remove-edge" && edge) {
    await api("/api/memory/starmaps/edge/remove", { mapId: map.id, edgeId: edge.id });
    ctrl.selectedEdge = null;
    await loadMap(ctrl);
  }
}

function nodeOptionsHtml(sessions, selected) {
  return (sessions || []).map((s) => `<option value="${e(s.id)}" ${s.id === selected ? "selected" : ""}>${e(s.name)}（${e(s.id.slice(0, 14))}…）</option>`).join("");
}

function showCreateDialog(ctrl) {
  const defaultSession = ctrl.viewerSession;
  const sessionBoxes = (ctrl.sessions || []).map((s) =>
    `<label style="display:flex;gap:6px;align-items:center;padding:2px 0"><input type="checkbox" name="sessionIds" value="${e(s.id)}" ${s.id === defaultSession || ctrl.sessions.length === 1 ? "checked" : ""}> ${e(s.name)}</label>`).join("");
  ctrl.app.dialog("新建记忆星图", `
    <p class="muted">从选定的会话记忆中提取星点。同一批记忆 + 相同种子词 + 相同随机种子 = 完全可复现的特定星图。</p>
    <label>星图名称<input name="name" maxlength="60" required value="跨会话记忆星图"></label>
    <label>描述（可选）<input name="description" maxlength="200" placeholder="这张星图想呈现什么关系"></label>
    <label>种子词 / 主题（可选）<input name="query" maxlength="200" placeholder="例如：生日、喜欢吃什么、代码。留空则按主题分层抽样"></label>
    <label>随机种子<input name="seed" maxlength="120" value="2026"></label>
    <label>目标星点数量<input name="targetCount" type="number" min="1" max="500" value="80"></label>
    <div style="margin-top:8px"><strong>来源会话（选择从哪些会话取记忆）</strong><div style="max-height:150px;overflow-y:auto;margin-top:4px">${sessionBoxes || '<p class="muted">暂无会话</p>'}</div></div>
    <label style="margin-top:8px"><input type="checkbox" name="joinChecked" checked> 让勾选来源会话同时加入本星图的共享空间</label>`,
  async (data) => {
    const sessionIds = data.getAll("sessionIds").map(String);
    if (!sessionIds.length) throw Error("请至少勾选一个来源会话");
    const created = await api("/api/memory/starmaps/create", {
      name: data.get("name"), description: data.get("description"),
      query: data.get("query") || "", seed: data.get("seed") || "默认",
      targetCount: Number(data.get("targetCount")) || 80,
      sessionIds, joinSessions: data.get("joinChecked") ? sessionIds : [],
    });
    ctrl.mapId = created.id || null;
    await reloadOverview(ctrl, false);
    ctrl.mapId = created.id;
    await loadMap(ctrl);
    ctrl.app.toast("星图已生成");
  }, "生成星图");
}

function showRegenerateDialog(ctrl) {
  if (!ctrl.map) return;
  const sessions = ctrl.sessions || [];
  ctrl.app.dialog("按种子重新生成星图", `
    <p class="muted">默认保留手动添加的星点，只替换自动生成的星点；手动连线和关系连线只要两端星点还在就会保留。</p>
    <label>种子词 / 主题<input name="query" maxlength="200" value="${e(ctrl.map.query || "")}" placeholder="例如：秋分、旅行约定"></label>
    <label>随机种子<input name="seed" maxlength="120" value="${e(ctrl.map.seed || "2026")}"></label>
    <label>目标星点数量<input name="targetCount" type="number" min="1" max="500" value="${Math.min(200, Math.max(20, ctrl.map.nodes.length || 60))}"></label>
    <div style="margin-top:6px"><strong>来源会话</strong><div style="max-height:130px;overflow-y:auto">${sessions.map((s) => `<label style="display:block"><input type="checkbox" name="sessionIds" value="${e(s.id)}" ${ctrl.map.nodes.some((n) => n.session === s.id) ? "checked" : ""}> ${e(s.name)}</label>`).join("")}</div></div>
    <label style="margin-top:6px"><input type="checkbox" name="keepManual" checked> 保留手动添加的星点</label>`,
  async (data) => {
    const sessionIds = data.getAll("sessionIds").map(String);
    await api("/api/memory/starmaps/regenerate", {
      id: ctrl.map.id, query: data.get("query"), seed: data.get("seed"),
      targetCount: Number(data.get("targetCount")) || 80,
      sessionIds: sessionIds.length ? sessionIds : undefined,
      keepManual: data.has("keepManual"), revision: ctrl.map.revision,
    });
    await reloadOverview(ctrl, false);
    await loadMap(ctrl);
    ctrl.app.toast("已按种子重新生成星图");
  }, "重新生成");
}

function showRenameDialog(ctrl) {
  if (!ctrl.map) return;
  ctrl.app.dialog("编辑星图信息", `
    <label>星图名称<input name="name" maxlength="60" required value="${e(ctrl.map.name)}"></label>
    <label>描述<input name="description" maxlength="200" value="${e(ctrl.map.description || "")}"></label>`,
  async (data) => {
    await api("/api/memory/starmaps/update", { id: ctrl.map.id, name: data.get("name"), description: data.get("description"), revision: ctrl.map.revision });
    await reloadOverview(ctrl, false);
    await loadMap(ctrl);
  }, "保存");
}

function showNodeDialog(ctrl, existing) {
  const sessions = ctrl.sessions || [];
  const defaultSession = existing?.session || ctrl.viewerSession;
  ctrl.app.dialog(existing ? "编辑星点" : "添加星点", `
    ${existing && existing.refType === "record" ? '<p class="muted">此星点关联长期记忆，修改正文会同步修订原记录；若已被日记引用，日记将按主干来源版本规则失效待重建。原聊天消息不可改写。</p>' : '<p class="muted">可添加纯星图星点，或勾选“写入长期记忆”同步创建一条真实的会话经历记录。</p>'}
    <label>所属会话<select name="session" ${existing ? "disabled" : ""}>${nodeOptionsHtml(sessions, defaultSession)}</select></label>
    <label>星点标题（简短）<input name="label" maxlength="120" value="${e(existing?.label || "")}" placeholder="留空自动取正文前36字"></label>
    <label>正文<textarea name="text" rows="4" maxlength="16000" style="width:100%" required>${e(existing?.text || "")}</textarea></label>
    <label>标签（用逗号分隔，最多6个）<input name="tags" value="${e((existing?.tags || []).join("，"))}" placeholder="例如：生日，约定"></label>
    <label>权重（1–9）<input name="weight" type="number" min="1" max="9" step="0.1" value="${existing?.weight ?? 3}"></label>
    <div class="row" style="flex-wrap:wrap;gap:12px;margin-top:6px">
      <label><input type="checkbox" name="pinned" ${existing?.pinned ? "checked" : ""}> 恒星（高亮置顶）</label>
      <label><input type="checkbox" name="displayOnly" ${existing?.displayOnly ? "checked" : ""}> 仅展示不注入</label>
    </div>
    ${!existing ? `<label style="margin-top:6px"><input type="checkbox" name="syncRecord"> 同步写入主干长期记忆（创建真实经历记录，不超过500字）</label>
    <label><input type="checkbox" name="shareToSpace"> 授权共享到本星图空间（允许跨会话按规则召回）</label>` : ""}`,
  async (data) => {
    const tags = String(data.get("tags") || "").split(/[,，\n]/).map((s) => s.trim()).filter(Boolean).slice(0, 6);
    if (existing) {
      const changedText = String(data.get("text") || "") !== existing.text;
      await api("/api/memory/starmaps/node/update", {
        mapId: ctrl.map.id, nodeId: existing.id,
        label: data.get("label") || undefined, text: data.get("text"), tags, weight: Number(data.get("weight")) || 3,
        pinned: data.has("pinned"), displayOnly: data.has("displayOnly"),
        syncText: changedText && existing.refType === "record",
      });
    } else {
      await api("/api/memory/starmaps/node/add", {
        mapId: ctrl.map.id, session: data.get("session"), text: data.get("text"),
        label: data.get("label") || undefined, tags, weight: Number(data.get("weight")) || 3,
        pinned: data.has("pinned"), displayOnly: data.has("displayOnly"),
        syncRecord: data.has("syncRecord"), shareToSpace: data.has("shareToSpace"),
      });
    }
    await loadMap(ctrl);
    ctrl.app.toast("星点已保存");
  }, "保存星点");
}

function showEdgeDialog(ctrl, edge) {
  ctrl.app.dialog("编辑星间关系", `
    <label>关系类型<select name="kind">${Object.entries(EDGE_LABELS).map(([k, label]) => `<option value="${k}" ${edge.kind === k ? "selected" : ""}>${label}</option>`).join("")}</select></label>
    <label>连线强度（0.1–2，影响星图规则下的联想衰减）<input name="weight" type="number" min="0.1" max="2" step="0.05" value="${edge.weight}"></label>
    <label>备注（可选）<input name="note" maxlength="200" value="${e(edge.note || "")}"></label>
    <label><input type="checkbox" name="confirmed" ${edge.confirmed ? "checked" : ""}> 实线（确认的关联，参与星图规则召回）</label>
    <label><input type="checkbox" name="authorize"> 若两端来自不同会话，同时将两端记忆分享进本星图共享空间（显式授权跨会话引用）</label>`,
  async (data) => {
    await api("/api/memory/starmaps/edge/update", {
      mapId: ctrl.map.id, edgeId: edge.id, kind: data.get("kind"), weight: Number(data.get("weight")) || 1,
      note: data.get("note"), confirmed: data.has("confirmed"), authorize: data.has("authorize"),
    });
    await loadMap(ctrl);
    ctrl.app.toast("连线已更新");
  }, "保存连线");
}

function showSessionsDialog(ctrl) {
  if (!ctrl.map) return;
  ctrl.app.dialog("星图覆盖会话与共享空间", `
    <p class="muted">会话加入本星图共享空间后，在「星图规则」下可使用这张图的跨会话记忆。这里的加入/退出与主干「共享空间」机制同步。</p>
    <div style="max-height:280px;overflow-y:auto">
    ${(ctrl.sessions || []).map((s) => `<label style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid rgba(128,128,128,0.12)">
      <span>${e(s.name)} <small class="muted">${e(s.id.slice(0, 16))}…</small></span>
      <input type="checkbox" name="joined:${e(s.id)}" ${s.joined ? "checked" : ""}>
    </label>`).join("")}
    </div>`,
  async (data) => {
    for (const s of ctrl.sessions || []) {
      const next = data.has("joined:" + s.id);
      if (next !== s.joined) await api("/api/memory/starmaps/membership", { mapId: ctrl.map.id, sessionId: s.id, joined: next });
    }
    await loadMap(ctrl);
    ctrl.app.toast("会话与星图空间的加入关系已保存");
  }, "保存加入关系");
}

function visibleNeighborSet(ctrl) {
  if (!ctrl.focusNode || !ctrl.focusHops) return null;
  const allowed = new Set([ctrl.focusNode]);
  let frontier = [ctrl.focusNode];
  for (let hop = 0; hop < ctrl.focusHops; hop++) {
    const next = [];
    for (const edge of ctrl.map?.edges || []) {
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
      depth: z2,
      scale: factor,
    });
  }
}

function draw(ctrl) {
  if (ctrl.disposed || !ctrl.canvas || !ctrl.canvas.isConnected) { ctrl.dispose(); return; }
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
    ctx.beginPath();
    ctx.arc(s.x * width, s.y * height, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!ctrl.map) return;

  projectNodes(ctrl);
  const nodeById = new Map(ctrl.map.nodes.map((n) => [n.id, n]));
  const focusSet = visibleNeighborSet(ctrl);
  const filter = ctrl.filter;

  // Edges: draw unconfirmed (dashed) first, then confirmed solid edges on top.
  const orderedEdges = [...ctrl.map.edges].sort((a, b) => Number(a.confirmed) - Number(b.confirmed));
  for (const edge of orderedEdges) {
    const pa = ctrl.projected.get(edge.from), pb = ctrl.projected.get(edge.to);
    if (!pa || !pb) continue;
    const dim = focusSet && !(focusSet.has(edge.from) && focusSet.has(edge.to));
    const selected = ctrl.selectedEdge === edge.id;
    const cross = nodeById.get(edge.from)?.session !== nodeById.get(edge.to)?.session;
    ctx.beginPath();
    ctx.setLineDash(edge.confirmed ? [] : [4, 5]);
    ctx.lineWidth = selected ? 3 : edge.confirmed ? Math.min(3, 0.8 + edge.weight * 0.8) : 1;
    ctx.strokeStyle = selected
      ? "rgba(255,220,120,0.95)"
      : edge.confirmed
        ? cross ? "rgba(255,186,120,0.52)" : `rgba(150,190,255,${0.28 + edge.weight * 0.2})`
        : "rgba(150,175,220,0.18)";
    if (dim) ctx.globalAlpha = 0.12;
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.setLineDash([]);

  const sortedNodes = [...ctrl.map.nodes].sort((a, b) => (ctrl.projected.get(a.id)?.depth || 0) - (ctrl.projected.get(b.id)?.depth || 0));
  for (const node of sortedNodes) {
    const p = ctrl.projected.get(node.id);
    if (!p) continue;
    const live = ctrl.map.live[node.id] || {};
    const dim = (focusSet && !focusSet.has(node.id)) || (filter && !(node.label + " " + live.text + " " + node.tags.join(" ")).toLowerCase().includes(filter));
    const radius = Math.max(2.5, Math.min(16, (node.pinned ? 7 : 3.2 + node.weight * 0.6) * p.scale));
    ctx.globalAlpha = dim ? 0.16 : live.missing || live.status !== "active" ? 0.35 : node.displayOnly ? 0.65 : 0.95;
    const color = node.pinned ? "#ffd76a" : clusterColor(node.cluster);
    const glow = ctx.createRadialGradient(p.x, p.y, radius * 0.2, p.x, p.y, radius * 3.2);
    glow.addColorStop(0, color);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius * 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    if (node.pinned) {
      ctx.strokeStyle = "rgba(255,235,170,0.85)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p.x - radius * 2.1, p.y); ctx.lineTo(p.x + radius * 2.1, p.y);
      ctx.moveTo(p.x, p.y - radius * 2.1); ctx.lineTo(p.x, p.y + radius * 2.1);
      ctx.stroke();
    }
    if (ctrl.selectedNode === node.id || ctrl.hovered === node.id || ctrl.linkFrom === node.id) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius + 4, 0, Math.PI * 2);
      ctx.stroke();
    }
    const showLabel = !dim && (node.pinned || ctrl.selectedNode === node.id || ctrl.hovered === node.id || (focusSet && focusSet.has(node.id)) || (node.weight >= 5 && ctrl.cam.zoom >= 0.7));
    if (showLabel) {
      ctx.font = "12px system-ui, sans-serif";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(5,10,22,0.85)";
      const label = node.label.length > 16 ? node.label.slice(0, 16) + "…" : node.label;
      ctx.strokeText(label, p.x + radius + 5, p.y + 4);
      ctx.fillStyle = "#eef4ff";
      ctx.fillText(label, p.x + radius + 5, p.y + 4);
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
    // Check segment proximity for edges.
    const nodeById = new Map(ctrl.map?.nodes.map((n) => [n.id, n]) || []);
    let bestEdge = null, bestEdgeDist = 8;
    for (const edge of ctrl.map?.edges || []) {
      const pa = ctrl.projected.get(edge.from), pb = ctrl.projected.get(edge.to);
      if (!pa || !pb) continue;
      const dx = pb.x - pa.x, dy = pb.y - pa.y, len2 = dx * dx + dy * dy;
      if (!len2) continue;
      const t = Math.max(0, Math.min(1, ((mx - pa.x) * dx + (my - pa.y) * dy) / len2));
      const dist = Math.hypot(mx - (pa.x + t * dx), my - (pa.y + t * dy));
      if (dist < bestEdgeDist) {
        if (nodeById.has(edge.from) && nodeById.has(edge.to)) { bestEdge = edge.id; bestEdgeDist = dist; }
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
    if (!ctrl.drag || ctrl.drag.moved) return;
    if (!ctrl.map) return;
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
    const factor = event.deltaY < 0 ? 1.1 : 0.9;
    ctrl.cam.zoom = Math.max(0.35, Math.min(6, ctrl.cam.zoom * factor));
    draw(ctrl);
  }, { passive: false });
}

function openNewEdgeDialog(ctrl, fromId, toId) {
  const map = ctrl.map;
  const fromNode = map.nodes.find((n) => n.id === fromId), toNode = map.nodes.find((n) => n.id === toId);
  const cross = fromNode && toNode && fromNode.session !== toNode.session;
  ctrl.app.dialog("连接两颗星", `
    <p>${e(fromNode?.label || fromId)} <span class="muted">→</span> ${e(toNode?.label || toId)}</p>
    ${cross ? '<p class="starmap-badge warn">这是一条跨会话连线</p>' : ""}
    <label>关系类型<select name="kind">${Object.entries(EDGE_LABELS).map(([k, label]) => `<option value="${k}">${label}</option>`).join("")}</select></label>
    <label>连线强度（0.1–2）<input name="weight" type="number" min="0.1" max="2" step="0.1" value="1"></label>
    <label>备注（可选）<input name="note" maxlength="200" placeholder="这两个记忆之间是什么关系？"></label>
    <label><input type="checkbox" name="confirmed" checked> 实线（确认的关联，参与星图规则下的联想扩散）</label>
    <label><input type="checkbox" name="authorize" ${cross ? "checked" : ""}> ${cross ? "同时把两端记忆显式分享进本星图共享空间（跨会话召回所需）" : "同时把两端记忆分享进本星图共享空间"}</label>`,
  async (data) => {
    await api("/api/memory/starmaps/edge/add", {
      mapId: map.id, from: fromId, to: toId, kind: data.get("kind"),
      weight: Number(data.get("weight")) || 1, note: data.get("note"),
      confirmed: data.has("confirmed"), authorize: data.has("authorize"),
    });
    ctrl.linkMode = false;
    ctrl.host.querySelector("[data-st-link-toggle]")?.classList.remove("active");
    ctrl.canvas.classList.remove("link-mode");
    await loadMap(ctrl);
    ctrl.app.toast("已建立星间连线");
  }, "确认连线");
}
