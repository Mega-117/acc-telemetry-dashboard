// PIP-809 (21/12): the racing pieces of Statistiche and of the track page, with sample sessions: driving calendar,
// personal records, period trend, track performance card. Each story marks its root with data-story.
import TrackPerformanceCard from '../../app/components/cards/TrackPerformanceCard.vue'
import DrivingCalendar from '../../app/components/stats/DrivingCalendar.vue'
import PersonalRecords from '../../app/components/stats/PersonalRecords.vue'
import TrendCards from '../../app/components/stats/TrendCards.vue'
import type { SessionDocument } from '../../app/types/telemetry'

export default { title: 'Racing/Statistiche e piste', tags: ['!autodocs'] }

const frame = (inner: string, width = 900) => `<div data-story style="padding: 24px; display: grid; gap: 24px; width: ${width}px">${inner}</div>`
const NOW = new Date(2026, 11, 20, 18, 0).getTime()
const combos = [['monza', 'ferrari_296_gt3'], ['spa', 'porsche_992_gt3_r'], ['donington', 'ferrari_296_gt3'], ['misano', 'bmw_m4_gt3']]
const sessions: SessionDocument[] = Array.from({ length: 46 }, (_, i) => {
  const [track, car] = combos[i % combos.length]!
  const when = new Date(NOW - (i * 6 + (i % 3)) * 86_400_000)
  const best = 100_000 + (i % 4) * 7_000 + (i % 5) * 180
  return { meta: { date_start: when.toISOString(), track, car, session_type: i % 3, gameId: 'acc' },
    summary: { totalTime: 1_800_000 + (i % 4) * 900_000, laps: 12 + (i % 9), lapsValid: 12 + (i % 9) - (i % 3), bestLap: best,
      ...(i % 3 === 1 ? { best_qualy_ms: best - 400 } : {}), ...(i % 3 === 2 ? { best_race_ms: best + 300 } : {}) } } as unknown as SessionDocument
})

export const CalendarioDiGuida = {
  render: () => ({ components: { DrivingCalendar }, setup: () => ({ sessions, now: NOW }), template: frame(`<DrivingCalendar :sessions="sessions" :now-ms="now" />`) }),
}
export const RecordPersonali = {
  render: () => ({ components: { PersonalRecords }, setup: () => ({ sessions, now: NOW }), template: frame(`<PersonalRecords :sessions="sessions" :now-ms="now" />`) }),
}
export const RecordPersonaliVuoto = {
  render: () => ({ components: { PersonalRecords }, setup: () => ({ now: NOW }), template: frame(`<PersonalRecords :sessions="[]" :now-ms="now" />`) }),
}
export const AndamentoDelPeriodo = {
  render: () => ({
    components: { TrendCards },
    setup: () => ({ cur: { timeMs: 9_300_000, sessions: 7, laps: 142, validPct: 91 }, prev: { timeMs: 6_100_000, sessions: 5, laps: 98, validPct: 86 } }),
    template: frame(`<TrendCards :current="cur" :previous="prev" period-label="Ultimi 30 giorni" /><TrendCards :current="cur" :previous="null" period-label="Primo mese" />`),
  }),
}
export const SchedaDellaPista = {
  render: () => ({
    components: { TrackPerformanceCard },
    template: frame(`<TrackPerformanceCard title="Monza" track-name="Monza" track-image="/tracks/track_default.png" best-qualy="1:46.912" best-qualy-grip="Optimum" best-race="1:47.505" best-race-grip="Fast" avg-time="1:48.230" avg-time-grip="Optimum" />
      <TrackPerformanceCard title="Spa-Francorchamps" track-name="Spa" track-image="/tracks/track_default.png" />`, 520),
  }),
}
