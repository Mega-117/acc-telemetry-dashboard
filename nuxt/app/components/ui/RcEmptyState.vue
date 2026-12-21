<script setup lang="ts">
// PIP-809 (21/12): "nothing here yet" in the pilot UI - muted text where the content would be (as the empty rows of
// Statistiche and the track page), optionally one action that fills it. Never a big illustration: the page stays
// quiet.
withDefaults(defineProps<{ message: string, align?: 'start' | 'center' }>(), { align: 'center' })
</script>

<template>
  <div :class="['rc-empty', `rc-empty--${align}`]" role="status">
    <p>{{ message }}</p><slot name="action" />
  </div>
</template>

<style scoped>
.rc-empty { display: grid; gap: 12px; padding: 24px 16px; color: var(--rc-ink-quiet); font-size: var(--rc-text-md); line-height: 1.5; }
.rc-empty--center { justify-items: center; text-align: center; }
.rc-empty--start { justify-items: start; }
p { margin: 0; max-width: 56ch; }
</style>
