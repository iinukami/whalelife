<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import PageHeader from '@/components/layout/PageHeader.vue'
import StatCard from '@/components/layout/StatCard.vue'
import WhaleMark from '@/components/layout/WhaleMark.vue'
import Button from '@/components/ui/Button.vue'
import Badge from '@/components/ui/Badge.vue'
import Card from '@/components/ui/Card.vue'
import CardHeader from '@/components/ui/CardHeader.vue'
import CardTitle from '@/components/ui/CardTitle.vue'
import CardContent from '@/components/ui/CardContent.vue'
import Icon from '@/components/ui/Icon.vue'
import { navigate } from '@/lib/router'

const props = withDefaults(defineProps<{ status?: any }>(), { status: null })

// 规范 3.3：数值一律 tabular-nums，未知值统一显示破折号，不猜测数据。
function formatBytes(bytes: unknown) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  let index = 0
  let size = value
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return (index === 0 ? String(Math.round(size)) : size.toFixed(1)) + " " + units[index]
}

const models = computed<any[]>(() => (Array.isArray(props.status?.models) ? props.status.models : []))
// /api/status 的 plugins 含内置核心服务（builtin:true），只统计用户安装的插件。
const plugins = computed<any[]>(() => (Array.isArray(props.status?.plugins) ? props.status.plugins.filter((plugin: any) => !plugin?.builtin) : []))
const personaName = computed(() => props.status?.personaName || props.status?.persona || "—")
// 主干 permission 只有 off/ask/full 三档（core/permission.ts），显示中文。
const permission = computed(() => {
  const value = String(props.status?.permission ?? "")
  if (value === "full") return "完全允许"
  if (value === "ask") return "每次确认"
  if (value === "off") return "已关闭"
  return value || "—"
})

// 记忆更新时间是 ISO 字符串，按浏览器本地时区格式化，避免直接显示 UTC 原文。
function formatTime(value: unknown) {
  if (!value) return "—"
  const text = String(value)
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) return text
  const pad = (input: number) => String(input).padStart(2, "0")
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " +
    pad(date.getHours()) + ":" + pad(date.getMinutes())
}
// 主干 /api/status 的 clock 是对象 { timezone, local, ... }，老版本可能是字符串，两者都兼容。
const clock = computed(() => {
  const value = props.status?.clock
  if (!value) return "—"
  if (typeof value === "string") return value
  return value.local || "—"
})

const rows = computed(() => [
  {
    icon: "grid", label: "核心状态",
    value: props.status?.core === "running" ? "运行中" : "未连接",
    badge: props.status?.core === "running" ? "success" as const : "outline" as const,
  },
  { icon: "persona", label: "当前人格", value: personaName.value },
  { icon: "lock", label: "使用权限", value: permission.value },
  { icon: "database", label: "记忆存储", value: props.status?.memory ? formatBytes(props.status.memory.bytes) : "—" },
  { icon: "refresh", label: "记忆更新时间", value: formatTime(props.status?.memory?.updatedAt) },
  { icon: "monitor", label: "本地时钟", value: clock.value },
])
</script>

<template>
  <PageHeader eyebrow="工作空间" title="概览" description="本机模型、人格、插件与记忆的当前状态。" />

  <section class="@container mb-5">
    <div class="grid grid-cols-2 gap-3 @2xl:grid-cols-4 @4xl:gap-4">
      <StatCard label="已配置模型" :value="models.length" hint="对话、向量等用途" icon="cube" />
      <StatCard label="人格" :value="personaName" :hint="'权限：' + permission" icon="persona" />
      <StatCard label="插件" :value="plugins.length" hint="已安装" icon="puzzle">
        <template #hintAction>
          <span aria-hidden="true"> · </span>
          <a href="#store" class="relative font-medium text-accent-foreground underline-offset-2 hover:underline after:absolute after:inset-x-0 after:top-1/2 after:h-11 after:-translate-y-1/2">插件商店</a>
        </template>
      </StatCard>
      <StatCard
        label="记忆会话"
        :value="status?.memory?.files ?? 0"
        :hint="formatBytes(status?.memory?.bytes)"
        icon="database"
      />
    </div>
  </section>

  <section class="@container">
    <div class="grid gap-5 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div class="flex min-w-0 flex-col gap-5">
        <section class="relative isolate overflow-hidden rounded-xl border border-border bg-linear-to-br from-card to-primary-soft p-5 sm:p-7 dark:to-primary/20">
          <WhaleMark class="pointer-events-none absolute right-2 bottom-2 -z-10 size-16 -rotate-6 text-accent-foreground opacity-50 sm:right-5 sm:bottom-4 sm:size-24" />
          <p class="text-[10px] font-semibold tracking-[0.16em] text-accent-foreground">HELLO, WHALELIFE</p>
          <h2 class="mt-2 text-lg font-semibold tracking-tight">欢迎回到鲸鲸的工作空间</h2>
          <p class="mt-2 text-[13px] leading-relaxed text-muted-foreground sm:pr-16">
            {{ models.length ? "为不同的任务搭配模型，或继续上次的对话。" : "接入模型，选好人格，开始第一段对话。" }}
          </p>
          <div class="mt-5 flex flex-wrap gap-2.5 pr-12 sm:pr-20">
            <Button class="max-sm:gap-1 max-sm:px-2 dark:text-background" @click="navigate('models')"><Icon name="plus" />管理模型</Button>
            <Button variant="outline" class="max-sm:gap-1 max-sm:px-2" @click="navigate('chat')">
              开始聊天<Icon name="chevron-down" class="-rotate-90" />
            </Button>
          </div>
        </section>

        <Card class="flex-1">
          <CardHeader class="flex-row items-center justify-between border-b border-border py-4">
            <CardTitle class="text-base">模型服务</CardTitle>
            <Button v-if="models.length" variant="ghost" size="sm" class="h-auto px-0 text-accent-foreground" @click="navigate('models')">
              查看全部模型<Icon name="chevron-down" class="-rotate-90" />
            </Button>
          </CardHeader>
          <CardContent v-if="!models.length" class="flex flex-col items-center justify-center gap-2.5 pt-4 text-center">
            <span class="grid size-10 place-items-center rounded-xl bg-primary-soft text-accent-foreground">
              <Icon name="cube" class="size-5" />
            </span>
            <p class="text-xs text-muted-foreground">尚未配置模型服务</p>
            <Button variant="outline" size="sm" @click="navigate('models')">去配置</Button>
          </CardContent>
          <CardContent v-else class="flex flex-col justify-center py-2">
            <ul class="divide-y divide-border">
              <li
                v-for="model in models.slice(0, 4)"
                :key="model.id"
                class="flex min-w-0 items-center gap-3 py-3"
              >
                <Icon name="cube" class="text-accent-foreground" />
                <span class="min-w-0 truncate text-[13px] font-medium" :title="model.id">{{ model.id }}</span>
                <span v-if="model.model && model.model !== model.id" class="ml-auto min-w-0 max-w-1/2 truncate font-mono text-xs text-muted-foreground" :title="model.model">
                  {{ model.model }}
                </span>
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>

      <Card class="min-w-0">
        <CardHeader class="flex-row items-center justify-between border-b border-border py-4">
          <CardTitle class="text-base">工作空间状态</CardTitle>
          <Badge variant="secondary">本地</Badge>
        </CardHeader>
        <CardContent class="flex flex-col py-2">
          <ul class="flex flex-1 flex-col divide-y divide-border">
            <li v-for="row in rows" :key="row.label" class="flex flex-1 items-center gap-2.5 py-2.5">
              <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-accent-foreground">
                <Icon :name="row.icon" class="size-[17px]" />
              </span>
              <span class="shrink-0 text-xs text-secondary-foreground">{{ row.label }}</span>
              <Badge v-if="row.badge" :variant="row.badge" class="ml-auto rounded-full px-2.5 py-1">
                <i class="size-1.5 rounded-full bg-current" aria-hidden="true" />{{ row.value }}
              </Badge>
              <span v-else class="ml-auto min-w-0 text-right text-[13px] font-medium tabular-nums [overflow-wrap:anywhere]">{{ row.value }}</span>
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  </section>
</template>
