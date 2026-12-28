/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 系统设置和全局确认框共用同一份换版状态。

import { reactive } from 'vue'
import type { ConsoleSwitchState } from './console-switch'
import { openClassicConsole, requestConsoleSwitch } from './console-switch'
import { hasUnsentDrafts, NUDGE_STORAGE_KEY, pendingNudgesAtRisk, PENDING_SHARED_KEY, pendingRoundsAtRisk, sessionNudgesMemory, sessionPendingMemory, sessionTextMemory } from './chat-drafts'
import { sharedPersonaCreateAvatar, sharedPersonaCreateDraft, sharedPersonaDrafts } from './persona-drafts'

export const sharedConsoleSwitch: ConsoleSwitchState = reactive({ open: false, href: '/', text: '' })

// 换版会丢什么：未发送的配文/图片（含纯图）、只在本页面的待确认附件或补充、未保存人格修改、未创建的新建草稿。
function switchLoss() {
  let stored: string | null = null
  let storedNudges: string | null = null
  try {
    stored = window.sessionStorage.getItem(PENDING_SHARED_KEY)
    storedNudges = window.sessionStorage.getItem(NUDGE_STORAGE_KEY)
  } catch {
    stored = null
  }
  const cd = sharedPersonaCreateDraft
  const hasCreate = cd.name.trim() !== '' || cd.model !== '' || cd.prompt.trim() !== '' ||
    sharedPersonaCreateAvatar.avatarPngBase64 !== undefined || sharedPersonaCreateAvatar.avatarProcessing
  return {
    chat: hasUnsentDrafts(undefined, sessionTextMemory.list),
    pending: pendingRoundsAtRisk(sessionPendingMemory.state, stored),
    persona: sharedPersonaDrafts.size > 0,
    nudge: pendingNudgesAtRisk(sessionNudgesMemory.list, storedNudges),
    text: sessionTextMemory.status.atRisk.size > 0,
    create: hasCreate,
  }
}

// 普通点击与弹窗确认共用同一跳转。另开标签只访问链接，不修改偏好。
export function switchLegacy(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  if (!requestConsoleSwitch(sharedConsoleSwitch, '/', switchLoss)) openClassicConsole('/')
}
