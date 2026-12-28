/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */

// 旧宿主不返回 idleMinutesByPlugin，不提交它不认识的字段。
type IdleOverride = { mode: 'plugin' } | { mode: 'custom'; idleMinutes: number }
export type IdleUnit = 'minutes' | 'seconds'

export interface PluginIdleDraft {
  id: string
  mode: 'global' | 'plugin' | 'custom'
  /** 出厂分钟数（plugin.yaml 的 hibernation.idleMinutes） */
  factory: number | null
  /** 出厂秒数（plugin.yaml 的 hibernation.idleSeconds） */
  factorySeconds: number | null
  keepFactory: boolean
  custom: string
  /** 自定义值的单位（分钟 / 秒）；秒数在快照的 idleSecondsByPlugin 里 */
  unit: IdleUnit
}

export interface HibernationPluginState {
  id: string
  eligible?: boolean
  pluginIdleMinutes?: number | null
  pluginIdleSeconds?: number | null
  reason?: string
  state?: 'running' | 'sleeping' | 'waking' | 'sleeping-pending' | 'inactive' | string
  rssBytes?: number
}

export interface HibernationSnapshot {
  revision: string
  enabled: boolean
  idleMinutes: number
  idleSeconds?: number
  alwaysOn: string[]
  idleMinutesByPlugin?: Record<string, IdleOverride>
  idleSecondsByPlugin?: Record<string, number>
  plugins: HibernationPluginState[]
}

export function hibernationMemoryLabel(plugin: HibernationPluginState | undefined | null): string {
  if (plugin?.state === 'sleeping') return '内存已释放'
  if (plugin?.state === 'inactive') return '内存 —'
  if (!Number.isFinite(plugin?.rssBytes) || (plugin?.rssBytes ?? 0) <= 0) return '内存暂无数据'
  return '内存 ' + ((plugin!.rssBytes!) / 1048576).toFixed(1) + ' MiB'
}

export function hibernationStateLabel(plugin: HibernationPluginState | undefined | null, fallback: string): string {
  const labels: Record<string, string> = {
    sleeping: '休眠中',
    waking: '唤醒中',
    'sleeping-pending': '正在休眠',
  }
  return (plugin?.state && labels[plugin.state]) || fallback
}

export function validIdleMinutes(value: string | number): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 1440 ? n : null
}

export function validIdleSeconds(value: string | number): number | null {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isInteger(n) && n >= 1 && n <= 86400 ? n : null
}

export function validIdleValue(value: string | number, unit: IdleUnit): number | null {
  return unit === 'seconds' ? validIdleSeconds(value) : validIdleMinutes(value)
}

export function idleUnitLabel(unit: IdleUnit): string {
  return unit === 'seconds' ? '秒' : '分钟'
}

export function idleRangeText(unit: IdleUnit): string {
  return unit === 'seconds' ? '1–86400 之间的整数秒' : '1–1440 之间的整数分钟'
}

export function pluginIdleDrafts(data: HibernationSnapshot): PluginIdleDraft[] {
  return data.plugins.filter((p) => p.eligible).map((p) => {
    const override = data.idleMinutesByPlugin?.[p.id]
    const seconds = data.idleSecondsByPlugin?.[p.id]
    return {
      id: p.id,
      mode: override?.mode ?? 'global',
      factory: validIdleMinutes(p.pluginIdleMinutes ?? ''),
      factorySeconds: validIdleSeconds(p.pluginIdleSeconds ?? ''),
      keepFactory: override?.mode === 'plugin',
      custom: seconds !== undefined ? String(seconds) : override?.mode === 'custom' ? String(override.idleMinutes) : '',
      unit: seconds !== undefined ? 'seconds' : 'minutes',
    }
  })
}

/** 这一行数字框显示的数和单位：自定义按自己存的；出厂档按声明的；跟随全局看全局框。 */
export function displayedIdle(row: PluginIdleDraft, globalValue: string, globalUnit: IdleUnit): string {
  if (row.mode === 'custom') return row.custom
  if (row.mode === 'plugin') {
    if (row.factorySeconds !== null) return String(row.factorySeconds)
    if (row.factory !== null) return String(row.factory)
    return globalValue
  }
  return globalValue
}

export function displayedIdleUnit(row: PluginIdleDraft, globalUnit: IdleUnit): IdleUnit {
  if (row.mode === 'custom') return row.unit
  if (row.mode === 'plugin') {
    if (row.factorySeconds !== null) return 'seconds'
    if (row.factory !== null) return 'minutes'
    return globalUnit
  }
  return globalUnit
}

export interface HibernationSavePayload {
  revision: string
  enabled: boolean
  idleMinutes: number
  idleSeconds?: number | null
  alwaysOn: string[]
  idleMinutesByPlugin?: Record<string, IdleOverride>
  idleSecondsByPlugin?: Record<string, number>
}

export function buildHibernationSavePayload(
  data: HibernationSnapshot, enabled: boolean, idle: { value: number; unit: IdleUnit }, selectedIds: string[], edits?: PluginIdleDraft[],
) {
  const editable = new Set(data.plugins.filter((p) => p.eligible).map((p) => p.id))
  // 未安装/不可编辑的插件保留原有常驻偏好；可编辑的按当前勾选覆盖。
  const alwaysOn = data.alwaysOn.filter((id) => !editable.has(id))
  for (const id of selectedIds) if (editable.has(id) && !alwaysOn.includes(id)) alwaysOn.push(id)
  // 新版宿主才有秒级字段（快照里有 idleSecondsByPlugin）；旧宿主只发它认识的。
  const modern = data.idleSecondsByPlugin !== undefined
  const payload: HibernationSavePayload = { revision: data.revision, enabled, alwaysOn,
    idleMinutes: idle.unit === 'seconds' ? data.idleMinutes : idle.value }
  if (modern) payload.idleSeconds = idle.unit === 'seconds' ? idle.value : null
  if (!data.idleMinutesByPlugin || !edits) return payload
  // 搜索只影响显示。保留不可编辑或不在清单中的插件偏好。
  const overrides = { ...data.idleMinutesByPlugin }
  const secondsMap: Record<string, number> = { ...(data.idleSecondsByPlugin ?? {}) }
  for (const row of edits) {
    if (!editable.has(row.id)) continue
    delete secondsMap[row.id]
    if (row.mode === 'global') delete overrides[row.id]
    else if (row.mode === 'plugin') overrides[row.id] = { mode: 'plugin' }
    else if (row.unit === 'seconds') {
      const seconds = validIdleSeconds(row.custom)
      if (seconds === null) throw new Error(row.id + ' 的闲置时间需为 1–86400 之间的整数秒。')
      secondsMap[row.id] = seconds
      // 兼容分钟：旧版只读 idleMinutesByPlugin，给它一个向上取整的整数分钟
      overrides[row.id] = { mode: 'custom', idleMinutes: Math.max(1, Math.ceil(seconds / 60)) }
    } else {
      const minutes = validIdleMinutes(row.custom)
      if (minutes === null) throw new Error(row.id + ' 的闲置时间需为 1–1440 之间的整数分钟。')
      overrides[row.id] = { mode: 'custom', idleMinutes: minutes }
    }
  }
  payload.idleMinutesByPlugin = overrides
  if (modern) payload.idleSecondsByPlugin = secondsMap
  return payload
}
