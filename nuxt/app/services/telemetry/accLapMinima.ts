import type { LapData } from '~/types/telemetry'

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
  session_info?: { test_mode?: boolean, isTest?: boolean, game_id?: string, gameId?: string, track?: string, car_model?: string, car?: string, session_type: number }
  stints?: { laps?: (LapData & { pit_in_lap?: boolean })[] }[]
}

// Only keep a minimum per filter combination. A wet lap on Fast must not hide a slower dry one.
export function extractTimes(raw: unknown, track: string, uid: string, name: string): Time[] {
  const data = raw as Source
  const info = data?.session_info
  if (!info || data.test_mode || data.isTest || info.test_mode || info.isTest || (data.ownerId && data.ownerId !== uid)) return []
  if ([data.game_id,data.gameId,info.game_id,info.gameId].some(tag => tag != null && tag !== 'acc')) return []
  if (String(info.track).toLowerCase().replaceAll(' ','_') !== track) return []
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
