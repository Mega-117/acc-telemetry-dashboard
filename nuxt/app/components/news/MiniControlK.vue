<script setup lang="ts">
// The first view of Ctrl+K, small, for the animations of "Novità": the button `sel` has the wheel's yellow edge.
import { computed } from 'vue'
import { Bell, CircleMinus, Fuel, Gauge, Headset, Toolbox, Volume2, Wrench } from '@lucide/vue'
import { useI18n } from '~/i18n'

defineProps<{ sel: number }>()
const { t } = useI18n()
const main = computed(() => [
  { icon: Gauge, text: t('quickPanel.estimate.aria') }, { icon: CircleMinus, text: `${t('controlK.fixPressuresLine1')} ${t('controlK.fixPressuresLine2')}` },
  { icon: Fuel, text: t('news.tour.minutes') }, { icon: Fuel, text: t('news.tour.session') }, { icon: Headset, text: 'Pitwall' },
  { icon: Wrench, text: 'Box' }, { icon: Toolbox, text: t('controlK.tools') }, { icon: Volume2, text: t('controlK.alerts') }, { icon: Bell, text: t('controlK.notifications') },
])
</script>

<template>
  <div class="mini">
    <span v-for="(b, i) in main" :key="i" :class="{ sel: sel === i }"><component :is="b.icon" :size="20" />{{ b.text }}</span>
  </div>
</template>

<style scoped>
.mini { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; }
span { box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; height: 62px; border: 1px solid var(--rc-field-edge); background: var(--rc-surface-1); font-size: 10px; font-weight: 500; line-height: 11px; text-align: center; }
.sel { box-shadow: 0 0 0 3px var(--rc-wheel); }
</style>
