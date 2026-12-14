import { describe, expect, it } from 'vitest'
import { ductAdviceText, ductText, gridApplyOutcome, hotText, normalizeBoxPressures, normalizeDuctAdvice, normalizeTyreEngineer, psiText, racePlanText, repairText, stopReasonText } from '~/services/overlay/tyreEngineerViewModel'

it('names the manual stop in the current language', () => {
  expect(stopReasonText('now')).toBe('Sosta ora')
})

describe('Box 29/11: repair verdict and pressures', () => {
  it('says why it repairs or not, with the two costs compared', () => {
    const base = { repair: false, repairWhy: 'pace', repairLossSPerLap: 0.3, repairS: 20 }
    expect(repairText(base)).toBe('no · il danno costa 0,3 s al giro, la riparazione 20,0 s')
    expect(repairText({ ...base, repair: true, repairWhy: 'suspension' })).toBe('sì · sospensioni danneggiate')
    expect(repairText({ ...base, repair: true, repairWhy: 'measuring' })).toBe('sì · costo del danno in misura')
    expect(repairText({ ...base, repairWhy: null })).toBe('no')
  })
  it('reads the repair advice of a stop and refuses a pressure block without its source', () => {
    const vm = normalizeTyreEngineer({ stop: { status: 'ready', id: 's1', compound: 'DRY', repair: true,
      repair_advice: { repair: true, why: 'pace', loss_s_per_lap: 0.9, repair_s: 22, cost_s: 27 } } })
    expect(vm?.stop).toMatchObject({ repair: true, repairWhy: 'pace', repairLossSPerLap: 0.9, repairS: 22 })
    expect(normalizeBoxPressures({ cold: [25, 25, 25, 25] })).toBeNull()
  })
})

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
    expect(vm.grid!.fuelCanSplit).toBe(false)
    const can = normalizeTyreEngineer({ ...block, grid: { ...block.grid, fuel: { ...block.grid.fuel, can_split: true } } })!
    expect(can.grid!.fuelCanSplit).toBe(true)                    // owner 06/12: refuelling allowed, P1 takes the fuel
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
  it('psi with the decimal point in English (owner live test 10/12: "25,5" in the English Box)', async () => {
    const { setLocale } = await import('~/i18n')
    setLocale('en')
    try {
      expect(psiText(25.5)).toBe('25.5')
    } finally {
      setLocale('it')
    }
    expect(psiText(25.5)).toBe('25,5')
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

describe('brake-duct advice (duct_advisor.py)', () => {
  const raw = { front: { duct: 3, reason: 'cold-tyres', brake_mean: 527.4, core: 48.3 },
    rear: { duct: 3, reason: 'cold-tyres', brake_mean: 538, core: 51 }, warnings: ['Acqua in pista stimata dalla fascia di grip del gioco.', 7] }
  it('keeps the two axles and the warnings that are text', () => {
    const a = normalizeDuctAdvice(raw)
    expect(a?.front).toEqual({ duct: 3, reason: 'cold-tyres', brakeMean: 527.4, core: 48.3 })
    expect(a?.warnings).toEqual(['Acqua in pista stimata dalla fascia di grip del gioco.'])
  })
  it('anything malformed is no advice', () => {
    expect(normalizeDuctAdvice({ ...raw, front: { ...raw.front, duct: 7 } })).toBeNull()
    expect(normalizeDuctAdvice({ ...raw, rear: null })).toBeNull()
    expect(normalizeDuctAdvice(null)).toBeNull()
  })
  it('says the value and why, with the temperatures the simulation expects', () => {
    expect(ductAdviceText(normalizeDuctAdvice(raw)!)).toEqual({ value: '3 davanti, 3 dietro',
      why: 'chiusi per scaldare le gomme · freni ~527/538 °C, gomme ~48/51 °C' })
    const mixed = normalizeDuctAdvice({ ...raw, rear: { duct: 5, reason: 'hot-tyres', brake_mean: 320, core: 95 } })!
    expect(ductAdviceText(mixed).why).toMatch(/^davanti chiusi per scaldare le gomme; dietro aperti per raffreddare le gomme/)
  })
})

describe('race plan (user 01/12: one plan, the stop as late as possible)', () => {
  it('reads the logger plan and says it in one line', () => {
    const e = normalizeTyreEngineer({ grid: { status: 'ready', id: 'g', compound: 'DRY',
      plan: { stops: 1, tyres: true, refuel: true, latest_min: 57, why: 'race' } } })
    expect(e?.grid?.plan).toEqual({ stops: 1, tyres: true, refuel: true, latestMin: 57, why: 'race' })
    expect(racePlanText(e!.grid!.plan)).toBe('Sosta (gomme e benzina): il più tardi possibile, entro il minuto 57 (prima della fine).')
  })
  it('prova 01/12: no refuelling and a short tank is said, never "fino in fondo"', () => {
    const e = normalizeTyreEngineer({ grid: { status: 'ready', id: 'g', compound: 'DRY',
      plan: { stops: 0, tyres: false, refuel: false, latest_min: null, why: 'none', no_refuel: true, fuel_short: true } } })
    expect(racePlanText(e!.grid!.plan)).toBe('Rifornimento vietato: la benzina non basta fino in fondo.')
    expect(racePlanText({ stops: 1, tyres: true, refuel: false, latestMin: 30, why: 'window', fuelShort: true }))
      .toBe('Rifornimento vietato: la benzina non basta fino in fondo. Sosta (gomme): il più tardi possibile, entro il minuto 30 (fine finestra).')
    expect(racePlanText({ stops: 0, tyres: false, refuel: false, latestMin: null, why: 'none' })).toBe('Nessuna sosta: benzina fino in fondo.')
  })
  it('window, fuel, several stops and no stop', () => {
    expect(racePlanText({ stops: 1, tyres: false, refuel: true, latestMin: 40, why: 'window' }))
      .toBe('Sosta (benzina): il più tardi possibile, entro il minuto 40 (fine finestra).')
    expect(racePlanText({ stops: 1, tyres: false, refuel: true, latestMin: 30, why: 'fuel' }))
      .toBe('Sosta (benzina): il più tardi possibile, entro il minuto 30 (prima che finisca la benzina).')
    expect(racePlanText({ stops: 2, tyres: false, refuel: true, latestMin: 38, why: 'fuel' }))
      .toBe('2 soste, la prima (benzina): il più tardi possibile, entro il minuto 38 (prima che finisca la benzina).')
    expect(racePlanText({ stops: 2, tyres: true, refuel: false, latestMin: null, why: 'race' }))
      .toBe("2 soste, l'ultima (gomme): il più tardi possibile.")
    expect(racePlanText({ stops: 0, tyres: false, refuel: false, latestMin: null, why: 'none' })).toBe('Nessuna sosta: benzina fino in fondo.')
    expect(racePlanText(null)).toBeNull()
  })
  it('a malformed plan is no plan', () => {
    const e = normalizeTyreEngineer({ grid: { status: 'ready', id: 'g', compound: 'DRY', plan: { stops: 'x', why: 'race' } } })
    expect(e?.grid?.plan).toBeNull()
  })
})

describe('gridApplyOutcome', () => {
  const wet = { compound: 'WET' as const, fuelStartL: null }
  it('practice without a race length: setup done is a success that names the fuel (in-game 27/11)', () => {
    const o = gridApplyOutcome({ ok: false, compound: { from: 'DRY', to: 'WET' }, ducts: { ok: true, after: { rear: 6, front: 6 } },
      pressures: { ok: true }, fuel: { ok: false, reason: 'Benzina non calcolabile: impostala a mano.' } }, wet)
    expect(o).toEqual({ tone: 'ok', manual: true,
      text: 'Impostati e riletti: gomme da bagnato, condotti 6 davanti e 6 dietro, pressioni. Benzina non calcolabile in questa sessione: impostala a mano.' })
  })
  it('nothing changed but the pressures: only they are named', () => {
    expect(gridApplyOutcome({ ok: true, compound: null, ducts: null, pressures: { ok: true } }, { compound: 'DRY', fuelStartL: 60 }))
      .toEqual({ text: 'Impostati e riletti: pressioni. Benzina impostata.', tone: 'ok' })
  })
  it('fuel that was computable but failed stays an error and still says the setup is done', () => {
    const o = gridApplyOutcome({ ok: false, pressures: { ok: true }, fuel: { ok: false, reason: 'tasti interrotti' } }, { compound: 'DRY', fuelStartL: 60 })
    expect(o).toEqual({ text: 'Impostati e riletti: pressioni. Benzina: tasti interrotti', tone: 'error' })
  })
  it('fuel not written (no fuel choice): said as such', () => {
    const o = gridApplyOutcome({ ok: true, pressures: { ok: true }, fuel: { ok: true, skipped: true } }, { compound: 'DRY', fuelStartL: null })
    expect(o).toEqual({ text: 'Impostati e riletti: pressioni. Benzina non toccata.', tone: 'ok' })
  })
  it('Fable 06/12: practice/qualifying with the fuel choice refused - the real reason, not "non calcolabile"', () => {
    const r = { ok: false, pressures: { ok: true }, fuel: { ok: false, reason: 'Capacità serbatoio non disponibile.' } }
    expect(gridApplyOutcome(r, { compound: 'DRY', fuelStartL: null, fuelNotRace: true }).text).toContain('Capacità serbatoio non disponibile.')
  })
  it('Opus/Astra 06/12: fuel written then a later step fails - the fuel change is still said', () => {
    const r = { ok: false, reason: 'Condotti letti dopo diversi. Controlla il setup.', pressures: { ok: false },
      fuel: { ok: true, litres: 42, reason: 'Benzina 30 → 42 L.' } }
    expect(gridApplyOutcome(r, { compound: 'DRY', fuelStartL: null })).toEqual({
      text: 'Condotti letti dopo diversi. Controlla il setup. Benzina 30 → 42 L.', tone: 'error' })
  })
  it('owner 06/12 (decision 13, Fable): the outcome always shows the fuel change, and the full tank', () => {
    const fuel = { ok: true, litres: 42, reason: 'Benzina 30 → 42 L.' }
    expect(gridApplyOutcome({ ok: true, pressures: { ok: true }, fuel }, { compound: 'DRY', fuelStartL: null }).text)
      .toBe('Impostati e riletti: pressioni. Benzina 30 → 42 L.')
    expect(gridApplyOutcome({ ok: true, pressures: { ok: true }, fuel: { ...fuel, capped: true } }, { compound: 'DRY', fuelStartL: null }).text)
      .toContain('Pieno')
  })
  it('setup stopped: the reason, red', () => {
    expect(gridApplyOutcome({ ok: false, reason: 'Condotti letti dopo diversi. Controlla il setup.', pressures: { ok: false } }, wet))
      .toEqual({ text: 'Condotti letti dopo diversi. Controlla il setup.', tone: 'error' })
    expect(gridApplyOutcome(undefined, wet)).toEqual({ text: 'Setup non impostato.', tone: 'error' })
  })
})

describe('fuel split line (user 01/12 evening)', () => {
  it('says the laps of the start fuel and the race total; nothing without a split', async () => {
    const { fuelSplitText } = await import('~/services/overlay/tyreEngineerViewModel')
    expect(fuelSplitText({ fuelSplit: { startLaps: 16.7, needL: 118.1 } })).toBe('Benzina per 16 giri, il resto alla sosta: 119 L in tutto.')
    expect(fuelSplitText({ fuelSplit: null })).toBeNull()
    expect(fuelSplitText(null)).toBeNull()
  })
})


describe('owner 04/12: stop already set up', () => {
  it('reads stop_set and the stop the game accepted', () => {
    const vm = normalizeTyreEngineer({ stop_set: true, box_applied: { kind: 'stop', tyres: true, compound: 'DRY', fuel_l: 3, repair: true } })
    expect(vm?.stopSet).toBe(true)
    expect(vm?.applied).toEqual({ tyres: true, compound: 'DRY', fuelL: 3, repair: true })
    const grid = normalizeTyreEngineer({ box_applied: { kind: 'grid', tyres: true, compound: 'DRY', fuel_l: 28 } })
    expect(grid?.stopSet).toBe(false)
    expect(grid?.applied).toBeNull()
  })
})


describe('owner 11/12: a race stop waiting for the game is read as waiting', () => {
  it('stop status waiting keeps its reason', () => {
    const vm = normalizeTyreEngineer({ race_started: true, grid: null, stop: { status: 'waiting', reason: 'grip-unknown' } })
    expect(vm?.stopWaiting).toBe('grip-unknown')
    expect(normalizeTyreEngineer({ race_started: true, stop: null })?.stopWaiting).toBeNull()
  })
})
