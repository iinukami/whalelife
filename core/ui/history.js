/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { api, escapeHTML as e, sessionName } from "./api.js";
import { icon } from "./icons.js";

const pageSize = 20;
const button = (action, label, extra = "") =>
  `<button type="button" class="btn small" data-lookup="${action}" ${extra}>${label}</button>`;

function time(row) {
  const date = new Date(row.ts || "");
  if (!Number.isFinite(date.valueOf())) return "时间未记录";
  if (!row.timezone && row.role) return row.ts.replace("T", " ").replace(/(\d\d:\d\d):\d\d(?:\.\d+)?/, "$1").replace(/Z$/, " UTC");
  const options = { dateStyle: "medium", timeStyle: "short", hourCycle: "h23" };
  try {
    return date.toLocaleString("zh-CN", { ...options, timeZone: row.timezone || undefined });
  } catch { return date.toLocaleString("zh-CN", options); }
}

function highlight(text, query) {
  if (!query) return e(text);
  // Literal match on the original string. Never parse stored chat as HTML or Markdown.
  const term = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(term, "iu").exec(text);
  if (!match) return e(text);
  const after = match.index + match[0].length;
  return e(text.slice(0, match.index)) + "<mark>" + e(match[0]) + "</mark>" + e(text.slice(after));
}

export function renderHistoryRow(row, index, query, anchor) {
  const current = row.anchor === anchor;
  const who = row.role === "assistant" ? row.persona || "助手" : row.sender || "用户";
  const persona = row.role === "user" && row.persona ? " · 对话人格 " + e(row.persona) : "";
  const label = row.sessionName || row.session;
  const meta = `<span class="lookup-meta"><strong>${e(who)}</strong><span>${persona}</span><time>${e(time(row))}</time></span>`;
  const content = `<span class="lookup-text" dir="auto">${highlight(row.text, query)}</span>`;
  if (anchor !== undefined) {
    return `<article class="lookup-hit${current ? " is-target" : ""}" ${current ? 'aria-current="true" tabindex="-1"' : ""}>
      ${meta}${content}${current ? '<small class="lookup-target">定位消息</small>' : ""}</article>`;
  }
  return `<button type="button" class="lookup-hit" data-hit="${index}">${meta}${content}
    <span class="lookup-source"><span title="${e(row.session)}">${e(label)}</span><b>查看前后文 ${icon("arrow")}</b></span></button>`;
}

export function renderFailure(row) {
  return `<article class="lookup-hit">
    <div class="lookup-meta"><strong>${e(row.tool)}</strong>${row.plugin ? `<span>来自 ${e(row.plugin)}</span>` : ""}<time>${e(time(row))}</time></div>
    <div class="lookup-reason">${e(row.reason)}</div>
    <div class="lookup-advice">${e(row.advice)}</div></article>`;
}

// The dialog owns its filters, excerpts and requests. Nothing joins the chat timeline,
// pending input, browser storage, navigation URL or model context.
export function openHistory(app, { id = app.state.session, query = "", diagnostics = false } = {}) {
  const origin = app.state.session, generation = app.generation;
  const sessions = new Map((app.state.sessions || []).map(s => [s.id, s.name || s.id]));
  for (const key of [id, origin]) if (key && !sessions.has(key)) sessions.set(key, sessionName(app.state, key));
  const options = Array.from(sessions, ([key, name]) =>
    `<option value="${e(key)}">${e(name)}${key === origin ? " · 当前" : ""}</option>`).join("");
  app.dialog("会话记录", `<div class="record-lookup">
    <div class="lookup-top">
      <div class="lookup-modes" role="group" aria-label="记录类型">
        <button type="button" data-lookup="messages">历史消息</button>
        <button type="button" data-lookup="failures">工具诊断</button>
      </div>
      <select aria-label="查询会话" id="lookup-session"><option value="">全部会话</option>${options}</select>
    </div>
    <div class="lookup-filters">
      <label class="lookup-keyword">${icon("search")}<input type="search" maxlength="200" aria-label="消息关键词" placeholder="输入关键词，或按日期查找" value="${e(query)}" autocomplete="off"></label>
      <div class="lookup-days"><input type="date" aria-label="起始日期"><span>至</span><input type="date" aria-label="结束日期"></div>
      <button class="btn primary" type="submit">查找</button>
    </div>
    <div class="lookup-info" role="status"></div>
    <div class="lookup-list" tabindex="0" aria-label="查询结果"></div>
    <div class="lookup-nav"></div>
  </div>`);
  const dialog = document.querySelector("#dialog"), root = dialog.querySelector(".record-lookup");
  const form = root.closest("form");
  const find = selector => root.querySelector(selector);
  const scope = find("#lookup-session"), filters = find(".lookup-filters");
  const keyword = find('[type="search"]'), [from, to] = filters.querySelectorAll('[type="date"]');
  const info = find(".lookup-info"), list = find(".lookup-list"), nav = find(".lookup-nav");
  let controller, hits, context, scroll = 0, selected = 0;
  let pages = [undefined], page = 0;
  const alive = () => root.isConnected && dialog.open && app.generation === generation && app.state.session === origin;
  function stop() {
    controller?.abort();
    controller = null;
  }
  function close() {
    stop();
    dialog.removeEventListener("close", onClose);
    window.removeEventListener("hashchange", close);
    if (app.closeHistory === close) delete app.closeHistory;
    if (root.isConnected) app.closeDialog();
  }
  function onClose() {
    // The previous dialog's close event may still be queued.
    if (!dialog.open || !root.isConnected) close();
  }
  app.closeHistory = close;
  dialog.addEventListener("close", onClose);
  window.addEventListener("hashchange", close);

  function reset() {
    stop();
    hits = context = undefined;
    pages = [undefined]; page = 0;
    info.textContent = diagnostics ? "" : "按消息发送时的当地日期筛选，可只填一天或一段时间。";
    list.replaceChildren();
    nav.replaceChildren();
    list.removeAttribute("aria-busy");
  }
  function mode(next) {
    diagnostics = next;
    for (const b of root.querySelectorAll(".lookup-modes button"))
      b.setAttribute("aria-pressed", String((b.dataset.lookup === "failures") === next));
    filters.hidden = next;
    scope.options[0].disabled = next;
    if (next && !scope.value) scope.value = origin || sessions.keys().next().value || "";
    reset();
    if (next) void failures(0);
    else keyword.focus();
  }

  async function request(path, data, render) {
    stop();
    const active = controller = new AbortController();
    list.setAttribute("aria-busy", "true");
    info.textContent = "正在读取本机记录…";
    try {
      const result = await api(path, data, active.signal);
      if (!alive() || active !== controller) return;
      render(result);
      if (result.incomplete || result.warnings?.length)
        info.textContent += " · 部分记录未能读取，结果可能不全";
    } catch (error) {
      if (alive() && active === controller) {
        info.textContent = error.message;
        if (error.status === 401 || error.status === 404 || error.status === 409 || error.status === 410) {
          list.replaceChildren();
          nav.replaceChildren();
          hits = context = undefined;
        }
      }
    } finally {
      if (active === controller) {
        controller = null;
        list.removeAttribute("aria-busy");
      }
    }
  }

  function results() {
    context = undefined;
    const { total, offset, items, limit, maxOffset = Infinity } = hits;
    const pages = Math.min(Math.ceil(total / limit), Math.floor(maxOffset / limit) + 1);
    info.textContent = total ? `共 ${total} 条匹配消息，按时间从新到旧排列` : "没有匹配的消息，试试调整关键词或日期。";
    const end = offset + items.length;
    if (end < total && end > maxOffset) info.textContent += "。已到翻页上限，请缩小日期范围。";
    else if (total > pages * limit) info.textContent += "。仅可浏览前 " + pages * limit + " 条，请缩小日期范围。";
    list.innerHTML = items.map((row, i) => renderHistoryRow(row, i, keyword.value.trim())).join("");
    list.scrollTop = scroll;
    const position = offset % limit === 0 && (items.length === limit || end === total)
      ? `${offset / limit + 1} / ${pages}`
      : items.length === 1 ? `第 ${end} 条` : `第 ${offset + 1}–${end} 条`;
    nav.innerHTML = (offset > 0 || end < total) ? button("prev", "上一页", offset ? "" : "disabled") +
      `<span>${position}</span>` +
      button("next", "下一页", end < total && end <= maxOffset ? "" : "disabled") : "";
  }
  function search(direction) {
    const query = keyword.value.trim();
    if (!query && !from.value && !to.value) {
      info.textContent = "请输入关键词或选择日期。";
      keyword.focus();
      return;
    }
    if (from.value && to.value && from.value > to.value) {
      info.textContent = "起始日期不能晚于结束日期。";
      from.focus();
      return;
    }
    const edge = direction === "older" ? hits.items.at(-1) : direction === "newer" ? hits.items[0] : null;
    return request("/api/memory/messages/search", {
      id: scope.value || undefined, query, from: from.value || undefined, to: to.value || undefined,
      limit: pageSize, pageBoundary: edge ? { direction, anchor: edge.anchor, ts: edge.ts } : undefined,
    }, data => {
      hits = data;
      scroll = 0;
      results();
    });
  }
  function locate(row) {
    return request("/api/memory/messages/context", { id: row.session, anchor: row.anchor, query: keyword.value.trim() }, data => {
      context = data;
      const index = data.items.findIndex(item => item.anchor === data.anchor);
      info.textContent = `${row.sessionName || row.session} · 消息前后文`;
      list.innerHTML = data.items.map((item, i) => renderHistoryRow(item, i, keyword.value.trim(), data.anchor)).join("");
      nav.innerHTML = button("back", icon("back") + "返回结果") +
        button("earlier", "更早消息", index > 0 ? "" : "disabled") +
        button("later", "更晚消息", index < data.items.length - 1 ? "" : "disabled");
      const target = find(".is-target");
      if (target) {
        target.focus({ preventScroll: true });
        (target.querySelector("mark") || target).scrollIntoView({ block: "center", behavior: "instant" });
      }
    });
  }
  function failures(nextPage) {
    if (!scope.value) { info.textContent = "请选择要查看的会话。"; return; }
    return request("/api/session/tool-failures", { id: scope.value, before: pages[nextPage], limit: pageSize }, data => {
      page = nextPage;
      pages.length = page + 1;
      if (data.next_before) pages.push(data.next_before);
      const count = data.items.length;
      info.textContent = `本页检查了 ${data.scanned} 份执行记录，${count ? "发现 " + count + " 次调用失败" : "未发现明确的调用失败"}。`;
      list.innerHTML = data.items.map(renderFailure).join("") +
        '<p class="lookup-note">仅显示主干记录的工具调用失败。工具正常返回时，仍需核对实际业务结果。</p>';
      list.scrollTop = 0;
      nav.innerHTML = button("refresh", "查看最新") + button("newer", "上一页", page ? "" : "disabled") +
        button("older", "更早记录", data.next_before ? "" : "disabled");
    });
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (!diagnostics) void search();
  };
  filters.oninput = reset;
  scope.onchange = () => {
    reset();
    if (diagnostics) void failures(0);
    else if (keyword.value.trim() || from.value || to.value) void search();
  };
  root.onclick = event => {
    const hit = event.target.closest("[data-hit]");
    if (hit && hits) {
      selected = Number(hit.dataset.hit);
      scroll = list.scrollTop;
      void locate(hits.items[selected]);
      return;
    }
    switch (event.target.closest("[data-lookup]")?.dataset.lookup) {
      case "messages": if (diagnostics) mode(false); break;
      case "failures": if (!diagnostics) mode(true); break;
      case "prev": void search("newer"); break;
      case "next": void search("older"); break;
      case "back":
        stop();
        list.removeAttribute("aria-busy");
        results();
        find(`[data-hit="${selected}"]`)?.focus({ preventScroll: true });
        break;
      case "earlier": void locate(context.items[0]); break;
      case "later": void locate(context.items.at(-1)); break;
      case "refresh": void failures(0); break;
      case "newer": void failures(page - 1); break;
      case "older": void failures(page + 1); break;
    }
  };
  scope.value = id || "";
  mode(diagnostics);
  if (!diagnostics && query.trim()) void search();
}
