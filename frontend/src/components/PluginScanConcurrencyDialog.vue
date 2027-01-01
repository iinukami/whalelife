<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
// 加载并发（高级）：启动时同时扫描/加载多少个顶层插件目录。与旧版 core/ui/plugin-timeouts.js 用同一 /api/plugin-runtime 契约。
import { ref } from 'vue'
import Button from '@/components/ui/Button.vue'
import Icon from '@/components/ui/Icon.vue'
import { api, post } from '@/lib/api'

const open = ref(false)
const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
const notice = ref('')
const noticeError = ref(false)
const draft = ref('1')
const data = ref<any>(null)
let requestId = 0

async function openDialog() {
  if (open.value) return
  const id = ++requestId
  open.value = true
  loading.value = true
  data.value = null
  loadError.value = ''
  notice.value = ''
  noticeError.value = false
  try {
    const next = await api<any>('/api/plugin-runtime')
    if (id !== requestId) return
    data.value = next
    draft.value = String(next.scanConcurrency ?? 1)
  } catch (error: any) {
    if (id === requestId) loadError.value = String(error?.message ?? '无法读取插件运行设置')
  } finally {
    if (id === requestId) loading.value = false
  }
}

function bounds() {
  const b = data.value?.scanConcurrencyBounds
  return { min: Number(b?.min ?? 1), max: Number(b?.max ?? 16) }
}

async function save() {
  if (saving.value || !data.value) return
  const { min, max } = bounds()
  const value = Number(draft.value)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    notice.value = '请填写 ' + min + '–' + max + ' 之间的整数。'
    noticeError.value = true
    return
  }
  saving.value = true
  notice.value = '正在保存…'
  noticeError.value = false
  try {
    const saved = await post<any>('/api/plugin-runtime', { revision: data.value.revision, scanConcurrency: value })
    data.value = { ...data.value, ...saved }
    draft.value = String(saved.scanConcurrency ?? value)
    notice.value = '已保存：加载并发 ' + (saved.scanConcurrency ?? value) + '；下次启动宿主时生效。'
  } catch (error: any) {
    notice.value = String(error?.message ?? '保存失败')
    noticeError.value = true
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Button
    id="plugin-scan-concurrency-open"
    variant="outline"
    size="sm"
    title="高级设置：启动时加载插件的并发数（默认 1，串行）"
    aria-haspopup="dialog"
    @click="openDialog"
  ><Icon name="grid" />加载并发（高级）</Button>

  <Teleport to="body">
    <div
      v-if="open"
      id="plugin-scan-concurrency-dialog"
      class="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="插件加载并发（高级设置）"
      @click.self="!saving && (open = false)"
    >
      <div class="scroll-compact max-h-[90vh] w-[min(520px,96vw)] overflow-auto rounded-xl border border-border bg-card p-4 text-sm shadow-2xl [overflow-wrap:anywhere]">
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-base font-semibold">插件加载并发（高级设置）</h2>
          <Button variant="ghost" size="sm" :disabled="saving" @click="open = false">关闭</Button>
        </div>
        <p v-if="loadError" role="alert" class="mb-3 text-xs text-destructive">{{ loadError }}</p>
        <p v-if="loading" class="py-6 text-center text-xs text-muted-foreground">正在读取插件运行设置…</p>
        <template v-else-if="data">
          <p class="mb-3 text-xs leading-relaxed text-muted-foreground">
            启动时同时加载的插件目录数，默认 1（逐个加载）。可先试 2 或 4，再根据启动耗时、CPU 和内存占用调整。允许 {{ bounds().min }}–{{ bounds().max }}。
          </p>
          <label class="mb-2 flex flex-col gap-1">
            <span class="text-xs font-medium">加载并发</span>
            <input
              id="plugin-scan-concurrency-value"
              v-model="draft"
              type="number"
              :min="bounds().min"
              :max="bounds().max"
              step="1"
              :disabled="saving"
              class="h-9 w-full max-w-[160px] rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            />
          </label>
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <Button id="plugin-scan-concurrency-save" size="sm" :disabled="saving" @click="save">保存</Button>
            <small class="text-xs text-muted-foreground">{{ data.activeScanConcurrency === undefined ? '运行中的并发未知（当前宿主尚未加载这一项，重启宿主后可见）' : '运行中的并发 ' + data.activeScanConcurrency }}；保存后下次启动宿主（重新扫描插件目录）时生效。</small>
          </div>
        </template>
        <p v-if="notice" role="status" :class="noticeError ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'">{{ notice }}</p>
      </div>
    </div>
  </Teleport>
</template>
