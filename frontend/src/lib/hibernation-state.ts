/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { reactive } from 'vue'
import { api, post } from '@/lib/api'
import { validIdleMinutes, type buildHibernationSavePayload, type HibernationPluginState, type HibernationSnapshot } from '@/lib/plugin-hibernation'

// 插件页与休眠弹窗共享的进程内存/休眠状态快照：
export const sharedHibernation = reactive<{ data: HibernationSnapshot | null; loaded: boolean; supported: boolean }>({
  data: null,
  loaded: false,
  supported: true,
})

// 弹窗读取只接收最近一次请求。保存回执只让位给后来已确认的状态，失败的 GET 不算新快照。
let snapshotSeq = 0
let appliedSeq = 0
let activeRead: { seq: number; previousRevisions: Set<string> } | null = null
function acceptSnapshot(data: HibernationSnapshot): HibernationSnapshot | null {
  if (!data?.revision || typeof data.enabled !== 'boolean' ||
      validIdleMinutes(data.idleMinutes) === null || !Array.isArray(data.alwaysOn) || !Array.isArray(data.plugins)) return null
  sharedHibernation.data = data
  sharedHibernation.loaded = true
  sharedHibernation.supported = true
  return data
}

export async function saveHibernationState(payload: ReturnType<typeof buildHibernationSavePayload>) {
  const seq = ++snapshotSeq
  const saved = await post<HibernationSnapshot>('/api/plugin-hibernation', payload)
  // 后发的保存若没改值，版本仍然有效，先发的请求仍可能最后写入。
  // 记录本次读取期间被改过的版本，避免后到的相同值回执抹掉核对依据。
  const changed = saved?.revision !== payload.revision
  if (changed) activeRead?.previousRevisions.add(payload.revision)
  if (seq <= appliedSeq) {
    // 导航后的 GET 可能在 POST 写入前就读完，也可能读到别窗改回原值。
    // 只有读到旧版本才需核对。已有读取在途时交给它处理，避免打断新弹窗。
    if (changed && sharedHibernation.supported && sharedHibernation.data?.revision === payload.revision) {
      sharedHibernation.data = null
      if (activeRead?.seq !== snapshotSeq) void refreshHibernationState()
    }
    return
  }
  appliedSeq = seq
  // 后续刷新失败时，按钮仍能显示此次落盘结果。缺少有效回执则不再展示保存前的开关值。
  if (!acceptSnapshot(saved)) sharedHibernation.data = null
}

export async function refreshHibernationState(): Promise<HibernationSnapshot | null> {
  const seq = ++snapshotSeq
  const read = { seq, previousRevisions: new Set<string>() }
  activeRead = read
  try {
    const data = await api<HibernationSnapshot>('/api/plugin-hibernation')
    if (seq !== snapshotSeq) return null
    // GET 先读到旧值，响应却晚于保存回执时，也不能把旧值填回按钮或表单。
    if (data?.revision && read.previousRevisions.has(data.revision)) {
      sharedHibernation.data = null
      return refreshHibernationState()
    }
    const snapshot = acceptSnapshot(data)
    if (snapshot) appliedSeq = seq
    return snapshot
  } catch (err: any) {
    if (seq === snapshotSeq && err?.status === 404) {
      appliedSeq = seq
      sharedHibernation.supported = false
      sharedHibernation.loaded = true
    }
    return null
  } finally {
    if (activeRead === read) activeRead = null
  }
}

export function hibernationPluginOf(id: string): HibernationPluginState | undefined {
  return sharedHibernation.data?.plugins.find((p) => p.id === id)
}
