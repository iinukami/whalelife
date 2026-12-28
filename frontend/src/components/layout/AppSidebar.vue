<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import Icon from '@/components/ui/Icon.vue'
import WhaleMark from './WhaleMark.vue'
import { navigation, route, pluginHash } from '@/lib/router'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{ open?: boolean; status?: any }>(), { open: false, status: null })
const emit = defineEmits<{ (event: "close"): void }>()

// 规范 4.1：桌面固定 w-[232px]，平板收窄，移动端整块抽屉。
const asideClass = computed(() =>
  cn(
    'fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col border-r border-border bg-sidebar py-5 max-lg:transition-transform max-lg:duration-200 md:max-lg:w-[208px]',
    !props.open && 'max-lg:-translate-x-full',
  ),
)

function navClass(active: boolean) {
  return cn(
    'relative flex min-w-0 items-center gap-3 rounded-[10px] px-3 py-2 text-[13px] leading-5 transition-colors focus-visible:outline-ring/65',
    active
      ? 'bg-primary-soft font-semibold text-accent-foreground'
      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
  )
}

const modelCount = computed(() => {
  const models = props.status?.models
  return Array.isArray(models) ? models.length : 0
})

// 插件页面导航：只列出已注册且 navigation:true 的页面，与旧控制台一致。
// 声明了 console.groupChildren 的父插件会把子插件的页面收进父入口（见 core/ui/extensions.js extensionNavigation）。
function pluginList(): any[] {
  return (Array.isArray(props.status?.plugins) ? props.status.plugins : []).filter((plugin: any) => plugin && !plugin.builtin)
}
function belongs(id: string, parent: string) {
  return id === parent || id.startsWith(parent + "/")
}
function pluginGroupFor(id: string): any | null {
  return (
    pluginList()
      .filter((plugin: any) => plugin?.console?.groupChildren === true && typeof plugin.id === "string" && belongs(id, plugin.id))
      .sort((a: any, b: any) => String(a.id).length - String(b.id).length)[0] ?? null
  )
}
// 当前打开的子插件页面也归到父入口高亮（与旧控制台 extensionActiveKey 一致）。
function activeGroupId(): string {
  const current = pluginHash.value
  if (!current) return ""
  if (current.kind === "plugin") return pluginGroupFor(current.value)?.id ?? current.value
  if (current.kind === "extension") {
    const pages = Array.isArray(props.status?.pluginPages) ? props.status.pluginPages : []
    const entry = pages.find((page: any) => page?.path === current.value)
    const owner = entry?.owner || pluginList().filter((p: any) => typeof p.id === "string" && current.value.startsWith("/plugins/" + p.id + "/")).sort((a: any, b: any) => b.id.length - a.id.length)[0]?.id || ""
    return owner ? pluginGroupFor(owner)?.id ?? "" : ""
  }
  return ""
}
const pluginPages = computed<any[]>(() => {
  const pages = props.status?.pluginPages
  if (!Array.isArray(pages)) return []
  const active = new Set(pluginList().filter((plugin: any) => plugin.status === "active").map((plugin: any) => plugin.id))
  const activeGroup = activeGroupId()
  const seen = new Set<string>()
  const rows: any[] = []
  for (const page of pages) {
    if (!page || page.navigation !== true || !active.has(page.owner)) continue
    const root = pluginGroupFor(page.owner)
    const key = root ? "plugin:" + root.id : "extension:" + page.path
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      key,
      href: root ? "#plugin:" + encodeURIComponent(root.id) : pageHref(page.path),
      title: (root && (root.name || root.id)) || page.title || page.path,
      active: root ? (pluginHash.value?.kind === "plugin" && pluginHash.value.value === root.id) || activeGroup === root.id : pluginHash.value?.kind === "extension" && pluginHash.value.value === page.path,
    })
  }
  return rows
})

function pageHref(path: string) {
  return "#extension:" + encodeURIComponent(path)
}
</script>

<template>
  <div
    v-if="open"
    class="fixed inset-0 z-30 bg-foreground/30 backdrop-blur-[2px] lg:hidden"
    @click="emit('close')"
  />
  <aside :class="asideClass" aria-label="主要导航">
    <a href="#overview" class="mx-4 mb-3 flex shrink-0 items-center gap-2.5 rounded-lg px-2" @click="emit('close')">
      <span class="inline-grid size-10 shrink-0 place-items-center rounded-lg bg-primary-soft text-accent-foreground">
        <WhaleMark class="size-[34px]" />
      </span>
      <span class="flex min-w-0 flex-col gap-0.5">
        <span class="text-[20px] font-bold leading-tight tracking-tight">WhaleLife</span>
        <span class="text-[10px] leading-none tracking-[0.08em] text-muted-foreground">鲸鲸的工作空间</span>
      </span>
    </a>

    <div class="scroll-compact min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
      <template v-for="group in navigation" :key="group.label">
        <p class="px-3 pb-1.5 pt-3 text-[11px] font-semibold leading-4 tracking-wider text-muted-foreground">
          {{ group.label }}
        </p>
        <nav class="grid gap-1" :aria-label="group.label + '导航'">
          <a
            v-for="item in group.items"
            :key="item.id"
            :href="'#' + item.id"
            :aria-current="route.id === item.id ? 'page' : undefined"
            :class="navClass(route.id === item.id)"
            @click="emit('close')"
          >
            <Icon :name="item.icon" class="size-[18px]" />
            <span class="truncate">{{ item.label }}</span>
            <span
              v-if="item.id === 'models' && modelCount > 0"
              class="ml-auto rounded-md bg-secondary px-1.5 text-[10px] font-medium tabular-nums text-secondary-foreground"
            >{{ modelCount }}</span>
          </a>
        </nav>
      </template>

      <template v-if="pluginPages.length">
        <p class="px-3 pb-1.5 pt-3 text-[11px] font-semibold leading-4 tracking-wider text-muted-foreground">
          插件页面
        </p>
        <nav class="grid gap-1" aria-label="插件页面导航">
          <a
            v-for="page in pluginPages"
            :key="page.key"
            :href="page.href"
            :aria-current="page.active ? 'page' : undefined"
            :class="navClass(page.active)"
            @click="emit('close')"
          >
            <Icon name="puzzle" class="size-[18px]" />
            <span class="truncate">{{ page.title }}</span>
          </a>
        </nav>
      </template>
    </div>

    <div class="mx-4 flex shrink-0 items-center gap-2.5 border-t border-border px-2 pt-4 text-[11px] leading-none text-muted-foreground">
      <span class="size-1.5 shrink-0 rounded-full bg-success" />
      <span class="flex min-w-0 flex-col gap-1">
        <span class="truncate">本地工作空间</span>
        <span class="truncate text-[10px]">WhaleLife · 控制台</span>
      </span>
      <Icon name="lock" class="ml-auto size-3.5" />
    </div>
  </aside>
</template>
