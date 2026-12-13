// PIP-793 (owner 13/12): the Sessione tab of an iRacing session, from the import's index alone (no lap file opened).
// Only what iRacing really records: lap and official sector times, the session's air, track and track state in
// iRacing's own words. No theoretical times nor history comparisons (no lap validity in the .ibt).
import type { IracingSession } from './lapSources'

export interface IracingLapRow {
  lapNumber: number
  lapTimeMs: number
  /** Gap to the session's best lap without stops; null for a pit lap or with no clean lap. */
  deltaMs: number | null
  best: boolean
  pit: boolean
  /** The lap has its telemetry on this PC (it opens in the Telemetria). */
  opens: boolean
  /** Official sector times (ms), null when the file has no sectors or the lap missed one. */
  sectorsMs: number[] | null
  /** For each sector: the session's best among laps without stops. */
  bestSector: boolean[]
}

/** iRacing's track state: how much rubber is down, and how wet (1 dry .. 7 extremely wet). */
export type RubberKey = 'clean' | 'slight' | 'low' | 'moderatelyLow' | 'moderate' | 'moderatelyHigh' | 'high' | 'extensive' | 'maximum'
const RUBBER: Record<string, RubberKey> = {
  clean: 'clean', 'slight usage': 'slight', 'low usage': 'low', 'moderately low usage': 'moderatelyLow',
  'moderate usage': 'moderate', 'moderately high usage': 'moderatelyHigh', 'high usage': 'high',
  'extensive usage': 'extensive', 'maximum usage': 'maximum',
}
export const rubberKey = (raw: unknown): RubberKey | null => typeof raw === 'string' ? RUBBER[raw.trim().toLowerCase()] ?? null : null
export const wetnessLevel = (raw: unknown): number | null => typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 7 ? raw : null

export interface IracingOverview {
  laps: number
  bestMs: number | null
  avgCleanMs: number | null
  bestQualifyMs: number | null
  bestRaceMs: number | null
  airC: number | null
  roadC: number | null
  rubber: RubberKey | null
  wetness: number | null
  sectors: number
  rows: IracingLapRow[]
}

const num = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? v : null
const sectorList = (v: unknown): number[] | null =>
  Array.isArray(v) && v.length >= 2 && v.every(x => typeof x === 'number' && Number.isFinite(x) && x > 0) ? v as number[] : null

export function iracingOverview(session: IracingSession | null): IracingOverview | null {
  if (!session) return null
  const laps = (session.laps ?? []) as unknown as Array<Record<string, unknown>>
  const summary = (session.summary ?? {}) as Record<string, unknown>
  // PIP-795 (Astra 13/12): a lap the game marked invalid (LMU) never makes a best; iRacing's laps are all "unknown".
  const timed = laps.filter(l => !l.pit && l.validity !== 'invalid' && num(l.lap_time_ms) !== null)
  // As the LMU logger (Sol 13/12): valid laps make the bests when there are any; otherwise the unknown ones (iRacing).
  const clean = timed.some(l => l.validity === 'valid') ? timed.filter(l => l.validity === 'valid') : timed
  const cleanTimes = clean.map(l => l.lap_time_ms as number)
  const bestMs = cleanTimes.length ? Math.min(...cleanTimes) : null
  // Laps with their own kind (iRacing: decided per lap by the import); otherwise the session's bests (LMU: its kind).
  const perLap = laps.some(l => typeof l.kind === 'string')
  const bestOf = (kind: 'qualify' | 'race') => {
    if (!perLap) return num(kind === 'qualify' ? summary.best_qualy_ms : summary.best_race_ms)
    const times = clean.filter(l => l.kind === kind).map(l => l.lap_time_ms as number)
    return times.length ? Math.min(...times) : null
  }
  const sectors = Math.max(0, ...laps.map(l => sectorList(l.sector_times_ms)?.length ?? 0))
  const bestSectorMs = Array.from({ length: sectors }, (_, i) => {
    const times = clean.map(l => sectorList(l.sector_times_ms)?.[i]).filter((v): v is number => typeof v === 'number')
    return times.length ? Math.min(...times) : null
  })
  const rows: IracingLapRow[] = laps.map(l => {
    const time = num(l.lap_time_ms) ?? 0
    const pit = !!l.pit
    const counts = clean.includes(l)  // only the laps that make the bests hold one (never an invalid or, with valid ones, an unknown)
    const sectorsMs = sectorList(l.sector_times_ms)
    return {
      lapNumber: num(l.lap_number) ?? 0,
      lapTimeMs: time,
      deltaMs: !pit && bestMs !== null ? time - bestMs : null,
      best: counts && bestMs !== null && time === bestMs,
      pit,
      // Only a lap with its telemetry on this PC opens in the Telemetria (a time-only lap never opens another one).
      opens: typeof l.file === 'string',
      sectorsMs,
      bestSector: bestSectorMs.map((b, i) => counts && b !== null && sectorsMs?.[i] === b),
    }
  })
  return {
    laps: laps.length,
    bestMs,
    avgCleanMs: cleanTimes.length ? Math.round(cleanTimes.reduce((a, b) => a + b, 0) / cleanTimes.length) : null,
    bestQualifyMs: bestOf('qualify'),
    bestRaceMs: bestOf('race'),
    airC: num(summary.air_c),
    roadC: num(summary.road_c),
    rubber: rubberKey(summary.rubber),
    wetness: wetnessLevel(summary.wetness),
    sectors,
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

/** A sector time: ss.mmm, or m:ss.mmm past a minute. */
export function formatSectorTime(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '–'
  return ms >= 60000 ? formatIracingLapTime(ms) : (ms / 1000).toFixed(3)
}
