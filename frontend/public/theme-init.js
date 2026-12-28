/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
// 首屏主题同步：必须是 blocking 的 classic script，避免深色用户看到白屏闪烁。
// 只读 localStorage、系统偏好和显式 ?theme= 覆盖，不接触任何宿主接口。
(function () {
  var allowed = { system: 1, light: 1, dark: 1 }
  var override = null
  try {
    override = new URLSearchParams(window.location.search).get('theme')
  } catch (error) {
    override = null
  }
  var stored = null
  try {
    stored = window.localStorage.getItem('wl-theme')
  } catch (error) {
    stored = null
  }
  var mode = allowed[override] ? override : allowed[stored] ? stored : "system"
  var dark = mode === 'dark' || (mode === 'system' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
  var root = document.documentElement
  root.classList.toggle('dark', dark)
  root.dataset.themeMode = mode
  root.style.colorScheme = dark ? 'dark' : 'light'
})()

// 首屏先取走刷新时的临时数据。正文仅由闭包持有，不等 Vue 加载，也不挂到 window。
// 若主脚本延迟，沿用 persona-transfer.ts 的同一把共享锁，直到 Vue 接管编辑状态。
const takeWhaleLifePersonaEditDrafts = (() => {
  const key = 'whalelife.personaEditDrafts'
  let raw
  try {
    raw = sessionStorage.getItem(key)
    if (!raw) return null
    sessionStorage.removeItem(key)
    if (performance.getEntriesByType('navigation')[0]?.type !== 'reload') return null
  } catch {
    return null
  }

  let release
  const hold = new Promise(resolve => { release = resolve })
  try {
    if (navigator.locks) {
      for (const row of JSON.parse(raw).rows) {
        if (row?.draft?.dirty !== true || typeof row.id !== 'string' || !row.id) continue
        navigator.locks.request('whalelife.persona-edit.' + row.id, { mode: 'shared' }, () => hold).catch(() => {})
      }
    }
  } catch {
    // 锁不可用或快照损坏时仍由 Vue 按完整格式校验。
  }

  // 主脚本尚未就绪就再次刷新，也只向本页的下一次重载交接。
  function onSwap(event) {
    if (!event.isTrusted) return
    const nav = event.activation
    if (raw && nav?.navigationType === 'reload' && nav.entry?.url === location.href) {
      try { sessionStorage.setItem(key, raw) } catch { /* 存储已不可用 */ }
    }
    raw = null
    release()
  }
  window.addEventListener('pageswap', onSwap)
  return () => {
    window.removeEventListener('pageswap', onSwap)
    const value = raw
    raw = null
    queueMicrotask(release)
    return value
  }
})()
