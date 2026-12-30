import { ACC_CAR_OPTIONS } from '~/constants/accCatalog'
import type { SessionDisplayModel } from '~/types/sessionDisplayModel'
import { buildIncludedLapSummary, normalizeLapSeries, normalizeStrategyLapSeries } from './sessionLapSeries'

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
export function completedInvalid(r:Reviewed['rows'][number]) {
  if (r.valid !== false || r.pit || r.pitOut || !Number.isFinite(r.lap_time_ms) || r.lap_time_ms <= 0) return false
  // ACC supplies the boolean alone. EVO also maps partial and unknown laps to false.
  if (!r.completeness && !r.validity) return true
  return r.completeness === 'complete' && r.validity === 'invalid'
}

// Only measured, valid laps count. Ties keep session order for initial selection.
export function sessionFastest(model: SessionDisplayModel) {
  let ms = Infinity
  const numbers: number[] = []
  for (const { number } of model.stints) {
    const points = normalizeLapSeries({ laps: model.lapsData[number] ?? [], source: 'a', strategy: 'A', stintNumber: number })
    const best = buildIncludedLapSummary(points).bestMs
    if (!best || !Number.isFinite(best) || best > ms) continue
    if (best < ms) numbers.length = 0
    ms = best
    numbers.push(number)
  }
  return { ms: numbers.length ? ms : null, numbers }
}

export function gap(a?: number | null, b?: number | null) {
  return a == null || b == null ? null : b - a
}

// Preserve the raw lap order. The pace is weighted by clean laps, not by stints.
export function combineStints(parts: Reviewed[]): Reviewed | undefined {
  const first = parts[0]
  if (!first || parts.length === 1) return first
  const rows = parts.flatMap(part => part.rows)
  const points = normalizeStrategyLapSeries({
    stints: parts.map(part => part.stint),
    getLaps: (_, i) => parts[i]!.rows,
    source: first.source,
    strategy: first.source === 'a' ? 'A' : 'B'
  })
  return {
    ...first, ...buildIncludedLapSummary(points), rows, count: rows.length,
    clean: parts.flatMap(part => part.clean),
    sectors: [0,1,2].map(k => Math.min(...parts.map(part => part.sectors[k]!))),
    ref: null, target: null, avgRef: null, correction: undefined, onTarget: 0
  }
}
