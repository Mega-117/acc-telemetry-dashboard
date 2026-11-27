import { describe, expect, it } from 'vitest'
import { ductText, normalizeTyreEngineer, psiText } from '~/services/overlay/tyreEngineerViewModel'

// Shape published by logger_core/tyre_engineer/tracker.py (Misano 26/11 replay values).
const block = {
  schema_version: 1,
  grid: {
    status: 'ready', id: 'g1', compound: 'DRY', grip: 3,
    pressures: { cold: [29.3, 29.6, 29.1, 29.4], expected_hot: [27.1, 27.1, 27.1, 27.1], confidence: 'medium', source: 'default' },
    ducts: { front: -2, rear: -2, reason: 'cold', confidence: 'low' },
    fuel: { start_l: 111, laps_left: 51, need_l: 117, capped_by_tank: false },
    stops: [{ stop: 1, fuel: true, tyres: false }, { stop: 2, fuel: true, tyres: false }],
    stops_known: true, rules_known: true, forecast: 'rain-decreasing',
  },
  stop: {
    status: 'ready', id: 's1', reason: 'mandatory', compound: 'DRY', tyres: false, tyres_required: false,
    pressures: { cold: [26.3, 26.8, 25.8, 26.3], expected_hot: null, confidence: 'high' },
    fuel_add_l: 3, repair: false, rientra: false,
    options: [{ tyres: false, extra_s: 0 }, { tyres: true, extra_s: 25, pressure_off_psi: 3.2 }],
  },
  rules: { refuel_required: true, tyre_change_required: false, session_uid: 'x' },
  stint_minutes: 32.3,
}

describe('normalizeTyreEngineer', () => {
  it('keeps the logger decision as it is', () => {
    const vm = normalizeTyreEngineer(block)!
    expect(vm.grid).toMatchObject({ id: 'g1', compound: 'DRY', fuelStartL: 111, stops: 2, rulesKnown: true })
    expect(vm.grid!.pressures!.cold).toEqual([29.3, 29.6, 29.1, 29.4])
    expect(vm.stop).toMatchObject({ id: 's1', tyres: false, optionalTyreExtraS: 25, fuelAddL: 3 })
    expect(vm.refuelRequired).toBe(true)
    expect(vm.stintMinutes).toBe(32.3)
  })
  it('malformed or waiting proposals become null, never a guess', () => {
    expect(normalizeTyreEngineer(null)).toBeNull()
    const vm = normalizeTyreEngineer({ ...block, grid: { status: 'waiting' }, stop: { ...block.stop, compound: 'SOFT' } })!
    expect(vm.grid).toBeNull()
    expect(vm.stop).toBeNull()
    const bad = normalizeTyreEngineer({ ...block, grid: { ...block.grid, pressures: { cold: [29.3, null, 29.1, 29.4] } } })!
    expect(bad.grid!.pressures).toBeNull()
  })
  it('a required tyre change has no optional cost', () => {
    const vm = normalizeTyreEngineer({ ...block, stop: { ...block.stop, tyres_required: true, compound: 'WET' } })!
    expect(vm.stop!.optionalTyreExtraS).toBeNull()
  })
  it('unknown stops when ACC has no mandatory pit data', () => {
    const vm = normalizeTyreEngineer({ ...block, grid: { ...block.grid, stops_known: false, stops: [] } })!
    expect(vm.grid!.stops).toBeNull()
  })
})

describe('formatting', () => {
  it('psi with the decimal comma', () => {
    expect(psiText(29.3)).toBe('29,3')
    expect(psiText(null)).toBe('—')
  })
  it('ducts', () => {
    expect(ductText(-2)).toBe('chiudi 2')
    expect(ductText(1)).toBe('apri 1')
    expect(ductText(0)).toBe('invariati')
  })
})
