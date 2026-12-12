// @vitest-environment jsdom
// PIP-786 (owner 06/12): what the Box panel shows after pressing its button - the success stays visible after the veil
// (green "Impostato"), and a stop being written cannot be changed or declined.
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import Panel from '~/components/overlay/ControlKEngineerPanel.vue'

const ducts = vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } }))

it('once Applica is pressed the stop cannot change - parts and Rifiuta are locked while Box writes', async () => {
  let release: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: ducts,
    engineerApplyStop: vi.fn(() => new Promise((r) => { release = r })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'repair', compound: 'DRY', tyres: true, tyresRequired: false, tyresMandatory: false,
    pressures: { cold: [25, 26, 25, 26], expectedHot: null }, fuelAddL: 12, repair: true, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  for (const a of ['engineer-part-tyres', 'engineer-part-fuel', 'engineer-part-repair', 'engineer-stop-decline']) {
    expect(w.find(`[data-overlay-wheel-action="${a}"]`).attributes('disabled'), a).toBeDefined()
  }
  release({ status: 'applied' })
  await flushPromises()
  expect(w.find('[data-overlay-wheel-action="engineer-stop-decline"]').attributes('disabled')).toBeUndefined()
})

it('after the veil the success stays visible - Imposta turns green "Impostato" until a choice changes', async () => {
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 4, rear: 4 }, pads: null })),
    engineerDucts: ducts,
    engineerApplyGrid: vi.fn(async () => ({ ok: true, pressures: { ok: true } })),
  }
  const grid = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: 50, stops: 1,
    timeline: { raceMin: 60, windowMin: [20, 50], stopMin: [30], fuelPerMinL: 1.5, formationL: 2, tankL: 120 } }
  const w = mount(Panel, { props: { engineer: { grid, rulesFromGame: true } as never, api: api as never } })
  await flushPromises()
  const imposta = () => w.find('[data-overlay-wheel-action="engineer-grid-apply"]')
  await imposta().trigger('click')
  await flushPromises()
  expect(w.find('.box__veil--ok').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(1500)
  expect(w.find('.box__veil').exists()).toBe(false)
  expect(imposta().classes()).toContain('box__primary--done')
  expect(imposta().text()).toBe('Impostato')
  await w.find('[data-overlay-wheel-action="engineer-stop-later-1"]').trigger('click')       // a choice changes
  await flushPromises()
  expect(imposta().classes()).not.toContain('box__primary--done')
  expect(imposta().text()).toBe('Imposta')
  vi.useRealTimers()
})

it('qualifying: the green "Impostato" survives the fuel row re-asking every 5 s, and goes when the minutes change', async () => {
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 4, rear: 4 }, pads: null })),
    engineerDucts: ducts,
    engineerFuelChoice: vi.fn(async (o: { minutes: number }) => ({ ok: true, sessionUsable: true, litres: 8 + o.minutes, needed: 8 + o.minutes, capped: false, contextKey: 's1' })),
    engineerApplyGrid: vi.fn(async () => ({ ok: true, pressures: { ok: true }, fuel: { ok: true, litres: 18 } })),
  }
  const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: null, fuelNotRace: true, timeline: null, stops: null }
  const w = mount(Panel, { props: { engineer: { grid: g, raceId: null } as never, api: api as never } })
  await flushPromises()
  const imposta = () => w.find('[data-overlay-wheel-action="engineer-grid-apply"]')
  await imposta().trigger('click')
  await flushPromises()
  await vi.advanceTimersByTimeAsync(11000)                                                   // veil gone, two re-asks
  expect(imposta().text()).toBe('Impostato')
  await w.find('[data-overlay-wheel-action="engineer-fuel-more"]').trigger('click')
  await flushPromises()
  expect(imposta().text()).toBe('Imposta')
  w.unmount()
  vi.useRealTimers()
})

// --- review 06/12 (Astra + Fable) ---
const raceGrid = (over: Record<string, unknown> = {}) => ({ id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null },
  fuelStartL: 50, stops: 3, timeline: { raceMin: 30, windowMin: [5, 27], stopMin: [22, 23, 25], fuelPerMinL: 1.5, formationL: 2, tankL: 120 }, ...over })

it('the green stays through a telemetry update with the same values and the ducts read after Imposta; a new compound switches it off', async () => {
  vi.useFakeTimers()
  let read: { front: number, rear: number } | null = null                                   // ducts not read before Imposta
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: read, pads: null })),
    engineerDucts: ducts,
    engineerApplyGrid: vi.fn(async () => { read = { front: 3, rear: 3 }; return { ok: true, pressures: { ok: true } } }),
  }
  const w = mount(Panel, { props: { engineer: { grid: raceGrid(), rulesFromGame: true, raceId: 'r1' } as never, api: api as never } })
  await flushPromises()
  const imposta = () => w.find('[data-overlay-wheel-action="engineer-grid-apply"]')
  await imposta().trigger('click')
  await flushPromises()
  await vi.advanceTimersByTimeAsync(1500)
  await w.setProps({ engineer: { grid: raceGrid(), rulesFromGame: true, raceId: 'r1' } as never })   // same values, new objects
  await flushPromises()
  expect(imposta().text()).toBe('Impostato')
  await w.setProps({ engineer: { grid: raceGrid({ compound: 'WET' }), rulesFromGame: true, raceId: 'r1' } as never })
  await flushPromises()
  expect(imposta().text()).toBe('Imposta')
  w.unmount()
  vi.useRealTimers()
})

it('an error stays in the veil with Torna indietro, nothing under it can be reached; an ok that asks for the hand stays too, never green', async () => {
  vi.useFakeTimers()
  let answer: unknown = { ok: false, reason: 'In pausa in pista il Setup non c\'è.' }
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 4, rear: 4 }, pads: null })),
    engineerDucts: ducts,
    engineerApplyGrid: vi.fn(async () => answer),
  }
  const w = mount(Panel, { props: { engineer: { grid: raceGrid(), rulesFromGame: true } as never, api: api as never } })
  await flushPromises()
  const imposta = () => w.find('[data-overlay-wheel-action="engineer-grid-apply"]')
  await imposta().trigger('click')
  await flushPromises()
  await vi.advanceTimersByTimeAsync(5000)
  expect(w.find('.box__veil--error').exists()).toBe(true)
  for (const sel of ['.box__facts', '.box__soste', '.box__message']) expect(w.find(sel).attributes('inert'), sel).toBeDefined()
  expect(imposta().attributes('inert')).toBeDefined()
  await w.find('[data-overlay-wheel-action="engineer-outcome-back"]').trigger('click')
  expect(w.find('.box__veil').exists()).toBe(false)
  expect(w.find('.box__facts').attributes('inert')).toBeUndefined()
  // (Codex 09/12: the hand is a flag of the outcome, not the words "a mano" - the real case: no start fuel computable)
  await w.setProps({ engineer: { grid: raceGrid({ fuelStartL: null }), rulesFromGame: true } as never })
  await flushPromises()
  answer = { ok: false, pressures: { ok: true } }
  await imposta().trigger('click')
  await flushPromises()
  await vi.advanceTimersByTimeAsync(5000)
  expect(w.find('.box__veil--warn').text()).toContain('a mano')
  await w.find('[data-overlay-wheel-action="engineer-outcome-back"]').trigger('click')
  expect(imposta().text()).toBe('Imposta')
  w.unmount()
  vi.useRealTimers()
})

it('stops a minute apart: every tick at its real minute (the middle one too); the picked one is drawn on top', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const w = mount(Panel, { props: { engineer: { grid: raceGrid(), rulesFromGame: true, raceId: 'r1' } as never, api: api as never } })
  await flushPromises()
  const left = w.findAll('.box__tick').map(e => parseFloat((e.attributes('style') ?? '').replace(/.*left:\s*/, '')))
  expect(left[0]).toBeCloseTo(22 / 30 * 100, 5)
  expect(left[1]).toBeCloseTo(23 / 30 * 100, 5)
  expect(left[2]).toBeCloseTo(25 / 30 * 100, 5)
})

it('night 07/12 (live): the stop always has its three lines - without damage "Riparazione · No", not pressable - so Applica never moves', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: ducts }
  const stop = (repair: boolean) => ({ id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: false,
    tyresMandatory: false, pressures: { cold: [25, 26, 25, 26], expectedHot: null }, fuelAddL: 0, repair, rientra: false, optionalTyreExtraS: null })
  const shape = async (repair: boolean) => {
    const w = mount(Panel, { props: { engineer: { stop: stop(repair) } as never, api: api as never, popup: true } })
    await flushPromises()
    const tiles = w.findAll('.box__tile').map(t => t.text())
    const pressable = !!w.find('[data-overlay-wheel-action="engineer-part-repair"]').exists()
    w.unmount()
    return { tiles, pressable }
  }
  const withDamage = await shape(true)
  const without = await shape(false)
  expect(withDamage.tiles).toHaveLength(3)
  expect(without.tiles).toHaveLength(3)
  expect(without.tiles[2]).toContain('No')
  expect(withDamage.pressable).toBe(true)
  expect(without.pressable).toBe(false)
})

it('night 07/12 (live regression): while Box calculates the stop, no veil on the pop-up - Applica stays pressable ("Calcolo…")', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise(() => {})),                       // the pressures never come back here
  }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: true, tyresMandatory: true,
    pressures: null, fuelAddL: 3, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  const apply = w.find('[data-overlay-wheel-action="engineer-stop-confirm"]')
  expect(apply.text()).toContain('Calcolo')
  expect(w.find('.box__veil').exists()).toBe(false)
  expect(w.find('.box__answer').attributes('inert')).toBeUndefined()
  expect(apply.attributes('disabled')).toBeUndefined()
})

it('live 07/12: Applica pressed while it says "Calcolo…" writes the stop as soon as the calculation ends (never lost)', async () => {
  let cold: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise((r) => { cold = r })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
    engineerStopShown: vi.fn(async () => ({ ok: true })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: true, tyresMandatory: true,
    pressures: null, fuelAddL: 3, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  const apply = () => w.find('[data-overlay-wheel-action="engineer-stop-confirm"]')
  await apply().trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()
  expect(apply().text()).toContain('Applico')
  cold({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledOnce()
  expect(api.engineerStopShown).not.toHaveBeenCalled()          // no "conferma se va bene" for a stop already confirmed
})

it('Astra 07/12: an early Applica keeps the pop-up open, survives new litres, and is cancelled by a different stop', async () => {
  let cold: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise((r) => { cold = r })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const base = { status: 'ready', reason: 'mandatory', tyresRequired: false, tyresMandatory: false, tyres: true,
    pressures: null, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop: { ...base, id: 's1', compound: 'DRY', fuelAddL: 3 } } as never, api: api as never, popup: true } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  expect(w.emitted('pending')).toEqual([[true]])
  await w.setProps({ engineer: { stop: { ...base, id: 's2', compound: 'DRY', fuelAddL: 4 } } as never })   // new litres only
  await flushPromises()
  expect(w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').text()).toContain('Applico')
  await w.setProps({ engineer: { stop: { ...base, id: 's3', compound: 'WET', fuelAddL: 4 } } as never })   // other tyres
  await flushPromises()
  cold({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })
  await flushPromises()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()
})

it('Sol 07/12: a pending press is never spent on a stop that changed and is ready at once (tyres dropped)', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise(() => {})),                       // tyre pressures never arrive
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
    engineerStopShown: vi.fn(async () => ({ ok: true })),
  }
  const base = { status: 'ready', reason: 'mandatory', tyresRequired: false, tyresMandatory: false, compound: 'DRY',
    pressures: null, repair: false, rientra: false, optionalTyreExtraS: null, fuelAddL: 5 }
  const w = mount(Panel, { props: { engineer: { stop: { ...base, id: 's1', tyres: true } } as never, api: api as never, popup: true } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await w.setProps({ engineer: { stop: { ...base, id: 's2', tyres: false } } as never })   // fuel only: ready at once
  await flushPromises()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()
  // (Opus 07/12) the new stop is asked for ("ecco la sosta, conferma"), and the pop-up may expire again
  expect(api.engineerStopShown).toHaveBeenCalledWith({ proposalId: 's2' })
  expect(w.emitted('pending')).toEqual([[true], [false]])
})

it('live 07/12: Rifiuta after an early Applica cancels it - nothing is written when the calculation ends', async () => {
  let cold: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise((r) => { cold = r })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
    engineerDeclineStop: vi.fn(async () => ({ ok: true })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: true, tyresMandatory: true,
    pressures: null, fuelAddL: 3, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await w.find('[data-overlay-wheel-action="engineer-stop-decline"]').trigger('click')
  await flushPromises()
  cold({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })
  await flushPromises()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()
})

it('Astra night 07/12: a failed write while the pressures are still calculated shows its error, not the calculation', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise(() => {})),                       // still calculating
    engineerApplyStop: vi.fn(async () => ({ status: 'failed', reason: 'MFD non leggibile.' })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'fuel', compound: 'DRY', tyres: false, tyresRequired: false, tyresMandatory: false,
    pressures: null, fuelAddL: 6, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledOnce()
  expect(w.find('.box__veil--error').exists()).toBe(true)
  expect(w.find('[data-overlay-wheel-action="engineer-outcome-back"]').exists()).toBe(true)
  expect(w.find('.box__answer').attributes('inert')).toBeDefined()
})

it('Rifiuta is locked while the refusal is recorded', async () => {
  let release: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: ducts,
    engineerDeclineStop: vi.fn(() => new Promise((r) => { release = r })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'repair', compound: 'DRY', tyres: true, tyresRequired: false, tyresMandatory: false,
    pressures: { cold: [25, 26, 25, 26], expectedHot: null }, fuelAddL: 12, repair: true, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-decline"]').trigger('click')
  await flushPromises()
  expect(w.find('[data-overlay-wheel-action="engineer-stop-decline"]').attributes('disabled')).toBeDefined()
  expect(w.find('[data-overlay-wheel-action="engineer-part-repair"]').attributes('disabled')).toBeDefined()
  release({ ok: true })
  await flushPromises()
  expect(api.engineerDeclineStop).toHaveBeenCalledOnce()
})

it('PIP-789 (Codex/Opus 10/12): the formula answered with no stop pressures - the button says so, an early press is dropped', async () => {
  let answer: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise((r) => { answer = r })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'WET', tyres: true, tyresRequired: false, tyresMandatory: false,
    pressures: { cold: [22, 22, 22, 22], expectedHot: null }, fuelAddL: 5, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  const apply = () => w.find('[data-overlay-wheel-action="engineer-stop-confirm"]')
  await apply().trigger('click')                     // pressed while "Calcolo…"
  await flushPromises()
  answer({ ok: false, reason: 'x', box: { gridKeep: null, stop: null } })
  await flushPromises()
  expect(apply().text()).toContain('Pressioni non disponibili')
  expect(apply().attributes('disabled')).toBeUndefined()          // stays selected for the wheel (Codex r2)
  expect(apply().attributes('aria-disabled')).toBe('true')
  await apply().trigger('click')                                  // a no-op until the formula answers
  await flushPromises()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()
  // the tyres left out: the fuel-only stop goes in
  await w.find('[data-overlay-wheel-action="engineer-part-tyres"]').trigger('click')
  await flushPromises()
  await apply().trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledOnce()
  expect(api.engineerApplyStop.mock.calls[0]![0]).toMatchObject({ parts: { tyres: false } })
})

it('Codex 10/12 (P1): an early Applica is cancelled when an item becomes mandatory meanwhile - never fuel the driver left out', async () => {
  let cold: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise((r) => { cold = r })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const base = { status: 'ready', reason: 'mandatory', tyresRequired: false, tyresMandatory: false, fuelMandatory: false, tyres: true,
    pressures: null, repair: false, rientra: false, optionalTyreExtraS: null, compound: 'DRY', fuelAddL: 5 }
  const w = mount(Panel, { props: { engineer: { stop: { ...base, id: 's1' } } as never, api: api as never, popup: true } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  await w.setProps({ engineer: { stop: { ...base, id: 's2', fuelMandatory: true } } as never })
  await flushPromises()
  cold({ ok: true, box: { stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })
  await flushPromises()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()
})

it('Astra 12/12 (PIP-792): the pop-up holds while the stop is written; a failure lets it go after the error is read', async () => {
  vi.useFakeTimers()
  try {
    let release: (v: unknown) => void = () => {}
    const api = {
      engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
      engineerDucts: ducts,
      engineerApplyStop: vi.fn(() => new Promise((r) => { release = r })),
    }
    const stop = { id: 's1', status: 'ready', reason: 'repair', compound: 'DRY', tyres: true, tyresRequired: false, tyresMandatory: false,
      pressures: { cold: [25, 26, 25, 26], expectedHot: null }, fuelAddL: 12, repair: true, rientra: false, optionalTyreExtraS: null }
    const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
    await flushPromises()
    await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
    expect(w.emitted('pending')?.at(-1)).toEqual([true])
    release({ status: 'failed', reason: 'MFD' })
    await flushPromises()
    expect(w.emitted('pending')?.at(-1)).toEqual([true])
    vi.advanceTimersByTime(3100)
    expect(w.emitted('pending')?.at(-1)).toEqual([false])
  } finally { vi.useRealTimers() }
})
