<script setup lang="ts">
import { useI18n } from '~/i18n'
const { t } = useI18n()
</script>

<template><span class="rc-new">{{ t('controlKNews.fresh') }}</span></template>

<style scoped>
.rc-new { flex: none; padding: 2px 6px; background: var(--rc-red); color: var(--rc-ink); font: 700 10px/1.2 'Inter', sans-serif; letter-spacing: .04em; text-transform: none; }
</style>
