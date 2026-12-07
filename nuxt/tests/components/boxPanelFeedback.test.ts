// @vitest-environment jsdom
// PIP-786 (owner 06/12): what the Box panel shows after pressing its button - the success stays visible after the veil
// (green "Impostato"), and a stop being written cannot be changed or declined.
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import Panel from '~/components/overlay/ControlKEngineerPanel.vue'

const ducts = vi.fn(async () => ({ ok: false, box: { stop: { cold: [25, 26, 25, 26], source: 'memory' } } }))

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
  for (const sel of ['.box__facts', '.box__soste', '.box__ducts', '.box__message']) expect(w.find(sel).attributes('inert'), sel).toBeDefined()
  expect(imposta().attributes('inert')).toBeDefined()
  await w.find('[data-overlay-wheel-action="engineer-outcome-back"]').trigger('click')
  expect(w.find('.box__veil').exists()).toBe(false)
  expect(w.find('.box__facts').attributes('inert')).toBeUndefined()
  answer = { ok: true, pressures: { ok: true }, fuel: { ok: true, reason: 'Benzina non calcolabile in questa sessione: impostala a mano.' } }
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
