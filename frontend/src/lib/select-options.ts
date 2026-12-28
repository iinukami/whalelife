/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

type NamedItem = { id: string; name?: string }

export function namedOptions(items: readonly NamedItem[]) {
  return items.map(({ id, name }) => ({
    value: id,
    label: name || id,
    detail: name && name !== id ? id : '',
  }))
}

export function modelSelectOptions<T extends NamedItem & { model?: string }>(
  available: readonly T[],
  eligible: (model: T) => boolean,
  fallback?: string,
  unavailable = '当前不可用',
) {
  // 比较最终显示文字，包括停用标记与「未绑定」等空选项。
  const names = new Set<string>()
  const repeated = new Set<string>()
  if (fallback) names.add(fallback)
  const labels = available.map((model) => {
    const name = model.name || model.id
    const label = name + (eligible(model) ? '' : '（' + unavailable + '）')
    for (const text of new Set([name, label])) {
      if (names.has(text)) repeated.add(text)
      names.add(text)
    }
    return label
  })
  const options = available.map((model, index) => {
    const name = model.name || model.id
    const label = labels[index]
    const showId = repeated.has(label) || repeated.has(name)
    const details: string[] = []
    // 配置 ID 有时恰与显示名或模型名相同，带上字段说明才能区分。
    if (showId) details.push('配置 ID ' + model.id)
    if (model.model && model.model !== name && (!showId || model.model !== model.id)) {
      details.push(model.model)
    }
    return {
      value: model.id,
      label,
      detail: details.join(' · '),
    }
  })
  return fallback ? [{ value: '', label: fallback }, ...options] : options
}
