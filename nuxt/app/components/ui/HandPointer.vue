<script setup lang="ts">
// PIP-817 (owner 23/12, rule R11): the hand that shows where to press, one everywhere. One closed silhouette, so it is
// solid; the fingers are only lines drawn on it.
withDefaults(defineProps<{ size?: number, strokeWidth?: number }>(), { size: 36, strokeWidth: 1.4 })
</script>

<template>
  <svg class="hand-pointer" :width="size" :height="size" viewBox="0 0 24 24" :stroke-width="strokeWidth" aria-hidden="true">
    <path d="M6 14V4a2 2 0 0 1 4 0v5a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82Z" />
    <path class="line" d="M10 9v3M14 10v2M18 11v1" />
  </svg>
</template>

<style scoped>
.hand-pointer { overflow: visible; fill: var(--rc-ink); stroke: var(--rc-field); stroke-linecap: round; stroke-linejoin: round; }
.line { fill: none; }
</style>
