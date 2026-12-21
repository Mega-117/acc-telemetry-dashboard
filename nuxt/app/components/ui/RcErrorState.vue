<script setup lang="ts">
// PIP-809 (21/12): a zone or page that could not load, as PagePreparationError: what happened in one sentence and a
// Retry button (rc-btn). The text is announced (role status) when it appears.
import { useI18n } from '~/i18n'
import RcButton from './RcButton.vue'

withDefaults(defineProps<{ message: string, retry?: boolean }>(), { retry: true })
defineEmits<{ retry: [] }>()
const { t } = useI18n()
</script>

<template>
  <div class="rc-error-state" role="status">
    <p>{{ message }}</p>
    <RcButton v-if="retry" arrow @click="$emit('retry')">{{ t('common.retry') }}</RcButton>
  </div>
</template>

<style scoped>
.rc-error-state { display: grid; justify-items: center; gap: 16px; padding: 32px 16px; text-align: center; color: var(--rc-ink-soft); font-size: var(--rc-text-base); }
p { margin: 0; max-width: 56ch; }
</style>
