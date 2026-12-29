import { ACC_CAR_OPTIONS } from '~/constants/accCatalog'
import type { SessionDisplayModel } from '~/types/sessionDisplayModel'
import { buildIncludedLapSummary, normalizeLapSeries } from './sessionLapSeries'

export function comparisonClass(car?: string) {
  const key = car?.trim().toLowerCase()
  return ACC_CAR_OPTIONS.find(c => c.id.toLowerCase() === key || c.name.toLowerCase() === key)?.category.toUpperCase() ?? null
}

export function sameClass(a?: string, b?: string) {
  const category = comparisonClass(a)
  return category !== null && category === comparisonClass(b)
}

interface Correction { historicMs: number | null; historicTempRounded: number | null; adjustmentMs: number | null }
export type StintHistory = Record<string, {
  theoQualy: number | null
  theoRace: number | null
  theoAvgRace: number | null
  qualyReference: Correction
  raceReference: Correction
}>

export function reviewStint(model: SessionDisplayModel, number: number, source: 'a' | 'b', history: StintHistory, limit?: number) {
  const stint = model.stints.find(s => s.number === number)
  if (!stint) return null
  const rows = (model.lapsData[number] ?? []).slice(0, limit)
  const points = normalizeLapSeries({ laps: rows, source, strategy: source === 'a' ? 'A' : 'B', stintNumber: number })
  const summary = buildIncludedLapSummary(points)
  const q = stint.type === 'Q'
  const h = history[source + ':' + number]
  const ref = (q ? h?.theoQualy : h?.theoRace) ?? null
  const target = !q && ref ? ref + 600 : null
  const clean = points.map(p => p.valid && !p.pit && !p.raw.pitOut && p.timeSeconds > 0)
  const sectors = [0,1,2].map(i => Math.min(...rows.map((l,j) =>
    clean[j] && l.sectorsReliable !== false && (l.sector_times_ms?.[i] ?? 0) > 0 ? l.sector_times_ms[i]! : Infinity)))
  const onTarget = rows.filter((l,i) => clean[i] && target && l.lap_time_ms <= target).length
  return { model, stint, source, clean, q, ref, target, sectors, onTarget, ...summary,
    rows, count: rows.length, avgMs: q ? null : summary.avgMs, avgRef: q ? null : h?.theoAvgRace,
    correction: q ? h?.qualyReference : h?.raceReference }
}

export type Reviewed = NonNullable<ReturnType<typeof reviewStint>>
export function gap(a?: number | null, b?: number | null) {
  return a == null || b == null ? null : b - a
}
