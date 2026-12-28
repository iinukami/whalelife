<!--
  Copyright (c) 2026 iinukami and contributors.
  SPDX-License-Identifier: AGPL-3.0-only
  Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
-->
<script setup vapor lang="ts">
import { computed, ref, watch } from 'vue'
import { DEFAULT_PERSONA_AVATAR, resolvePersonaAvatar } from '@/lib/persona-avatar'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  personas?: readonly any[]
  personaId?: string
  personaName?: string
  activeFallback?: boolean
  activePersona?: string
  statusPersona?: string
  statusPersonaName?: string
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  class?: string
}>(), {
  personas: () => [],
  personaId: '',
  personaName: '',
  activeFallback: false,
  activePersona: '',
  statusPersona: '',
  statusPersonaName: '',
  size: 'md',
  class: '',
})

const sizeClass = {
  xs: 'size-5',
  sm: 'size-6',
  md: 'size-7',
  lg: 'size-10',
  xl: 'size-[76px]',
} as const

const resolved = computed(() => resolvePersonaAvatar(props.personas || [], {
  personaId: props.personaId,
  personaName: props.personaName,
  activeFallback: props.activeFallback,
  activePersona: props.activePersona,
  statusPersona: props.statusPersona,
  statusPersonaName: props.statusPersonaName,
}))

const failed = ref(false)
watch(() => resolved.value.src, () => { failed.value = false })
const src = computed(() => failed.value ? DEFAULT_PERSONA_AVATAR : resolved.value.src)
const isDefault = computed(() => resolved.value.isDefault || failed.value)

function onImageError() {
  if (resolved.value.src !== DEFAULT_PERSONA_AVATAR) failed.value = true
}
</script>

<template>
  <span
    :class="cn('inline-grid shrink-0 place-items-center overflow-hidden rounded-full bg-primary-soft text-accent-foreground', sizeClass[props.size] || sizeClass.md, props.class)"
    data-persona-avatar
  >
    <img
      :src="src"
      :alt="resolved.name"
      class="h-full w-full"
      :class="isDefault ? 'bg-[#957f8f] object-contain' : 'object-cover'"
      @error="onImageError"
    />
  </span>
</template>
