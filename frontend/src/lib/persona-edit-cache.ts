/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

import type { PersonaDraftState, PersonaSaveOutcomeState } from './persona-drafts'

export const EDIT_DRAFT_KEY = 'whalelife.personaEditDrafts'

export function isPersonaEditReload(activation: NavigationActivation | null, currentUrl: string): boolean {
  return activation?.navigationType === 'reload' && activation.entry?.url === currentUrl
}

type Draft = PersonaDraftState
type Outcome = PersonaSaveOutcomeState

// 已核实写入但尚未读回列表时，只留下实际写入的基线和哪些字段可跟随下一次读取。
// 不缓存配置快照、启用动作、请求或其他人格的详情。
export function draftForReload(draft: Draft, outcome?: Outcome): Draft {
  const sent = outcome?.submitted
  const saved = outcome?.persona
  // 会话缓存只保留文字草稿和版本；头像 base64 可能很大，不写入 sessionStorage。
  const cached = { ...draft }
  delete cached.avatarPngBase64
  delete cached.avatarProcessing
  delete cached.avatarToken
  if (!outcome || !sent || !saved || outcome.version === outcome.applied) return cached
  const next: Draft = {
    ...cached,
    originalName: saved.name,
    originalModel: saved.model ?? '',
    originalPrompt: sent.prompt,
    promptRevision: saved.revision,
    configRevision: outcome.config.revision,
    follow: {
      name: draft.name.trim() === sent.name,
      model: (draft.model || null) === sent.model,
      retryName: outcome.retryBase?.name,
      retryModel: outcome.retryBase?.model,
    },
  }
  return next
}

// 只有已写入且没有继续编辑的字段才跟随新列表。正文始终使用原来那一笔的版本。
export function resumeDraft(draft: Draft, latest: { name: string; model: string }, revision: string) {
  const follow = draft.follow
  if (!follow) return
  if (follow.name) draft.name = latest.name
  if (follow.model) draft.model = latest.model
  if (draft.name.trim() === latest.name || follow.retryName === latest.name) draft.originalName = latest.name
  if (draft.model === latest.model || follow.retryModel === latest.model) draft.originalModel = latest.model
  draft.configRevision = revision
  delete draft.follow
}

export function encodeEditDrafts(drafts: Map<string, Draft>, outcomes: Record<string, Outcome>, selected: string, reload?: string) {
  const rows = []
  for (const [id, draft] of drafts) {
    if (!draft.dirty) continue
    const outcome = outcomes[id]
    const pending = outcome?.inflightSubmit
    const seen = outcome?.interrupted
    rows.push({
      id,
      draft: draftForReload(draft, outcome),
      review: !!outcome?.reviewFields || !!pending && (
        pending.name !== draft.originalName.trim() || (pending.model ?? '') !== draft.originalModel
      ),
      observed: seen && { name: seen.name, model: seen.model ?? '' },
    })
  }
  return rows.length ? JSON.stringify({ rows, selected, reload }) : ''
}

type CachedRow = {
  id: string
  draft: Draft
  review: boolean
  observed?: { name: string; model: string }
}

export function decodeEditDrafts(raw: string | null): { rows: CachedRow[]; selected: string; reload?: string } {
  const empty = { rows: [], selected: '' }
  if (!raw) return empty
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data?.rows)) return empty
    const rows: CachedRow[] = []
    for (const row of data.rows) {
      const d = row?.draft
      if (typeof row?.id !== 'string' || !row.id || row.id in Object.prototype || d?.dirty !== true ||
          !d.promptRevision || !d.configRevision || typeof row.review !== 'boolean') continue
      const { name, model, prompt, originalName, originalModel, originalPrompt, promptRevision, configRevision, follow } = d
      if (![name, model, prompt, originalName, originalModel, originalPrompt, promptRevision, configRevision]
        .every(value => typeof value === 'string')) continue
      if (follow !== undefined && (typeof follow?.name !== 'boolean' || typeof follow.model !== 'boolean' ||
          [follow.retryName, follow.retryModel].some(v => v !== undefined && typeof v !== 'string'))) continue
      const observed = row.observed
      if (observed && (typeof observed.name !== 'string' || typeof observed.model !== 'string')) continue
      rows.push({ id: row.id, review: row.review, observed, draft: {
        name, model, prompt, originalName, originalModel, originalPrompt, promptRevision, configRevision, follow, dirty: true,
      } })
    }
    const reload = typeof data.reload === 'string' && /^[a-f0-9]{32}$/.test(data.reload) ? data.reload : undefined
    return { rows, selected: typeof data.selected === 'string' ? data.selected : '', reload }
  } catch {
    return empty
  }
}
