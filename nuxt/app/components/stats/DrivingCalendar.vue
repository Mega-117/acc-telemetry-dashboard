<script setup lang="ts">
// PIP-633: un quadretto per giorno (come il calendario di Strava): piu' acceso quanto piu' hai guidato.
import { calendarWeeks, drivingHabits, localDay } from '~/utils/statsJourney'
import type { SessionDocument } from '~/types/telemetry'
import { formatDriveTime } from '~/utils/telemetryFormat'
import { useI18n } from '~/i18n'

const props = defineProps<{ sessions: SessionDocument[], nowMs: number }>()
const { t, intlLocale } = useI18n()
const WEEKS = 52
const weeks = computed(() => calendarWeeks(props.sessions, WEEKS, props.nowMs))
// Riepilogo sullo stesso intervallo della griglia: "Ultimi 12 mesi" vale per tutto il riquadro.
const firstDay = computed(() => weeks.value[0]![0]!.date)
const inRange = computed(() => props.sessions.filter(s => { const ms = Date.parse(s.meta?.date_start || ''); return Number.isFinite(ms) && localDay(ms) >= firstDay.value }))
const habits = computed(() => drivingHabits(inRange.value, props.nowMs))
// Alternativa testuale ai quadretti per tastiera e lettori di schermo.
const drivenDays = computed(() => weeks.value.flat().filter(d => d.sessions).reverse())
const MONTHS = computed(() => Array.from({ length: 12 }, (_, m) => intlLocale.value === 'it-IT'
  ? ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'][m]!
  : new Date(2024, m, 1).toLocaleDateString(intlLocale.value, { month: 'short' })))
// Etichetta del mese sulla prima settimana che lo contiene.
const monthLabels = computed(() => weeks.value.map((w, i) => {
  const m = Number(w[0]!.date.slice(5, 7)) - 1
  const prev = i ? Number(weeks.value[i - 1]![0]!.date.slice(5, 7)) - 1 : -1
  return m !== prev ? MONTHS.value[m] : ''
}))
const dayTitle = (d: { date: string, timeMs: number, sessions: number }) =>
  `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}/${d.date.slice(0, 4)} · ${d.sessions ? t(d.sessions === 1 ? 'stats.calendar.dayOne' : 'stats.calendar.dayMany', { time: formatDriveTime(d.timeMs), count: d.sessions }) : t('stats.calendar.dayNone')}`
const days = (n: number) => t(n === 1 ? 'stats.calendar.oneDay' : 'stats.calendar.days', { n })
</script>

<template>
  <section class="stats-panel calendar" aria-labelledby="stats-calendar">
    <div class="calendar__head">
      <h2 id="stats-calendar">{{ t('stats.calendar.title') }}</h2>
      <span class="calendar__range">{{ t('stats.calendar.range') }}</span>
    </div>
    <dl class="habits">
      <div><dt>{{ t('stats.calendar.daysDriven') }}</dt><dd>{{ habits.daysDriven }}</dd></div>
      <div><dt>{{ t('stats.calendar.longestStreak') }}</dt><dd>{{ days(habits.longestStreak) }}</dd></div>
      <div><dt>{{ t('stats.calendar.currentStreak') }}</dt><dd>{{ habits.currentStreak ? days(habits.currentStreak) : '–' }}</dd></div>
      <div><dt>{{ t('stats.calendar.longestSession') }}</dt><dd>{{ habits.longestSessionMs ? formatDriveTime(habits.longestSessionMs) : '–' }}</dd></div>
    </dl>
    <div class="calendar__scroll">
      <div class="calendar__grid" role="img" :aria-label="t('stats.calendar.gridAria')">
        <div class="calendar__days" aria-hidden="true"><span>{{ t('stats.calendar.mon') }}</span><span /><span>{{ t('stats.calendar.wed') }}</span><span /><span>{{ t('stats.calendar.fri') }}</span><span /><span>{{ t('stats.calendar.sun') }}</span></div>
        <div v-for="(w, i) in weeks" :key="w[0]!.date" class="calendar__week">
          <small class="calendar__month">{{ monthLabels[i] }}</small>
          <span v-for="d in w" :key="d.date" class="calendar__day" :class="[`lvl-${d.level}`, { 'is-future': d.future }]" :title="d.future ? '' : dayTitle(d)" />
        </div>
      </div>
    </div>
    <details class="calendar__list">
      <summary>{{ t('stats.calendar.list', { count: drivenDays.length }) }}</summary>
      <ul><li v-for="d in drivenDays" :key="d.date">{{ dayTitle(d) }}</li></ul>
    </details>
    <p class="calendar__legend" aria-hidden="true">{{ t('stats.calendar.less') }} <span class="calendar__day lvl-0" /><span class="calendar__day lvl-1" /><span class="calendar__day lvl-2" /><span class="calendar__day lvl-3" /><span class="calendar__day lvl-4" /> {{ t('stats.calendar.more') }}</p>
  </section>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-settings' as controls;
// Riquadro come gli altri delle Statistiche (lo stile della pagina non arriva dentro il componente).
.calendar { border: 1px solid var(--rc-section-line); padding: 16px; min-width: 0; }
h2 { @include controls.section-title; }
.calendar__head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.calendar__range { font-size: 12px; color: var(--rc-ink-muted); }
.habits { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 12px 0 16px; }
.habits dt { font: 500 12px/1.2 var(--rc-font-body); color: var(--rc-ink-muted); }
.habits dd { margin: 4px 0 0; font: italic 700 20px/1.1 var(--rc-font-display); }
// La griglia riempie la larghezza: quadretti che crescono con lo schermo (minimo 11 px, poi scorre).
.calendar__scroll { overflow-x: auto; padding-bottom: 4px; }
.calendar__grid { display: grid; grid-template-columns: 30px repeat(52, minmax(11px, 1fr)); gap: 4px; min-width: 760px; }
.calendar__days { display: grid; grid-template-rows: 16px repeat(7, 1fr); gap: 4px; font-size: 11px; color: var(--rc-ink-faint); align-items: center; }
// Every label on its own row: with only the first one placed, the others slid up by one (Wednesday read on Tuesday).
@for $i from 1 through 7 { .calendar__days span:nth-child(#{$i}) { grid-row: $i + 1; } }
.calendar__week { display: grid; grid-template-rows: 16px repeat(7, auto); gap: 4px; }
.calendar__month { font-size: 11px; color: var(--rc-ink-muted); white-space: nowrap; }
.calendar__day { display: block; width: 100%; aspect-ratio: 1; }
.calendar__legend .calendar__day { width: 12px; height: 12px; }
.lvl-0 { background: #ffffff10; }
// Intensity is time driven across all session types.
.lvl-1 { background: color-mix(in srgb, var(--rc-telemetry) 26%, transparent); }
.lvl-2 { background: color-mix(in srgb, var(--rc-telemetry) 48%, transparent); }
.lvl-3 { background: color-mix(in srgb, var(--rc-telemetry) 72%, transparent); }
.lvl-4 { background: var(--rc-telemetry); }
.is-future { visibility: hidden; }
.calendar__list { margin-top: 8px; font-size: 12px; color: var(--rc-ink-muted); }
.calendar__list summary { cursor: pointer; width: max-content; }
.calendar__list ul { margin: 6px 0 0; padding-left: 18px; columns: 3; }
.calendar__legend { display: flex; align-items: center; justify-content: flex-end; gap: 4px; margin: 8px 0 0; font-size: 11px; color: var(--rc-ink-muted); }
@media (max-width: 1100px) { .habits { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
