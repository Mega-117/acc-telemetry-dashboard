import { describe, expect, it } from 'vitest'
import { extractTimes } from '~/services/telemetry/accLapMinima'
import { rankTimes, countdown, monthDays } from '~/services/telemetry/accRanking'

const lap = { is_valid: true, lap_time_ms: 90000, track_grip_status: 'Fast', rain_intensity: 'No Rain' }
const race = { game_id: 'acc', session_info: { track: 'monza', car: 'bmw_m4_gt3', session_type: 2 },
  stints: [{ laps: [lap, { ...lap, lap_time_ms: 89000, rain_intensity: 'Light' }] }] }
const times = extractTimes(race, 'monza', 'a', 'A')
describe('ACC ranking', () => {
  it('filters before ranking including races and ties', () => {
    const rows = [...times, { ...times[0]!, uid: 'b' }, { ...times[0]!, uid: 'c', ms: 91000 }]
    expect(rankTimes(rows, 'GT3', '', 'dry').map(x => [x.ms,x.rank,x.gap])).toEqual([[90000,1,0],[90000,1,0],[91000,3,1000]])
    expect(rankTimes(times, '', '', 'Fast')[0]?.ms).toBe(89000)
    expect(rankTimes(times, 'GT4', '', '')).toEqual([])
    expect(rankTimes(times, '', 'other', '')).toEqual([])
  })
  it('rejects invalid data', () => {
    for (const bad of [{is_valid:false},{pit_in_lap:true},{pit_out_lap:true},{has_pit_stop:true},{lap_time_ms:0},{completeness:'partial'},{validity:'invalid'}])
      expect(extractTimes({...race, stints:[{laps:[{...lap,...bad}]}]}, 'monza','a','A')).toEqual([])
    expect(extractTimes({...race,test_mode:true}, 'monza','a','A')).toEqual([])
    expect(extractTimes(race,'spa','a','A')).toEqual([])
    expect(extractTimes({...race,game_id:'acevo'},'monza','a','A')).toEqual([])
  })
  it('uses local calendar and absolute countdown', () => {
    expect(monthDays(new Date(2024,1,1)).filter(Boolean)).toHaveLength(29)
    expect(monthDays(new Date(2024,12,1))[2]?.getDate()).toBe(1)
    expect(countdown(90061000)).toBe('1d 01:01:01')
    expect(countdown(-10)).toBe('00:00:00')
  })
})

it('rejects a foreign simulator even when another tag and circuit match ACC', () => {
  const raw = {gameId:'acc',session_info:{track:'spa',car:'m4',session_type:2,game_id:'evo'},stints:[{laps:[lap]}]}
  expect(extractTimes(raw,'spa','a','A')).toEqual([])
})
