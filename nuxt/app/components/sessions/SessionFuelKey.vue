<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from '~/i18n'
const { t } = useI18n()
const showFuelKey = ref(false)
</script>

<template>
  <button type="button" class="fuel-key" aria-label="Q / G" :aria-expanded="showFuelKey" @click="showFuelKey=!showFuelKey" @keydown.esc="showFuelKey=false">
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7v2"/></svg>
  </button>
  <p v-if="showFuelKey" class="fuel-key-note">{{ t('sessions.list.timesNote') }}</p>
</template>

<style scoped lang="scss">
@use '@/assets/scss/phone' as phone;
.fuel-key,.fuel-key-note {display:none}
@include phone.phone {
  .fuel-key {display:grid;place-items:center;width:44px;height:44px;background:transparent;color:var(--rc-ink-check)}
  .fuel-key-note {display:block;flex-basis:100%;margin:0;font-size:14px;line-height:1.45}
}
</style>
