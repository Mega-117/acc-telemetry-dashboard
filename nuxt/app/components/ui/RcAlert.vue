<script setup lang="ts">
// PIP-809 (21/12): a message about the whole form or zone, as the race calendar's general error (PIP-641): a red line
// on the left, light red background, text 13 px. tone info/success use the same shape in their colour. Errors are
// announced at once (role alert), the others politely (role status).
withDefaults(defineProps<{ tone?: 'error' | 'warning' | 'success' | 'info' }>(), { tone: 'error' })
</script>

<template>
  <div :class="['rc-alert', `rc-alert--${tone}`]" :role="tone === 'error' ? 'alert' : 'status'"><slot /></div>
</template>

<style scoped>
.rc-alert { --tone: var(--rc-red); --tone-text: var(--rc-error-text); display: block; padding: 8px 12px; border-left: 2px solid var(--tone); background: color-mix(in srgb, var(--tone) 4%, transparent); color: var(--tone-text); font-size: var(--rc-text-md); line-height: 1.45; }
.rc-alert--warning { --tone: var(--rc-warning); --tone-text: var(--rc-warning-text); }
.rc-alert--success { --tone: var(--rc-success); --tone-text: var(--rc-success-text); }
.rc-alert--info { --tone: var(--rc-info); --tone-text: var(--rc-info-text); }
</style>
