<script setup lang="ts">
// PIP-809 (21/12): the "working" sign of the pilot UI - the Lucide LoaderCircle turning, as in Ctrl+K and the Box
// panel. With a label it is announced (role status); without, it only decorates a button that already says it.
import { LoaderCircle } from '@lucide/vue'

withDefaults(defineProps<{ size?: number, label?: string }>(), { size: 20, label: '' })
</script>

<template>
  <span class="rc-spinner" :role="label ? 'status' : undefined">
    <LoaderCircle :size="size" class="rc-spinner__icon" aria-hidden="true" /><span v-if="label">{{ label }}</span>
  </span>
</template>

<style scoped>
.rc-spinner { display: inline-flex; align-items: center; gap: 8px; color: var(--rc-text-muted); font-size: var(--rc-text-md); }
.rc-spinner__icon { color: var(--rc-text); animation: rc-spin 900ms linear infinite; }
@keyframes rc-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .rc-spinner__icon { animation-duration: 3s; } }
</style>
