<script setup lang="ts">
// Window "Novità" (owner 22/12): what Box shows on the grid, in the race and at the stop. A small copy of its panel, drawn
// with the panel's own styles and words (ControlKEngineerPanel), with made-up numbers; under it, what the spotter and the
// driver say. It runs by itself as the spotter's one does.
import { computed } from 'vue'
import { Mic, Volume2 } from '@lucide/vue'
import BoxTourPanel from '~/components/news/BoxTourPanel.vue'
import { useNewsTour } from '~/composables/useNewsTour'
import { useI18n } from '~/i18n'
import { BOX_TOUR, BOX_TOUR_START, BOX_TOUR_STILL } from '~/services/news/boxTour'

const { t } = useI18n()
const { frame, go, listeners } = useNewsTour(BOX_TOUR, BOX_TOUR_START, BOX_TOUR_STILL)
const steps = computed(() => [
  { title: t('news.box.grid'), text: t('news.box.gridText') },
  { title: t('news.box.race'), text: t('news.box.raceText') },
  { title: t('news.box.stop'), text: t('news.box.stopText') },
])
const line = computed(() => frame.value.says && { who: frame.value.says === 'yes' ? 'driver' : 'spotter', text: t(`news.box.says.${frame.value.says}`) })
</script>

<template>
  <div class="tour" data-box-tour v-on="listeners">
    <ol>
      <li v-for="(s, i) in steps" :key="i">
        <button type="button" :aria-current="frame.step === i ? 'step' : undefined" @click="go(i)"><i>{{ i + 1 }}</i><b>{{ s.title }}</b><span>{{ s.text }}</span></button>
      </li>
    </ol>
    <div class="ck" aria-hidden="true" :data-view="frame.view">
      <BoxTourPanel :frame="frame" />
      <p class="line" :class="[line ? line.who : 'none']"><template v-if="line"><component :is="line.who === 'driver' ? Mic : Volume2" :size="16" /><b>{{ line.who === 'driver' ? t('news.box.you') : 'Spotter' }}</b>«{{ line.text }}»</template></p>
    </div>
  </div>
</template>

<style scoped>
.tour { display: grid; grid-template-columns: minmax(0, 1fr) 410px; gap: 20px; }
ol { display: grid; grid-auto-rows: 1fr; gap: 8px; margin: 0; padding: 0; list-style: none; }
ol button { display: grid; grid-template-columns: 24px minmax(0, 1fr); align-content: center; align-items: center; gap: 4px 12px; width: 100%; height: 100%; padding: 12px 14px; border: 1px solid var(--rc-surface-3); background: none; color: var(--rc-ink-eyebrow); font: inherit; line-height: 1.4; text-align: left; cursor: pointer; }
ol button i { display: grid; place-items: center; width: 24px; height: 24px; background: var(--rc-surface-3); color: var(--rc-ink); font-size: 13px; font-style: normal; font-weight: 700; }
ol button b { color: var(--rc-ink); font-size: 15px; }
ol button span { grid-column: 2; }
ol button:hover { border-color: var(--rc-field-edge); }
ol button[aria-current] { border-color: var(--rc-wheel); color: var(--rc-ink); }
ol button:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 2px; }
.ck { display: flex; flex-direction: column; box-sizing: border-box; height: 372px; padding: 14px 14px 0; border: 1px solid var(--rc-field-edge); background: var(--rc-overlay-card); color: var(--rc-overlay-ink); overflow: hidden; }
.ck > :first-child { margin: auto 0; }
.line { display: flex; align-items: center; gap: 8px; flex: 0 0 46px; box-sizing: border-box; margin: 0 -14px; padding: 0 14px; border-top: 1px solid var(--rc-surface-3); border-image: var(--rc-rule-x-soft) 1; background: var(--rc-surface-1); color: var(--rc-ink); font-size: 14px; }
.line.none { border-color: transparent; background: none; }
.line b { font-weight: 700; color: var(--rc-ink-muted); }
.line.driver { background: var(--rc-driver-line); }
.tour:hover :deep(.box__spin), .tour:has(:focus-visible) :deep(.box__spin) { animation-play-state: paused; }
@media (max-width: 780px) { .tour { grid-template-columns: 1fr; } }
</style>
