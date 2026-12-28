import type { LapData } from '~/types/telemetry'
import { getCarCategory } from '~/utils/telemetryFormat'

export const grips = ['Optimum', 'Fast', 'Green', 'Greasy', 'Damp', 'Wet', 'Flooded']
export interface Time {
  uid: string
  name: string
  ms: number
  car: string
  grip: string
  dry: boolean
  fuel: number
  road: number
  air: number
  type: number
}

type Source = {
  test_mode?: boolean
  isTest?: boolean
  game_id?: string
  gameId?: string
  ownerId?: string
  session_info?: { test_mode?: boolean, isTest?: boolean, game_id?: string, track?: string, car_model?: string, car?: string, session_type: number }
  stints?: { laps?: (LapData & { pit_in_lap?: boolean })[] }[]
}

// Only keep a minimum per filter combination. A wet lap on Fast must not hide a slower dry one.
export function extractTimes(raw: unknown, track: string, uid: string, name: string): Time[] {
  const data = raw as Source
  const info = data?.session_info
  if (!info || data.test_mode || data.isTest || info.test_mode || info.isTest || (data.ownerId && data.ownerId !== uid)) return []
  if ((data.game_id || data.gameId || info.game_id || 'acc') !== 'acc' || String(info.track).toLowerCase().replaceAll(' ','_') !== track) return []
  const car = info.car_model || info.car
  if (!car || typeof car !== 'string' || !Number.isInteger(info.session_type) || !Array.isArray(data.stints)) return []
  const best = new Map<string, Time>()
  for (const stint of data.stints) {
    if (!Array.isArray(stint?.laps)) continue
    for (const lap of stint.laps) {
      if (lap?.is_valid !== true || lap.pit_out_lap || lap.pit_in_lap || lap.has_pit_stop ||
        (lap.completeness !== undefined && lap.completeness !== 'complete') || (lap.validity !== undefined && lap.validity !== 'valid')) continue
      const ms = lap.lap_time_ms
      if (!Number.isSafeInteger(ms) || ms <= 0) continue
      const grip = grips.find(g => g.toLowerCase() === String(lap.track_grip_status).toLowerCase())
      if (!grip) continue
      const dry = grips.indexOf(grip) < 3 && ['no rain','none','0','dry'].includes(String(lap.rain_intensity).toLowerCase())
      const key = grip + dry
      if (ms < (best.get(key)?.ms ?? Infinity)) best.set(key, {
        uid, name, car, ms, grip, dry, type: info.session_type,
        fuel: lap.fuel_start, road: lap.road_temp, air: lap.air_temp,
      })
    }
  }
  return [...best.values()]
}

export function rankTimes(times: Time[], category: string, car: string, grip: string) {
  const best = new Map<string, Time>()
  for (const row of times) {
    if ((category && getCarCategory(row.car) !== category) || (car && car !== row.car)) continue
    if (grip === 'dry' ? !row.dry : grip && row.grip !== grip) continue
    if (row.ms < (best.get(row.uid)?.ms ?? Infinity)) best.set(row.uid, row)
  }
  const sorted = [...best.values()].sort((a,b) => a.ms - b.ms || a.uid.localeCompare(b.uid))
  let rank = 0
  return sorted.map((row,i) => {
    if (row.ms !== sorted[i-1]?.ms) rank = i + 1
    return { ...row, rank, gap: row.ms - sorted[0]!.ms, next: rank > 1 ? row.ms - sorted[rank-2]!.ms : 0 }
  })
}

export function monthDays(date: Date) {
  const y = date.getFullYear(), m = date.getMonth()
  const offset = (new Date(y,m,1).getDay() + 6) % 7
  const count = new Date(y,m+1,0).getDate()
  return Array.from({ length: Math.ceil((offset+count)/7)*7 }, (_,i) =>
    i < offset || i >= offset+count ? null : new Date(y,m,i-offset+1))
}

export function countdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  const days = Math.floor(seconds/86400)
  return (days ? days+'d ' : '') + [Math.floor(seconds/3600)%24, Math.floor(seconds/60)%60, seconds%60]
    .map(n => String(n).padStart(2,'0')).join(':')
}
