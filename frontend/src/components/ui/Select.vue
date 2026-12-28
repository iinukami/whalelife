<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import {
  SelectContent, SelectItem, SelectItemIndicator, SelectItemText, SelectPortal,
  SelectRoot, SelectTrigger, SelectValue, SelectViewport,
} from 'reka-ui'
import Icon from '@/components/ui/Icon.vue'
import { cn } from '@/lib/utils'

// 保留调用方的标签关联与无障碍名称。属性应落到实际可聚焦的按钮上。
defineOptions({ inheritAttrs: false })
const props = defineProps<{
  modelValue?: string
  disabled?: boolean
  class?: string
  placeholder?: string
  contentClass?: string
  options: readonly { value: string; label: string; detail?: string; disabled?: boolean }[]
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

// 草稿中的连接 ID 可以暂时重复或为空。为菜单生成独立键，外部仍只接收原始值。
const items = computed(() => props.options.map((item, index) => ({
  ...item, key: index + ':' + item.value,
})))
const selected = computed(() => items.value.find((item) => item.value === (props.modelValue ?? '')))
const title = computed(() => [selected.value?.label, selected.value?.detail].filter(Boolean).join(' · ') || props.placeholder || '')
function choose(key: string) {
  const item = items.value.find((entry) => entry.key === key)
  if (!props.disabled && item && !item.disabled && item.value !== props.modelValue) {
    emit('update:modelValue', item.value)
  }
}

// 原生模态框外的元素不可交互，菜单也需要挂载在所属对话框内。
const label = shallowRef<HTMLElement>()
const portal = shallowRef<HTMLElement>()
const open = ref(false)
const disabled = computed(() => props.disabled || !items.value.length)
watch(disabled, (value) => {
  if (value) open.value = false
})
onMounted(() => {
  portal.value = label.value?.closest<HTMLElement>('dialog, [role="dialog"][aria-modal="true"]') ?? undefined
})
</script>

<template>
  <SelectRoot
    v-model:open="open"
    :model-value="selected?.key ?? ''"
    :disabled="disabled"
    @update:model-value="choose"
  >
    <SelectTrigger
      v-bind="$attrs"
      :title="title"
      :data-value="modelValue ?? ''"
      :class="cn('group flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-input bg-card px-3 text-left text-[13px] text-foreground transition-colors hover:border-primary/50 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50 data-[state=open]:border-primary data-[state=open]:ring-2 data-[state=open]:ring-ring/20', props.class)"
    >
      <SelectValue class="flex min-w-0 flex-1 items-center gap-2">
        <span ref="label" class="min-w-0 truncate" :class="{ 'max-w-2/3 shrink-0': selected?.detail }">
          {{ selected?.label || modelValue || placeholder || '暂无选项' }}
        </span>
        <span v-if="selected?.detail" class="min-w-0 truncate text-xs text-muted-foreground">{{ selected.detail }}</span>
      </SelectValue>
      <Icon name="chevron-down" class="text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
    </SelectTrigger>

    <SelectPortal :to="portal">
      <SelectContent
        position="popper"
        @escape-key-down.prevent="open = false"
        :side-offset="5"
        :collision-padding="8"
        :class="cn('z-50 max-h-[min(20rem,var(--reka-select-content-available-height))] w-[var(--reka-select-trigger-width)] min-w-[min(14rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg', contentClass)"
      >
        <SelectViewport class="min-h-0 p-1">
          <SelectItem
            v-for="item in items"
            :key="item.key"
            :value="item.key"
            :data-value="item.value"
            :disabled="item.disabled"
            :text-value="item.label"
            class="relative flex min-h-9 cursor-pointer items-center rounded-md py-2 pr-9 pl-2.5 text-[13px] leading-snug outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[state=checked]:font-medium data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50 [@media(pointer:coarse)]:min-h-11"
          >
            <SelectItemText class="min-w-0 [overflow-wrap:anywhere]">
              {{ item.label }}
              <span v-if="item.detail" class="mt-0.5 block text-xs text-muted-foreground">{{ item.detail }}</span>
            </SelectItemText>
            <SelectItemIndicator class="absolute right-2.5 text-primary"><Icon name="check" /></SelectItemIndicator>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
