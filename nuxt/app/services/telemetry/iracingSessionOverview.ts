// PIP-793 (owner 13/12): the Sessione tab of an iRacing session, from the import's index alone (no lap file opened).
// Small on purpose: summary, pace, lap table. No theoretical times nor history comparisons: the .ibt has no sector
// times and no lap validity, so a "theoretical" lap would look right and be wrong.
import type { IracingSession } from './lapSources'
import { gripOf, type LapGrip } from './lapChoice'

export interface IracingLapRow {
  lapNumber: number
  lapTimeMs: number
  /** Gap to the session's best non-pit lap; null for a pit lap or with no clean lap. */
  deltaMs: number | null
  best: boolean
  kind: 'qualify' | 'race' | null
  pit: boolean
  fuelL: number | null
  fuelUsedL: number | null
  airC: number | null
  roadC: number | null
  grip: LapGrip | null
}

export interface IracingOverview {
  laps: number
  bestMs: number | null
  avgCleanMs: number | null
  bestQualifyMs: number | null
  bestRaceMs: number | null
  rows: IracingLapRow[]
}

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null
const kindOf = (v: unknown): 'qualify' | 'race' | null => v === 'qualify' || v === 'race' ? v : null

export function iracingOverview(session: IracingSession | null): IracingOverview | null {
  if (!session) return null
  const laps = (session.laps ?? []) as unknown as Array<Record<string, unknown>>
  const clean = laps.filter(l => !l.pit && num(l.lap_time_ms) !== null)
  const cleanTimes = clean.map(l => l.lap_time_ms as number)
  const bestMs = cleanTimes.length ? Math.min(...cleanTimes) : null
  const bestOf = (kind: 'qualify' | 'race') => {
    const times = clean.filter(l => l.kind === kind).map(l => l.lap_time_ms as number)
    return times.length ? Math.min(...times) : null
  }
  const rows: IracingLapRow[] = laps.map(l => {
    const time = num(l.lap_time_ms) ?? 0
    const pit = !!l.pit
    return {
      lapNumber: num(l.lap_number) ?? 0,
      lapTimeMs: time,
      deltaMs: !pit && bestMs !== null ? time - bestMs : null,
      best: !pit && bestMs !== null && time === bestMs,
      kind: kindOf(l.kind),
      pit,
      fuelL: num(l.fuel_l),
      fuelUsedL: num(l.fuel_used_l),
      airC: num(l.air_c),
      roadC: num(l.road_c),
      grip: gripOf(l.grip),
    }
  })
  return {
    laps: laps.length,
    bestMs,
    avgCleanMs: cleanTimes.length ? Math.round(cleanTimes.reduce((a, b) => a + b, 0) / cleanTimes.length) : null,
    bestQualifyMs: bestOf('qualify'),
    bestRaceMs: bestOf('race'),
    rows,
  }
}

/** m:ss.mmm for any length: the app's formatter blanks laps over ten minutes (long layouts, Sol 13/12). */
export function formatIracingLapTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '–'
  const minutes = Math.floor(ms / 60000)
  const seconds = (ms % 60000) / 1000
  return `${minutes}:${seconds.toFixed(3).padStart(6, '0')}`
}

/** Points of the pace line (x = lap order 0..1, y = 0 fastest .. 1 slowest), pit laps kept apart. */
export function pacePoints(rows: IracingLapRow[]): { x: number, y: number, pit: boolean, best: boolean, lapNumber: number }[] {
  if (!rows.length) return []
  const times = rows.filter(r => !r.pit).map(r => r.lapTimeMs)
  const lo = times.length ? Math.min(...times) : Math.min(...rows.map(r => r.lapTimeMs))
  const hi = Math.max(lo, ...(times.length ? times : rows.map(r => r.lapTimeMs)))
  const span = hi - lo || 1
  return rows.map((r, i) => ({
    x: rows.length === 1 ? 0.5 : i / (rows.length - 1),
    // A pit lap is far slower: drawn at the bottom edge, never stretching the scale of the clean laps.
    y: r.pit ? 1 : Math.min(1, (r.lapTimeMs - lo) / span),
    pit: r.pit, best: r.best, lapNumber: r.lapNumber,
  }))
}
