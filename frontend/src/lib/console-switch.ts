/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 换版前提示未发送的图文、只在当前页面的待确认附件或未保存的人格修改，允许用户取消。

export interface ConsoleSwitchState {
  open: boolean
  href: string
  text: string
}

/** 换版可能丢失的内容（按类别）：用于生成明确的丢失提示，避免只说「配文或图片」而漏掉纯图/附件/人格草稿。 */
export interface ConsoleSwitchLoss {
  /** 未发送的配文或图片（含只有图片没有配文）。 */
  chat: boolean
  /** 待确认附件只在当前页面可恢复（写入浏览器会话存储失败或已降级）。 */
  pending: boolean
  /** 未保存的人格修改。 */
  persona: boolean
  /** 只在当前页面可找回的待确认补充消息（未写入会话存储的补充）。 */
  nudge?: boolean
  text?: boolean
  /** 已填写但未提交创建的新建人格草稿。 */
  create?: boolean
}

export const CONSOLE_SWITCH_LOSS_TEXT = '当前有未发送的配文或图片，切换控制台后会丢失。'

// 仅接收经典版主动切换。直访、书签和默认入口的自动跳转都不写偏好。
export function rememberConsoleSwitch() {
  if (location.hash !== '#switch-console') return
  history.replaceState(history.state, '', location.pathname)
  try {
    const from = new URL(document.referrer)
    if (from.origin === location.origin && from.pathname === '/') {
      localStorage.setItem('whalelife.console', 'vue')
    }
  } catch { /* 无来源或存储不可用时仍可以使用本次打开的界面 */ }
}

export function openClassicConsole(href: string) {
  window.location.assign(href + '#switch-console')
}

export function emptyConsoleSwitchState(): ConsoleSwitchState {
  return { open: false, href: '/', text: '' }
}

export function consoleSwitchLossItems(loss: ConsoleSwitchLoss): string[] {
  const items: string[] = []
  if (loss.chat) items.push('未发送的配文或图片')
  if (loss.pending) items.push('只在当前页面可恢复的待确认附件')
  if (loss.persona) items.push('未保存的人格修改')
  if (loss.nudge) items.push('只在当前页面可找回的补充消息')
  if (loss.text) items.push('只在当前页面可找回的待确认文字')
  if (loss.create) items.push('未创建的新建人格草稿')
  return items
}

export function consoleSwitchLossText(loss: ConsoleSwitchLoss): string {
  const items = consoleSwitchLossItems(loss)
  if (!items.length) return ''
  return '当前有' + items.join('、') + '，切换控制台后会丢失。'
}

/** 返回 true 表示已拦截，等待用户确认；false 表示可直接按链接跳转。 */
export function requestConsoleSwitch(
  state: ConsoleSwitchState,
  href: string,
  hasUnsent: () => boolean | ConsoleSwitchLoss,
): boolean {
  const result = hasUnsent()
  const loss: ConsoleSwitchLoss =
    typeof result === 'boolean'
      ? { chat: result, pending: false, persona: false }
      : result
  const text = consoleSwitchLossText(loss)
  if (!text) return false
  state.open = true
  state.href = href
  state.text = text
  return true
}

/** 用户确认换版：关闭提示并返回要跳转的地址。 */
export function confirmConsoleSwitch(state: ConsoleSwitchState): string {
  const href = state.href || '/'
  state.open = false
  return href
}

export function cancelConsoleSwitch(state: ConsoleSwitchState): void {
  state.open = false
}
