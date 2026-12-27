import type { FullSession, LapData } from '~/types/telemetry'
import { contributionFromSession, idealLapMs } from '~/services/telemetry/activityStats'
import { averageLapMilliseconds } from '~/services/session-detail/sessionMath'
import { MIN_CLEAN_LAPS_FOR_AVG } from '~/services/session-detail/sessionStintMetrics'
import { stintDepartureFuel } from '~/services/telemetry/raceFuelClassification'
import { formatLapTime } from '~/utils/telemetryFormat'
import type { OverviewSessionPerformance } from './overviewLastSession'

function usable(lap: LapData & { capture_partial?: boolean }) {
  return lap?.is_valid === true && !lap.has_pit_stop && !lap.pit_out_lap && !lap.capture_partial
    && (lap.completeness === undefined || lap.completeness === 'complete')
    && (lap.validity === undefined || lap.validity === 'valid')
    && Number.isFinite(lap.lap_time_ms) && lap.lap_time_ms > 0
}

const time = (value?: string) => value && !value.startsWith('--') ? value : null
const temp = (value?: number) => Number.isFinite(value) ? Math.round(value!) : null

// The overview describes this drive. Historical fuel buckets never filter a recorded stint here.
function bestPace(stints: FullSession['stints'], reference: number) {
  let winner: { timeMs: number; sampleLapCount: number; fuel: number | null } | null = null
  for (const stint of stints) {
    const times = stint.laps.filter(lap => lap.is_valid && lap.lap_time_ms <= reference * 1.15)
      .map(lap => lap.lap_time_ms)
    if (times.length < MIN_CLEAN_LAPS_FOR_AVG) continue
    const timeMs = averageLapMilliseconds(times)
    if (!timeMs || (winner && (timeMs > winner.timeMs ||
        (timeMs === winner.timeMs && times.length < winner.sampleLapCount)))) continue
    winner = { timeMs, sampleLapCount: times.length, fuel: stintDepartureFuel(stint) }
  }
  return winner
}

export function overviewDrive(session: OverviewSessionPerformance, detail: FullSession | null) {
  const info = detail?.session_info
  const type = info?.session_type ?? session.type
  const kind = type === 1 ? 'qualify' : type === 2 ? 'race' : type === 0 ? 'practice' : null
  // Keep the first lap for the logger's refuel correction even when it is an out-lap.
  const stints = (Array.isArray(detail?.stints) ? detail.stints : []).map(s => ({
    ...s, laps: Array.isArray(s?.laps) ? s.laps.map(l => usable(l) ? l : { ...l, is_valid: false }) : [],
  }))
  const best = stints.flatMap(s => s.laps).reduce<LapData | null>((a, b) =>
    b.is_valid && (!a || b.lap_time_ms < a.lap_time_ms) ? b : a, null)
  const raw = detail && { ...detail, stints }
  const sectors = kind === 'qualify' && raw ? contributionFromSession(raw)?.bestSectorsMs : null
  const theoretical = sectors && idealLapMs(sectors)
  // The fastest lap may have no trusted sector trace. A slower ideal is misleading.
  const ideal = theoretical && best && theoretical <= best.lap_time_ms ? time(formatLapTime(theoretical)) : null
  const supportsPace = kind === 'race' || kind === 'practice'
  const reference = info?.session_best_lap || best?.lap_time_ms
  const winner = supportsPace && reference ? bestPace(stints, reference) : null
  const recorded = time(formatLapTime(info?.avg_clean_lap || session.averageMs))
  // While the raw file is unavailable, the summary may still contain a verified stint.
  const projected = !supportsPace || !stints.some(s => s.laps.length) ? time(session.bestAvgRace) : null
  const pace = time(formatLapTime(winner?.timeMs)) ?? projected
  const average = supportsPace && !pace ? recorded : null
  const sample = winner ?? session.sample
  const fallbacks = [time(session.bestQualy), time(session.bestRace)].filter((s): s is string => !!s)
  const fastest = time(formatLapTime(best?.lap_time_ms ?? session.bestLap)) ??
    fallbacks.sort((a, b) => a.length - b.length || a.localeCompare(b))[0]
  const rain = info?.start_weather
  const dry = rain === 'No Rain' && ['Green', 'Fast', 'Optimum'].includes(info?.start_track_grip ?? '')
  const wet = ['Damp', 'Wet', 'Flooded'].includes(info?.start_track_grip ?? '')
    || ['Drizzle', 'Light Rain', 'Medium Rain', 'Heavy Rain', 'Thunderstorm'].includes(rain ?? '')
  return {
    kind, laps: info?.laps_total ?? session.laps,
    weather: wet ? 'wet' : dry ? 'dry' : null,
    road: temp(info?.start_road_temp), air: temp(info?.start_air_temp),
    fastest, lap: best?.lap_number, fuel: best?.fuel_start,
    second: kind === 'qualify' ? ideal : pace ?? average,
    isAverage: !!average,
    sample: sample && formatLapTime(sample.timeMs) === pace ? sample : null,
  } as const
}
