/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

import { ref } from 'vue'
import { decodeEditDrafts, EDIT_DRAFT_KEY, encodeEditDrafts, isPersonaEditReload } from './persona-edit-cache'
import {
  createPersonaSaveOutcome,
  sharedPersonaDrafts as drafts,
  sharedPersonaSaveOutcomes as outcomes,
  sharedPersonaSelection as selection,
} from './persona-drafts'
import { markPersonaEditing, notifyPersonaReload, startPersonaEditChannel } from './persona-transfer'

export const draftStorageFailed = ref(false)
export const canIdentifyReload = 'onpageswap' in window

// 首屏脚本执行过时仅从其闭包领取一次。单独加载模块时仍能自行清理。
declare const takeWhaleLifePersonaEditDrafts: (() => string | null) | null

function restore() {
  const early = typeof takeWhaleLifePersonaEditDrafts === 'function' ? takeWhaleLifePersonaEditDrafts() : null
  const raw = early ?? sessionStorage.getItem(EDIT_DRAFT_KEY)
  if (!raw) return
  if (!early) sessionStorage.removeItem(EDIT_DRAFT_KEY)
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (navigation?.type !== 'reload') return
  const { rows, selected, reload } = decodeEditDrafts(raw)
  for (const { id, draft, review, observed } of rows) {
    drafts.set(id, draft)
    markPersonaEditing(id, true)
    if (review || observed) {
      const state = createPersonaSaveOutcome()
      state.id = id
      state.reviewFields = review
      if (review) state.failure = '上次保存结果未确认。请核对名称和模型后再保存。'
      if (observed) state.interrupted = { name: observed.name, model: observed.model || null, prompt: draft.prompt }
      outcomes[id] = state
    }
  }
  if (drafts.size) selection.id = selected
  if (reload) notifyPersonaReload(reload)
}

// 地址栏跳转和刷新都会触发 beforeunload。这里只用等长占位符测试容量，不写入正文。
// Chrome 在导航停止、请求中止或返回 204 时不会换页，编辑和下一次刷新仍然有效。
function checkCapacity(reload: string) {
  try {
    const length = encodeEditDrafts(drafts, outcomes, selection.id, reload).length
    sessionStorage.setItem(EDIT_DRAFT_KEY, '\u3000'.repeat(length))
    sessionStorage.removeItem(EDIT_DRAFT_KEY)
    draftStorageFailed.value = false
  } catch {
    draftStorageFailed.value = true
  }
}

export function installPersonaEditSession() {
  const reload = startPersonaEditChannel()
  try { restore() } catch { draftStorageFailed.value = true }
  window.addEventListener('beforeunload', event => {
    if (!drafts.size) return
    if (canIdentifyReload) checkCapacity(reload)
    if (!canIdentifyReload || draftStorageFailed.value) {
      event.preventDefault()
      event.returnValue = true
    }
  })
  // 浏览器刷新不一定发出 navigate。仅在即将交给同一页的重载文档时暂存一次，
  // 普通离开、换版、前进后退及不能确定目标的导航均不交接。
  window.addEventListener('pageswap', event => {
    if (!event.isTrusted || !drafts.size || !isPersonaEditReload(event.activation, location.href)) return
    try {
      const data = encodeEditDrafts(drafts, outcomes, selection.id, reload)
      if (!data) return
      sessionStorage.setItem(EDIT_DRAFT_KEY, data)
      notifyPersonaReload(reload, [...drafts].filter(([, draft]) => draft.dirty).map(([id]) => id))
    } catch {
      draftStorageFailed.value = true
    }
  })
}
