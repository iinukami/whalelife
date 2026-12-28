<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed } from 'vue'
import Icon from '@/components/ui/Icon.vue'
import { cn } from '@/lib/utils'

// 规范 3.3：数值加 tabular-nums；规范 4.3：图标固定尺寸，不随长文本压缩。
const props = withDefaults(
  defineProps<{ label: string; value: string | number; hint?: string; icon?: string; tone?: "default" | "success" | "warning" }>(),
  { hint: "", icon: "", tone: "default" },
)

const valueClass = computed(() =>
  cn(
    'text-[22px] font-semibold leading-tight tabular-nums tracking-tight sm:text-2xl',
    props.tone === 'success' && 'text-success',
    props.tone === 'warning' && 'text-warning',
  ),
)
</script>

<template>
  <div class="flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 sm:gap-3 sm:p-5">
    <div class="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
      <span class="min-w-0 truncate">{{ label }}</span>
      <Icon v-if="icon" :name="icon" class="size-[18px] text-accent-foreground/75" />
    </div>
    <p :class="cn(valueClass, 'truncate')" :title="String(value)">{{ value }}</p>
    <p v-if="hint" class="min-w-0 text-[11px] leading-normal text-muted-foreground">{{ hint }}<slot name="hintAction" /></p>
  </div>
</template>
