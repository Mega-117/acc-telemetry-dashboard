<script setup lang="ts">
// Window "Novità" (owner 22/12, approved draft): where the spotter's settings are. A small copy of Ctrl+K that walks by
// itself as the driver would - the selection moves to Avvisi, then to Impostazioni spotter, then the list stays a while.
// The mouse over it (or the focus in it) stops it; the three steps can be pressed. The words are Ctrl+K's own.
import { computed } from 'vue'
import { ArrowLeft, Flag, Gauge, Info, Radio, Route, Settings, Target } from '@lucide/vue'
import MiniControlK from '~/components/news/MiniControlK.vue'
import { useNewsTour } from '~/composables/useNewsTour'
import { usePublicPath } from '~/composables/usePublicPath'
import { useI18n } from '~/i18n'
import { TOUR, TOUR_STEP_START, type TourView } from '~/services/news/spotterTour'
import { SPOTTER_GROUPS } from '~/services/spotter/spotterGroups'

const { t } = useI18n()
const { getPublicPath } = usePublicPath()
const { frame, go, listeners } = useNewsTour(TOUR, TOUR_STEP_START, [0, TOUR_STEP_START[1]!, TOUR.length - 1])
const alerts = computed(() => [
  { icon: Flag, text: t('quickPanel.voice.laps'), on: true }, { icon: Route, text: t('quickPanel.voice.references'), on: true },
  { icon: Gauge, text: t('quickPanel.voice.pressures'), on: true }, { icon: Target, text: t('quickPanel.voice.target'), on: false },
  { icon: Radio, text: t('quickPanel.voice.spotter'), on: true },
])
// as a new driver finds it: cars left and right off - the one the tour switches on
const rows = computed(() => [...SPOTTER_GROUPS.map(g => ({ text: t(`quickPanel.spotterSettings.groups.${g.id}` as never) as string, on: g.defaultOn || (g.id === 'side' && !!frame.value.switched) })),
  { text: t('quickPanel.spotterSettings.boxProposals'), on: true }])
const is = (view: TourView, sel: number) => frame.value.view === view && frame.value.sel === sel
</script>

<template>
  <div class="tour" data-spotter-tour v-on="listeners">
    <ol>
      <li v-for="(label, i) in [t('news.tour.open'), t('controlK.alerts'), t('quickPanel.voice.spotterSettings')]" :key="i">
        <button type="button" :aria-current="frame.step === i ? 'step' : undefined" @click="go(i)">
          <i>{{ i + 1 }}</i><b>{{ label }}<template v-if="i === 0"> <kbd>Ctrl</kbd> <kbd>K</kbd></template></b>
        </button>
      </li>
    </ol>
    <div class="ck" aria-hidden="true" :data-view="frame.view">
      <img :src="getPublicPath('/branding/auth/racercore-rc.svg')" alt="">
      <Transition name="view" mode="out-in">
        <MiniControlK v-if="frame.view === 'main'" key="main" class="view" :sel="frame.sel" />
        <div v-else-if="frame.view === 'alerts'" key="alerts" class="view">
          <div class="head"><i><ArrowLeft :size="16" /></i>{{ t('controlK.voiceAlerts') }}</div>
          <div class="grid">
            <span v-for="(b, i) in alerts" :key="i" class="cell" :class="{ on: b.on, sel: is('alerts', i) }"><component :is="b.icon" :size="20" />{{ b.text }}<small>{{ b.on ? 'ON' : 'OFF' }}</small></span>
            <span class="cell wide" :class="{ sel: is('alerts', alerts.length) }"><Settings :size="20" /><em>{{ t('quickPanel.voice.spotterSettings') }}</em></span>
          </div>
        </div>
        <div v-else key="settings" class="view">
          <div class="head line"><i><ArrowLeft :size="16" /></i>{{ t('quickPanel.spotterSettings.title') }}<i class="info"><Info :size="16" /></i></div>
          <div v-for="(row, i) in rows" :key="i" class="row"><span>{{ row.text }}</span><b :class="{ on: row.on, sel: is('settings', i) }">{{ row.on ? 'ON' : 'OFF' }}</b></div>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.tour { display: grid; grid-template-columns: minmax(0, 1fr) 410px; gap: 20px; }
ol { display: grid; grid-auto-rows: 1fr; gap: 8px; margin: 0; padding: 0; list-style: none; }
ol button { display: grid; grid-template-columns: 24px minmax(0, 1fr); align-content: center; align-items: center; gap: 4px 12px; width: 100%; height: 100%; padding: 12px 14px; border: 1px solid var(--rc-surface-3); background: none; color: var(--rc-ink-eyebrow); font: inherit; line-height: 1.4; text-align: left; cursor: pointer; }
ol button i { display: grid; place-items: center; width: 24px; height: 24px; background: var(--rc-surface-3); color: var(--rc-ink); font-size: 13px; font-style: normal; font-weight: 700; }
ol button b { color: var(--rc-ink); font-size: 15px; }
ol button:hover { color: var(--rc-ink); border-color: var(--rc-field-edge); }
ol button[aria-current] { color: var(--rc-ink); border-color: var(--rc-wheel); }
ol button:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 2px; }
kbd { margin-left: 4px; padding: 2px 7px; border: 1px solid var(--rc-field-edge); background: var(--rc-surface-2); color: var(--rc-ink); font: inherit; font-size: 12px; font-weight: 600; }
/* Ctrl+K's own look (QuickPanelVoiceControls.vue, SpotterSettingsPanel.vue, _training-overlay.scss) */
.ck { position: relative; display: flex; align-items: center; gap: 8px; box-sizing: border-box; height: 296px; padding: 10px; border: 1px solid var(--rc-field-edge); background: var(--rc-overlay-card); color: var(--rc-overlay-ink); font-size: 12px; overflow: hidden; }
.ck > img { flex: 0 0 44px; width: 44px; }
.view { flex: 1; min-width: 0; }
.grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; }
.cell { position: relative; box-sizing: border-box; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; height: 62px; border: 1px solid var(--rc-off-edge); background: var(--rc-off); font-size: 10px; font-weight: 600; line-height: 11px; text-align: center; }
.cell small { font-size: 9px; font-weight: 800; letter-spacing: .6px; }
.cell.wide { grid-column: 4 / 6; flex-direction: row; gap: 6px; }
.cell.wide em { max-width: 72px; font-style: normal; }
.on { border-color: var(--rc-on-edge) !important; background: var(--rc-on) !important; color: var(--rc-on-ink) !important; }
.sel { box-shadow: 0 0 0 3px var(--rc-wheel); z-index: 1; }
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; color: var(--rc-ink); font-size: 14px; font-weight: 600; }
.head i { display: grid; place-items: center; width: 28px; height: 28px; border: 1px solid var(--rc-field-edge); }
.head .info { margin-left: auto; }
.row { display: flex; align-items: center; justify-content: space-between; height: 31px; border-bottom: 1px solid var(--rc-surface-3); border-image: var(--rc-rule-x-soft) 1; }
.row b { position: relative; display: grid; place-items: center; box-sizing: border-box; width: 52px; height: 22px; border: 1px solid var(--rc-off-edge); background: var(--rc-off); font-size: 10px; font-weight: 800; letter-spacing: .6px; }
.view-enter-active { transition: opacity 180ms ease, transform 180ms ease; }
.view-leave-active { transition: opacity 90ms ease; }
.view-enter-from { opacity: 0; transform: translateX(12px); }
.view-leave-to { opacity: 0; }
@media (max-width: 780px) { .tour { grid-template-columns: 1fr; } }
@media (prefers-reduced-motion: reduce) { .view-enter-active, .view-leave-active { transition: none; } }
</style>
