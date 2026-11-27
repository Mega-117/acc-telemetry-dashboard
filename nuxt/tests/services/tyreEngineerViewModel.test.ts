import { describe, expect, it } from 'vitest'
import { ductText, gridApplyOutcome, hotText, normalizeTyreEngineer, psiText } from '~/services/overlay/tyreEngineerViewModel'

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

describe('hotText (in-game 27/11: wet tyres on a damp track, cold pressures at the setup minimum)', () => {
  it('one value when the four wheels are close', () => {
    expect(hotText([30.5, 30.6, 30.4, 30.5])).toBe('a caldo circa 30,5')
  })
  it('the real range when they spread, never the front-left alone', () => {
    expect(hotText([30.52, 30.67, 31.92, 31.24])).toBe('a caldo 30,5–31,9')
  })
  it('nothing for a missing or broken estimate', () => {
    expect(hotText(null)).toBe('')
    expect(hotText([30.5, Number.NaN, 30.5, 30.5])).toBe('')
  })
})

describe('gridApplyOutcome', () => {
  const wet = { compound: 'WET' as const, fuelStartL: null }
  it('practice without a race length: pressures done is a success that names the fuel (in-game 27/11)', () => {
    const o = gridApplyOutcome({ ok: false, pressures: { ok: true }, fuel: { ok: false, reason: 'Benzina non calcolabile: impostala a mano.' } }, wet)
    expect(o.tone).toBe('ok')
    expect(o.text).toMatch(/^Pressioni impostate e rilette\. Benzina non calcolabile/)
    expect(o.text).toMatch(/Mescola bagnato e condotti/)
  })
  it('fuel that was computable but failed stays an error and still says the pressures are done', () => {
    const o = gridApplyOutcome({ ok: false, pressures: { ok: true }, fuel: { ok: false, reason: 'tasti interrotti' } }, { compound: 'DRY', fuelStartL: 60 })
    expect(o).toEqual({ text: 'Pressioni impostate e rilette. Benzina: tasti interrotti', tone: 'error' })
  })
  it('pressures failed: their reason, red', () => {
    expect(gridApplyOutcome({ ok: false, pressures: { ok: false, reason: 'Pressioni lette dopo diverse.' } }, wet))
      .toEqual({ text: 'Pressioni lette dopo diverse.', tone: 'error' })
  })
  it('all done, or no answer at all', () => {
    expect(gridApplyOutcome({ ok: true }, { compound: 'DRY', fuelStartL: 60 }).tone).toBe('ok')
    expect(gridApplyOutcome(undefined, wet)).toEqual({ text: 'Setup non impostato.', tone: 'error' })
  })
})
