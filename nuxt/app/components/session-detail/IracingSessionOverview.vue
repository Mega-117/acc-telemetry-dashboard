<script setup lang="ts">
// PIP-793 (owner 13/12, Codex agreed): the Sessione tab of an iRacing session. Summary, pace, lap table; a lap
// opens in the Telemetria. Validity is unknown in the .ibt: nothing here calls a lap valid.
import { computed } from 'vue'
import type { IracingSession } from '~/services/telemetry/lapSources'
import { formatIracingLapTime, iracingOverview, pacePoints } from '~/services/telemetry/iracingSessionOverview'
import { useI18n } from '~/i18n'

const props = defineProps<{ session: IracingSession }>()
const emit = defineEmits<{ openLap: [lapNumber: number] }>()
const { t, intlLocale } = useI18n()

const view = computed(() => iracingOverview(props.session))
const points = computed(() => pacePoints(view.value?.rows ?? []))
const W = 600
const H = 120
const PAD = 10
const px = (x: number) => PAD + x * (W - 2 * PAD)
const py = (y: number) => PAD + y * (H - 2 * PAD)
const line = computed(() => points.value.filter(p => !p.pit).map(p => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' '))
const time = (ms: number | null) => formatIracingLapTime(ms)
const delta = (ms: number | null) => ms === null ? '' : ms === 0 ? '' : `+${(ms / 1000).toFixed(3)}`
const n1 = (v: number | null, digits = 1) => v === null ? '–' : v.toLocaleString(intlLocale.value, { minimumFractionDigits: digits, maximumFractionDigits: digits })
const deg = (v: number | null) => v === null ? '–' : `${Math.round(v)}°`
</script>

<template>
  <div v-if="view" class="ir-overview" data-testid="iracing-overview">
    <div class="ir-stats">
      <div class="ir-stat"><span>{{ t('sessionDetail.iracing.overview.laps') }}</span><strong>{{ view.laps }}</strong></div>
      <div class="ir-stat"><span>{{ t('sessionDetail.iracing.overview.best') }}</span><strong class="is-best">{{ time(view.bestMs) }}</strong></div>
      <div class="ir-stat"><span>{{ t('sessionDetail.iracing.overview.average') }}</span><strong>{{ time(view.avgCleanMs) }}</strong></div>
      <div class="ir-stat"><span>{{ t('sessionDetail.iracing.overview.bestQualify') }}</span><strong>{{ time(view.bestQualifyMs) }}</strong></div>
      <div class="ir-stat"><span>{{ t('sessionDetail.iracing.overview.bestRace') }}</span><strong>{{ time(view.bestRaceMs) }}</strong></div>
    </div>

    <section class="ir-pace" :aria-label="t('sessionDetail.iracing.overview.paceAria')">
      <h2>{{ t('sessionDetail.iracing.overview.pace') }}</h2>
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img">
        <polyline v-if="line" :points="line" class="ir-pace__line" />
        <circle v-for="p in points" :key="p.lapNumber" :cx="px(p.x)" :cy="py(p.y)" r="4"
          :class="{ 'is-best': p.best, 'is-pit': p.pit }"><title>L{{ p.lapNumber }}</title></circle>
      </svg>
    </section>

    <table class="ir-laps">
      <thead>
        <tr>
          <th>{{ t('sessionDetail.iracing.overview.lap') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.time') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.gap') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.kind') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.fuel') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.used') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.air') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.track') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.grip') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in view.rows" :key="r.lapNumber" :class="{ 'is-pit': r.pit }" tabindex="0"
          :title="t('sessionDetail.iracing.overview.openLap')" @click="emit('openLap', r.lapNumber)" @keydown.enter="emit('openLap', r.lapNumber)">
          <td>L{{ r.lapNumber }}<span v-if="r.pit" class="ir-pit">{{ t('sessionDetail.iracing.overview.pit') }}</span></td>
          <td class="num" :class="{ 'is-best': r.best }">{{ time(r.lapTimeMs) }}</td>
          <td class="num muted">{{ delta(r.deltaMs) }}</td>
          <td>{{ r.kind ? t(`sessionDetail.iracing.overview.kinds.${r.kind}`) : '–' }}</td>
          <td class="num">{{ r.fuelL === null ? '–' : `${n1(r.fuelL)} L` }}</td>
          <td class="num">{{ r.fuelUsedL === null ? '–' : `${n1(r.fuelUsedL, 2)} L` }}</td>
          <td class="num">{{ deg(r.airC) }}</td>
          <td class="num">{{ deg(r.roadC) }}</td>
          <td>{{ r.grip ? t(`data.grip.${r.grip}`) : '–' }}</td>
        </tr>
      </tbody>
    </table>
    <p class="ir-foot">{{ t('sessionDetail.iracing.overview.validityNote') }}</p>
  </div>
</template>

<style scoped>
.ir-overview { display: flex; flex-direction: column; gap: 20px; }
.ir-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.ir-stat { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border: 1px solid #ffffff1f; background: #0d0d12cc; }
.ir-stat span { font: 600 11px 'Inter', sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #8a8a90; }
.ir-stat strong { font: italic 700 22px 'Racer Display', sans-serif; font-variant-numeric: tabular-nums; color: #fff; }
.is-best { color: #c084fc !important; }
.ir-pace { border: 1px solid #ffffff1f; background: #0d0d12cc; padding: 12px 16px; }
.ir-pace h2 { margin: 0 0 8px; font: italic 800 13px 'Racer Display', sans-serif; letter-spacing: .06em; text-transform: uppercase; }
.ir-pace svg { width: 100%; height: 120px; display: block; }
.ir-pace__line { fill: none; stroke: #38bdf8; stroke-width: 2; vector-effect: non-scaling-stroke; }
.ir-pace circle { fill: #38bdf8; }
.ir-pace circle.is-best { fill: #c084fc; }
.ir-pace circle.is-pit { fill: #8a8a90; }
.ir-laps { width: 100%; border-collapse: collapse; font: 500 13px 'Inter', sans-serif; }
.ir-laps th { text-align: left; padding: 8px 10px; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #8a8a90; border-bottom: 1px solid #ffffff1f; }
.ir-laps td { padding: 9px 10px; border-bottom: 1px solid #ffffff12; }
.ir-laps tbody tr { cursor: pointer; }
.ir-laps tbody tr:hover, .ir-laps tbody tr:focus-visible { background: #ffffff0d; outline: none; }
.ir-laps tr.is-pit td { color: #8a8a90; }
.num { font-variant-numeric: tabular-nums; }
.muted { color: #8a8a90; }
.ir-pit { margin-left: 8px; font-size: 10px; letter-spacing: .08em; color: #8a8a90; }
.ir-foot { margin: 0; font-size: 12px; color: #8a8a90; }
@media (max-width: 900px) { .ir-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
