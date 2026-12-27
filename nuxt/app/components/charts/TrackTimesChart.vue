<script setup lang="ts">
import { vRcSwitch } from '~/directives/rcSwitch'
import { computed, ref } from 'vue'
import { Line } from 'vue-chartjs'
import { Chart as ChartJS, LinearScale, PointElement, LineElement, Tooltip, Legend, type ChartData, type ChartOptions } from 'chart.js'
import type { TrackHistoricalPointProjection } from '~/types/trackProjections'
import { buildTrackTimesChart, type TrackChartPeriod, type TrackChartScale, type TrackChartPoint } from '~/utils/trackTimesChart'
import { formatLapTime } from '~/utils/telemetryFormat'
import { sessionColor } from '~/utils/sessionPalette'
import { useI18n } from '~/i18n'

ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Legend)
// nowMs: the day the periods count back from (default: now); fixed in the catalog so the chart does not change by date.
const props = defineProps<{ history: TrackHistoricalPointProjection[]; loading?: boolean; nowMs?: number }>()
const period = ref<TrackChartPeriod>('30')
const scale = ref<TrackChartScale>('focus')
const model = computed(() => buildTrackTimesChart(props.history, period.value, scale.value, props.nowMs === undefined ? new Date() : new Date(props.nowMs)))
const { t } = useI18n()
const seriesLabels = computed(() => ({ bestQualy: t('stats.best.qualy'), bestRace: t('stats.best.race') }))
const chartData = computed<ChartData<'line', TrackChartPoint[]>>(() => ({
  datasets: (['bestQualy', 'bestRace'] as const).flatMap(key => {
    // PIP-654: Chart.js needs a colour string: read it from the site tokens (one source).
    const color = sessionColor(key === 'bestQualy' ? 'qualify' : 'race')
    const points = model.value.series[key]
    const radii = points.map((point, index) => {
      const isolated = (points[index - 1]?.y == null) && (points[index + 1]?.y == null)
      return point.y !== null && (points.length <= 8 || isolated) ? 3 : 0
    })
    return [{
      label: seriesLabels.value[key], data: points, borderColor: color, backgroundColor: color,
      borderWidth: 1.75, pointRadius: radii, pointHoverRadius: 5,
      pointHitRadius: 12, tension: 0, spanGaps: false, fill: false,
    }, {
      label: `${seriesLabels.value[key]} · ${t('stats.progress.outOfScale')}`,
      data: model.value.outside.filter(point => point.series === key),
      borderColor: color, backgroundColor: color, pointStyle: 'triangle' as const,
      pointRadius: 5, pointHoverRadius: 7, pointHitRadius: 12, showLine: false, clip: false,
    }]
  }),
}))
const chartOptions = computed<ChartOptions<'line'>>(() => ({
  responsive: true, maintainAspectRatio: false, animation: false,
  interaction: { intersect: false, mode: 'nearest' },
  layout: { padding: { top: 8 } },
  plugins: {
    // Static legend keeps a series and its overflow markers coherent.
    legend: { display: false },
    tooltip: {
      backgroundColor: 'rgba(20,20,30,0.96)', padding: 12,
      callbacks: {
        title: items => (items[0]?.raw as TrackChartPoint | undefined)?.label ?? '',
        label: item => {
          const point = item.raw as TrackChartPoint
          return `${item.dataset.label}: ${formatLapTime(point.original * 1000)}`
        },
      },
    },
  },
  scales: {
    x: {
      type: 'linear', min: -0.5, max: Math.max(0.5, model.value.labels.length - 0.5),
      afterBuildTicks: axis => {
        const count = Math.min(6, model.value.labels.length)
        axis.ticks = Array.from({ length: count }, (_, index) => ({
          value: count === 1 ? 0 : Math.round(index * (model.value.labels.length - 1) / (count - 1)),
        }))
      },
      grid: { display: false },
      title: { display: true, text: t('tracks.chart.axis'), color: '#85858f' },
      ticks: { color: '#9898a3', maxTicksLimit: 6, precision: 0, maxRotation: 0,
        callback: value => Number.isInteger(Number(value)) ? model.value.labels[Number(value)] ?? '' : '' },
    },
    y: {
      min: model.value.min, max: model.value.max,
      grid: { color: 'rgba(255,255,255,0.06)' },
      ticks: { color: '#9898a3', maxTicksLimit: 6, callback: value => formatLapTime(Number(value) * 1000) },
    },
  },
}))
</script>

<template>
  <section class="track-times" :aria-label="t('tracks.chart.title')">
    <header class="track-times__header">
      <h2 :title="t('tracks.chart.titleHint')">{{ t('tracks.chart.title') }}</h2>
      <div class="track-times__controls">
        <label>{{ t('stats.period') }}
          <select v-model="period" :aria-label="t('tracks.chart.periodAria')">
            <option value="7">{{ t('sessions.filters.last7') }}</option>
            <option value="30">{{ t('sessions.filters.last30') }}</option>
            <option value="90">{{ t('tracks.chart.last90') }}</option>
            <option value="all">{{ t('tracks.chart.allHistory') }}</option>
          </select>
        </label>
        <fieldset>
          <legend>{{ t('tracks.chart.scale') }}</legend>
          <div v-rc-switch class="track-times__toggle rc-switch rc-switch--compact">
            <button type="button" :aria-pressed="scale === 'focus'" @click="scale = 'focus'">Focus</button>
            <button type="button" :aria-pressed="scale === 'complete'" @click="scale = 'complete'">{{ t('tracks.chart.complete') }}</button>
          </div>
        </fieldset>
      </div>
    </header>
    <div class="track-times__card" :aria-busy="loading">
      <p v-if="loading" class="track-times__empty" role="status">{{ t('tracks.chart.loading') }}</p>
      <template v-else-if="model.count">
        <div class="track-times__canvas">
          <Line :data="chartData" :options="chartOptions" role="img" :aria-label="t(model.count === 1 ? 'tracks.chart.ariaOne' : 'tracks.chart.ariaMany', { count: model.count, scale: scale === 'focus' ? 'Focus' : t('tracks.chart.complete'), outside: model.outside.length })" />
        </div>
        <div class="track-times__legend" :aria-label="t('tracks.chart.legend')">
          <span><i class="track-times__qualy" />{{ t('stats.best.qualy') }}</span>
          <span><i class="track-times__race" />{{ t('stats.best.race') }}</span>
        </div>
      </template>
      <div v-else class="track-times__empty" role="status">
        <p>{{ period === 'all' ? t('tracks.chart.noneAll') : t('tracks.chart.nonePeriod') }}</p>
        <button v-if="period !== 'all' && history.length" type="button" @click="period = 'all'">{{ t('tracks.chart.showAll') }}</button>
      </div>
      <p v-if="!loading && model.unknownDates && period !== 'all'" class="track-times__hint">
        {{ t(model.unknownDates === 1 ? 'tracks.chart.unknownOne' : 'tracks.chart.unknownMany', { count: model.unknownDates }) }}
      </p>
    </div>
  </section>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-settings' as controls;
.track-times {
  @include controls.tokens;
  margin-bottom: 0;
  &__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 12px; }
  h2 { @include controls.section-title; }
  &__controls { display: flex; align-items: end; flex-wrap: wrap; gap: 12px; }
  label, legend { font-size: 11px; color: #aaaab5; }
  label { display: flex; flex-direction: column; gap: 6px; }
  fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
  legend { padding: 0; margin-bottom: 6px; }
  select { background: transparent; border: 1px solid var(--rc-line); border-radius: 0; color: #eeeef4; }
  select { @include controls.select; --rc-control-height: 34px; background-color: transparent; }
  // Focus / Completa: selettore .rc-switch del tema, come Sessione / Telemetria.
  &__empty button { background: transparent; color: #e0b96e; cursor: pointer; font: inherit; font-size: 12px; border: 0; }
  &__empty button:focus-visible, select:focus-visible, summary:focus-visible { outline: 2px solid #ffc400; outline-offset: 3px; }
  &__card { padding: 16px; border: 1px solid rgba(255,255,255,.07); border-radius: 0; background: var(--rc-data-shade); }
  &__canvas { position: relative; height: 280px; }
  &__legend { display: flex; justify-content: center; flex-wrap: wrap; gap: 20px; margin: 12px 0; color: #b7b7c1; font-size: 12px; }
  &__legend span { display: flex; align-items: center; gap: 7px; }
  &__legend i { width: 18px; height: 2px; display: inline-block; }
  &__qualy { background: var(--racing-qualify); } &__race { background: var(--racing-race); }
  &__hint { color: #92929e; font-size: 11px; line-height: 1.6; margin: 12px 0 0; }
  &__empty { min-height: 180px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; color: #b7b7c1; font-size: 13px; }
  @media (max-width: 480px) { &__card { padding: 10px; } &__canvas { height: 260px; } }
}
</style>
