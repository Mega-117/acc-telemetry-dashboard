// PIP-793 (owner 13/12): an iRacing lap says its conditions as ACC's do, its kind comes from the import, and with
// iRacing chosen only Panoramica and Sessioni remain.
import { describe, expect, it } from 'vitest'
import { setLocale } from '~/i18n'
import { normalizeLapTrace } from '~/services/telemetry/lapTraceChart'
import { runConditions, traceClass } from '~/services/telemetry/lapChoice'
import { useLapChoiceText } from '~/composables/useLapChoiceText'
import { summaryTiming } from '~/services/telemetry/fuelHistorySummary'
import { gameSwitchDestination, tabsForGame } from '~/services/ui/gameSwitchDestination'

setLocale('it')
const raw = (extra: Record<string, unknown>, fuel: number | null = 18.9) => ({
  schema: 'racercore.laptrace.v1', grid_step_m: 2,
  meta: { game_id: 'iracing', track: 'Summit Point Raceway', car: 'Mazda MX-5 Cup', source: 'iracing-ibt', lap_time_s: 84.137, complete: true, valid: null,
    fuel_l: fuel, fuel_uncertain: fuel === null, extra },
  channels: { time_s: [0, 84.137], speed_kmh: [100, 100], brake_pct: [0, 0], throttle_pct: [100, 100] },
})

describe('iRacing lap information (PIP-793)', () => {
  it('reads fuel, consumption, air, track and grip from the lap', () => {
    const trace = normalizeLapTrace(raw({ conditions: { air_c: 26.8, road_c: 32.8, grip: 'optimum' }, fuel_used_l: 1.1, lap_kind: 'race', stint_fuel_l: 40 }))!
    expect([trace.fuelL, trace.fuelUsedL, trace.lapKind]).toEqual([18.9, 1.1, 'race'])
    const text = useLapChoiceText()
    const c = runConditions(trace)
    expect(text.conditions(c)).toBe('Benzina 18,9 L · consumo 1,1 L · Aria 27° · Asfalto 33° · Grip Ottimale')
    expect(text.conditionsShort(c)).toEqual(['19 L', 'AIR 27°', 'TRK 33°', 'OPT'])
  })

  it('takes the kind the import decided over the ACC litres rule', () => {
    // 18.9 L would be qualifying by ACC's 20 L line; the import said race (a full small tank).
    expect(traceClass(normalizeLapTrace(raw({ lap_kind: 'race', stint_fuel_l: 18.9 }))).kind).toBe('race')
    expect(traceClass(normalizeLapTrace(raw({ lap_kind: 'qualify', stint_fuel_l: 60 }))).kind).toBe('qualify')
    // ACC laps carry no lap_kind: the litres rule as before.
    expect(traceClass(normalizeLapTrace(raw({ stint_fuel_l: 15 }))).kind).toBe('qualify')
    expect(normalizeLapTrace(raw({ lap_kind: 'warmup' }))!.lapKind).toBeNull()
  })

  it('shows the qualifying and race bests of the list from the import', () => {
    expect(summaryTiming({ best_qualy_ms: 72242, best_race_ms: 64888 } as never, 'iracing')).toEqual({ qualyMs: 72242, raceMs: 64888 })
    expect(summaryTiming({ best_qualy_ms: null, best_race_ms: null } as never, 'iracing')).toEqual({ qualyMs: null, raceMs: null })
  })

  it('shows only Panoramica and Sessioni with iRacing, every tab with ACC', () => {
    const all = ['panoramica', 'sessioni', 'piste', 'pitwall', 'spotter', 'hud', 'dati'].map(id => ({ id }))
    expect(tabsForGame(all, 'iracing').map(t => t.id)).toEqual(['panoramica', 'sessioni'])
    expect(tabsForGame(all, 'acc')).toEqual(all)
  })

  it('lands on Sessioni when iRacing is chosen from a section it does not have', () => {
    for (const path of ['/hud', '/dati', '/pitwall', '/spotter', '/piste', '/piste/spa']) expect(gameSwitchDestination(path, 'iracing')).toBe('/sessioni')
    expect(gameSwitchDestination('/panoramica', 'iracing')).toBeNull()
    expect(gameSwitchDestination('/sessioni', 'iracing')).toBeNull()
    expect(gameSwitchDestination('/sessioni/iracing_20261207_190146', 'iracing')).toBe('/sessioni')
    expect(gameSwitchDestination('/hud', 'acc')).toBeNull()
  })
})
