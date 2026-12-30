<script setup lang="ts">
// PIP-793 (owner 13/12): the Sessione tab of an iRacing session. Summary with the session's conditions in iRacing's
// words, the pace as a real chart (Chart.js, as ACC's), and the essential lap table: lap, time, gap, official sectors.
// A lap opens in the Telemetria. Validity is unknown in the .ibt: nothing here calls a lap valid.
import { computed } from 'vue'
import { Line } from 'vue-chartjs'
import { Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, type TooltipItem } from 'chart.js'
import type { IracingSession } from '~/services/telemetry/lapSources'
import { formatIracingLapTime, formatSectorTime, iracingOverview } from '~/services/telemetry/iracingSessionOverview'
import { useI18n } from '~/i18n'

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip)

// `notes`: the game's own words for the footnote (PIP-795: LMU), iRacing's by default.
const props = defineProps<{ session: IracingSession, notes?: string }>()
const emit = defineEmits<{ openLap: [lapNumber: number] }>()
const { t } = useI18n()

const view = computed(() => iracingOverview(props.session))
const time = (ms: number | null) => formatIracingLapTime(ms)
const delta = (ms: number | null) => ms === null || ms === 0 ? '' : `+${(ms / 1000).toFixed(3)}`
const deg = (v: number | null) => v === null ? '–' : `${Math.round(v)}°`
const trackState = computed(() => {
  const v = view.value
  if (!v) return ''
  const wet = v.wetness !== null && v.wetness > 1 ? t(`sessionDetail.iracing.overview.wetness.${v.wetness}` as never) : ''
  const rubber = v.rubber ? t(`sessionDetail.iracing.overview.rubber.${v.rubber}` as never) : ''
  const dry = v.wetness === 1 ? t('sessionDetail.iracing.overview.wetness.1' as never) : ''
  return [wet || dry, rubber].filter(Boolean).join(', ') || '–'
})

// Pit laps (out-laps, in-laps) are left out of the line: their time would squash the scale of the laps driven.
const BLUE = '#3b82f6'
const BEST = '#c084fc'
const chartData = computed(() => {
  const rows = view.value?.rows ?? []
  return {
    labels: rows.map(r => `L${r.lapNumber}`),
    datasets: [{
      label: t('sessionDetail.iracing.overview.time'),
      data: rows.map(r => r.pit ? null : r.lapTimeMs / 1000),
      borderColor: BLUE,
      backgroundColor: 'rgba(59,130,246,0.1)',
      pointBackgroundColor: rows.map(r => r.best ? BEST : BLUE),
      pointBorderColor: rows.map(r => r.best ? BEST : BLUE),
      pointRadius: rows.map(r => r.best ? 6 : 4),
      pointBorderWidth: 2,
      tension: 0,
      spanGaps: true,
    }],
  }
})
const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: 'rgba(15,15,25,0.95)',
      callbacks: { label: (ctx: TooltipItem<'line'>) => typeof ctx.raw === 'number' ? formatIracingLapTime(ctx.raw * 1000) : '' },
    },
  },
  scales: {
    x: { grid: { color: 'rgba(255,255,255,0.08)' }, ticks: { color: 'rgba(255,255,255,0.6)', font: { size: 11 } } },
    y: { grid: { color: 'rgba(255,255,255,0.08)' }, ticks: { color: 'rgba(255,255,255,0.6)', font: { size: 11 },
      callback: (v: string | number) => typeof v === 'number' ? formatIracingLapTime(v * 1000) : v } },
  },
}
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
    <p class="ir-conditions" data-testid="iracing-conditions">
      <span>{{ t('sessionDetail.iracing.overview.air') }} <strong>{{ deg(view.airC) }}</strong></span>
      <span>{{ t('sessionDetail.iracing.overview.track') }} <strong>{{ deg(view.roadC) }}</strong></span>
      <span>{{ t('sessionDetail.iracing.overview.trackState') }} <strong>{{ trackState }}</strong></span>
    </p>

    <section class="ir-pace" :aria-label="t('sessionDetail.iracing.overview.paceAria')">
      <h2>{{ t('sessionDetail.iracing.overview.pace') }}</h2>
      <div class="ir-pace__chart"><Line :data="chartData" :options="chartOptions" /></div>
    </section>

    <table class="ir-laps">
      <thead>
        <tr>
          <th>{{ t('sessionDetail.iracing.overview.lap') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.time') }}</th>
          <th>{{ t('sessionDetail.iracing.overview.gap') }}</th>
          <th v-for="i in view.sectors" :key="i">S{{ i }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in view.rows" :key="r.lapNumber" :class="{ 'is-pit': r.pit, 'is-static': !r.opens }" :tabindex="r.opens ? 0 : undefined"
          :title="r.opens ? t('sessionDetail.iracing.overview.openLap') : undefined" @click="r.opens && emit('openLap', r.lapNumber)" @keydown.enter="r.opens && emit('openLap', r.lapNumber)">
          <td>L{{ r.lapNumber }}<span v-if="r.pit" class="ir-pit">{{ t('sessionDetail.iracing.overview.pit') }}</span></td>
          <td class="num" :class="{ 'is-best': r.best }">{{ time(r.lapTimeMs) }}</td>
          <td class="num muted">{{ delta(r.deltaMs) }}</td>
          <td v-for="(_, i) in view.sectors" :key="i" class="num" :class="{ 'is-best': r.bestSector[i] }">{{ formatSectorTime(r.sectorsMs?.[i]) }}</td>
        </tr>
      </tbody>
    </table>
    <p class="ir-foot">{{ t(`${notes ?? 'sessionDetail.iracing.overview'}.validityNote` as never) }}</p>
  </div>
</template>

<style scoped>
.ir-overview { display: flex; flex-direction: column; gap: 16px; }
.ir-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.ir-stat { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border: 1px solid var(--rc-surface-3); background: #0d0d12cc; }
.ir-stat span { font: 600 11px var(--font-primary); letter-spacing: .08em; text-transform: uppercase; color: var(--rc-ink-faint); }
.ir-stat strong { font: italic 700 22px 'Racer Display', sans-serif; font-variant-numeric: tabular-nums; color: var(--rc-ink); }
.is-best { color: #c084fc !important; }
.ir-conditions { margin: 0; display: flex; gap: 24px; flex-wrap: wrap; font: 500 13px var(--font-primary); color: var(--rc-ink-faint); }
.ir-conditions strong { color: #e6e6ea; font-weight: 600; margin-left: 4px; }
.ir-pace { border: 1px solid var(--rc-surface-3); background: #0d0d12cc; padding: 12px 16px; }
.ir-pace h2 { margin: 0 0 8px; font: italic 800 13px 'Racer Display', sans-serif; letter-spacing: .06em; text-transform: uppercase; }
.ir-pace__chart { height: 240px; }
.ir-laps { width: 100%; border-collapse: collapse; font: 500 13px var(--font-primary); }
.ir-laps th { text-align: left; padding: 8px 10px; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--rc-ink-faint);  }
.ir-laps td { padding: 9px 10px;  }
.ir-laps tbody tr { cursor: pointer; }
.ir-laps tbody tr:hover, .ir-laps tbody tr:focus-visible { background: #ffffff0d; outline: none; }
.ir-laps tbody tr.is-static { cursor: default; }
.ir-laps tbody tr.is-static:hover { background: none; }
.ir-laps tr.is-pit td { color: var(--rc-ink-faint); }
.num { font-variant-numeric: tabular-nums; }
.muted { color: var(--rc-ink-faint); }
.ir-pit { margin-left: 8px; font-size: 10px; letter-spacing: .08em; color: var(--rc-ink-faint); }
.ir-foot { margin: 0; font-size: 12px; color: var(--rc-ink-faint); }
@media (max-width: 900px) { .ir-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.ir-laps tr { background-image: var(--rc-rule-x-soft); background-size: 100% 1px; background-repeat: no-repeat; background-position: bottom; }
</style>
