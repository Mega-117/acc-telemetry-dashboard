import type { FullSession, LapData } from '~/types/telemetry'
import { contributionFromSession, idealLapMs } from '~/services/telemetry/activityStats'
import { extractMetadata } from '~/utils/sessionParser'
import { formatLapTime } from '~/utils/telemetryFormat'
import { paceSample, type OverviewSessionPerformance } from './overviewLastSession'

function usable(lap: LapData & { capture_partial?: boolean }) {
  return lap?.is_valid === true && !lap.has_pit_stop && !lap.pit_out_lap && !lap.capture_partial
    && (lap.completeness === undefined || lap.completeness === 'complete')
    && (lap.validity === undefined || lap.validity === 'valid')
    && Number.isFinite(lap.lap_time_ms) && lap.lap_time_ms > 0
}

const time = (value?: string) => value && !value.startsWith('--') ? value : null
const temp = (value?: number) => Number.isFinite(value) ? Math.round(value!) : null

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
  const summary = raw && kind !== 'qualify' ? extractMetadata(raw, { allowLegacyFallback: true }).summary : null
  const pace = time(session.bestAvgRace) ?? time(formatLapTime(summary?.best_avg_race_ms))
  const sample = session.sample ?? paceSample(summary)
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
    second: kind === 'qualify' ? ideal : pace,
    sample: sample && formatLapTime(sample.timeMs) === pace ? sample : null,
  } as const
}
