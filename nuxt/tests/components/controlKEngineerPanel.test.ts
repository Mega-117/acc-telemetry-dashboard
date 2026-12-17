// @vitest-environment jsdom
// PIP-777 (28/11): after "Imposta nel setup" the "Ora sull'auto" line shows the ducts just written.
import { mount, flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import Panel from '~/components/overlay/ControlKEngineerPanel.vue'
import { normalizeTyreEngineer as normalizeCompact } from '~/services/overlay/tyreEngineerViewModel'

const grid = { id: 'g1', compound: 'WET', grip: 5, pressures: { cold: [27.9, 28.3, 27.4, 27.7], expected_hot: [30.5, 30.5, 30.5, 30.5], target: 30.5 },
  ducts: { front: 0, rear: 0 }, fuel: { start_l: null, laps_left: null }, stops: [], stopsKnown: false }

it('in a running race with no stop needed it says so, not "start ACC"', async () => {
  vi.useFakeTimers()
  const wrapper = mount(Panel, { props: { engineer: { grid: null, stop: null, raceStarted: true } as never, api: {} } })
  expect(wrapper.text()).toContain('Nessun piano')
  const before = mount(Panel, { props: { engineer: { grid: null, stop: null, raceStarted: false } as never, api: {} } })
  // owner 11/12: the first 3 s after opening are loading (the Suite may not have the live data yet)
  expect(before.find('.box__quiet .box__spin').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(3_000)
  vi.useRealTimers()
  expect(before.text()).toContain('serve ACC in pista')
  expect(before.find('.box__spin').exists()).toBe(false)
  await before.setProps({ engineer: { grid: null, stop: null, raceStarted: false, gridWaiting: true } as never })
  expect(before.find('.box__quiet .box__spin').exists()).toBe(true)
  before.unmount()
  wrapper.unmount()
})

it('Box 29/11: shows the pressures Box will write and a loading line while it calculates', async () => {
  let answer: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise(resolve => { answer = resolve })),
  }
  const dry = { ...grid, compound: 'DRY', pressures: { cold: [25.5, 26.4, 25.2, 25.8], expectedHot: null } }
  const wrapper = mount(Panel, { props: { engineer: { grid: dry } as never, api: api as never } })
  await flushPromises()
  expect(wrapper.text()).toContain('calcolando')
  expect(wrapper.find('.box__veil .box__spin').exists()).toBe(true)
  // PIP-789 (owner 10/12): only the formula's pressures - the logger's remembered 25,5 is never shown meanwhile
  expect(wrapper.text()).not.toContain('25,5')
  answer({ ok: true, advice: null, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })
  await flushPromises()
  expect(wrapper.text()).not.toContain('Calcolo')
  expect(wrapper.text()).toContain('25,4')
  expect(wrapper.text()).not.toContain('25,5')
})

it('Codex 29/11: an older answer never overwrites the newer one; the apply sends the pressures shown', async () => {
  const answers: Array<(v: unknown) => void> = []
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise(resolve => { answers.push(resolve) })),
    engineerApplyGrid: vi.fn(async () => ({ ok: true, pressures: { ok: true }, fuel: { ok: true } })),
  }
  const dry = { ...grid, id: 'dry', compound: 'DRY', pressures: { cold: [25, 25, 25, 25], expectedHot: null } }
  const wrapper = mount(Panel, { props: { engineer: { grid: dry } as never, api: api as never } })
  await flushPromises()
  await wrapper.setProps({ engineer: { grid: { ...grid, id: 'wet', pressures: { cold: [28, 28, 28, 28], expectedHot: null } } } as never })
  await flushPromises()
  answers[1]!({ ok: true, box: { gridKeep: { cold: [29, 29, 29, 29], expectedHot: null, source: 'simulation' } } })    // newer: wet
  await flushPromises()
  answers[0]!({ ok: true, box: { gridKeep: { cold: [25.4, 25.4, 25.4, 25.4], expectedHot: null, source: 'simulation' } } })   // late dry
  await flushPromises()
  expect(wrapper.text()).toContain('29,0')
  expect(wrapper.text()).not.toContain('25,4')
  await wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  // (no ducts known and no system target: the ducts stay - "I tuoi" - with the pressures shown)
  expect(api.engineerApplyGrid).toHaveBeenCalledWith({ proposalId: 'wet', cold: [29, 29, 29, 29], keepDucts: true, seenCompound: 'WET', seenNotRace: false, seenStartL: null })
})

it('explains an unavailable automatic opening and still offers the fitted ducts', async () => {
  const reason = 'Nessuna apertura consigliabile entro 810 °C.'
  const axle = { duct: 3, reason: 'peak-target', brake_mean: 500, core: 60 }
  const pressures = { cold: [26, 26, 26, 26], source: 'simulation' }
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 3 } })),
    engineerDucts: vi.fn().mockResolvedValueOnce({ ok: true, advice: { front: axle, rear: axle }, box: { grid: pressures, gridKeep: pressures } })
      .mockResolvedValue({ ok: false, reason, box: { grid: null, gridKeep: pressures } }),
  }
  const wrapper = mount(Panel, { props: { engineer: { grid } as never, api: api as never } })
  await flushPromises()
  await wrapper.setProps({ engineer: { grid: { ...grid, id: 'g2' } } as never })
  await flushPromises()
  expect(wrapper.find('[data-overlay-wheel-action="engineer-ducts-box"]').exists()).toBe(false)
  expect(wrapper.get('[data-overlay-wheel-action="engineer-grid-apply"]').attributes('disabled')).toBeUndefined()
  expect(wrapper.text()).not.toContain(reason)
  expect(wrapper.text()).toContain('26,0')
  wrapper.unmount()
})

it('refreshes the ducts on the car after the grid apply', async () => {
  let onCar = { front: 4, rear: 4 }
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: onCar, pads: { front: 1, rear: 1 } })),
    engineerApplyGrid: vi.fn(async () => { onCar = { front: 3, rear: 3 }; return { ok: true, ducts: { ok: true, after: onCar }, pressures: { ok: true }, fuel: { ok: false, reason: 'x' } } }),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
  }
  const wrapper = mount(Panel, { props: { engineer: { grid } as never, api } })
  await flushPromises()
  expect(wrapper.text()).not.toContain('I tuoi · 4/4')
  await wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  expect(wrapper.text()).not.toContain('I tuoi · 3/3')
})

it('iniziativa 29/11: the stop is what the driver keeps; required parts stay on', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'repair', compound: 'DRY', tyres: true, tyresRequired: true, tyresMandatory: true,
    pressures: { cold: [25, 26, 25, 26], expectedHot: null }, fuelAddL: 12, repair: true, rientra: false, optionalTyreExtraS: null }
  const wrapper = mount(Panel, { props: { engineer: { stop } as never, api: api as never } })
  await flushPromises()
  await wrapper.find('[data-overlay-wheel-action="engineer-part-tyres"]').trigger('click')      // required: stays on
  await wrapper.find('[data-overlay-wheel-action="engineer-part-fuel"]').trigger('click')       // driver: no fuel
  await wrapper.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledWith(expect.objectContaining({ proposalId: 's1', parts: { tyres: true, fuel: false, repair: true } }))
  expect(wrapper.text()).toContain('Sosta impostata')
})
it('user 29/11: "Condotti: miei" shows and sends the pressures for the driver\'s own ducts', async () => {
  localStorage.removeItem('acc.box.keepDucts')
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 2, rear: 2 }, ductsSource: 'memoria', pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: true, advice: { front: { duct: 3, reason: 'x', brake_mean: 500, core: 80 }, rear: { duct: 4, reason: 'x', brake_mean: 450, core: 82 } },
      box: { grid: { cold: [25.4, 26.2, 25.0, 25.6], source: 'simulation' }, gridKeep: { cold: [25.9, 26.7, 25.3, 25.9], source: 'simulation' } } })),
    engineerApplyGrid: vi.fn(async () => ({ ok: true })),
  }
  const dry = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: 40, stops: 0 }
  const wrapper = mount(Panel, { props: { engineer: { grid: dry } as never, api: api as never } })
  await flushPromises()
  // user 01/12 evening: his own ducts (known, with their pressures) start chosen
  expect(wrapper.text()).toContain('25,9')
  expect(wrapper.text()).not.toContain('25,4')
  expect(wrapper.text()).not.toContain('I tuoi · 2/2')
  expect(wrapper.text()).toContain('25,9')
  await wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyGrid).toHaveBeenCalledWith({ proposalId: 'g1', cold: [25.9, 26.7, 25.3, 25.9], keepDucts: true, seenCompound: 'DRY', seenNotRace: false, seenStartL: 40 })
  localStorage.removeItem('acc.box.keepDucts')
})
it('user 29/11: required parts say "obbligatorio" and look different; no driver item in Box', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: true, tyresMandatory: true,
    pressures: { cold: [25, 26, 25, 26], expectedHot: null }, fuelAddL: 12, repair: false, rientra: false, optionalTyreExtraS: null }
  const wrapper = mount(Panel, { props: { engineer: { stop, driverSwapRequired: true } as never, api: api as never } })
  await flushPromises()
  const tyres = wrapper.find('[data-overlay-wheel-action="engineer-part-tyres"]')
  expect(tyres.classes()).toContain('locked')
  expect(tyres.text()).toContain('obbligatorio')
  expect(wrapper.find('[data-overlay-wheel-action="engineer-part-fuel"]').text()).not.toContain('obbligatorio')
  expect(wrapper.find('[data-overlay-wheel-action="engineer-part-swap"]').exists()).toBe(false)
  expect(wrapper.text()).not.toContain('Pilota')
})
it('Codex 29/11: a recalculated proposal keeps the items the driver switched off', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'repair', compound: 'DRY', tyres: false, tyresRequired: false,
    pressures: null, fuelAddL: 8, repair: true, rientra: false, optionalTyreExtraS: null }
  const wrapper = mount(Panel, { props: { engineer: { stop } as never, api: api as never } })
  await flushPromises()
  await wrapper.find('[data-overlay-wheel-action="engineer-part-repair"]').trigger('click')      // no repair
  await wrapper.setProps({ engineer: { stop: { ...stop, id: 's2', fuelAddL: 9 } } as never })     // new numbers
  await flushPromises()
  await wrapper.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledWith(expect.objectContaining({ proposalId: 's2', parts: expect.objectContaining({ repair: false, fuel: true }) }))
})

it('user 01/12 evening (meteo ×48): refreshed every 5 s, a change is said before the click, the setup on the car too', async () => {
  vi.useFakeTimers()
  try {
    let cold = [25.4, 26.2, 25.0, 25.6]
    let onCar = { front: 4, rear: 4 }
    const api = {
      engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: onCar, pads: null })),
      engineerDucts: vi.fn(async () => ({ ok: true, advice: null, box: { gridKeep: { cold: [...cold], expectedHot: null, source: 'simulation' } } })),
    }
    const dry = { ...grid, compound: 'DRY', pressures: { cold: [25, 25, 25, 25], expectedHot: null } }
    const wrapper = mount(Panel, { props: { engineer: { grid: dry } as never, api: api as never } })
    await flushPromises()
    expect(wrapper.text()).toContain('25,4')
    expect(wrapper.text()).not.toContain('Valori aggiornati')
    cold = [24.8, 25.6, 24.4, 25.0]
    onCar = { front: 2, rear: 3 }
    await vi.advanceTimersByTimeAsync(5_000)
    await flushPromises()
    expect(wrapper.text()).toContain('24,8')
    expect(wrapper.text()).not.toContain('Valori aggiornati')   // user 01/12: the values follow, nothing said
    expect(wrapper.text()).not.toContain('I tuoi · 2/3')
  } finally {
    vi.useRealTimers()
  }
})

it('user 01/12 evening: the pop-up shows only Sara\'s stop with Conferma / No; No declines and closes, Conferma applies and closes', async () => {
  vi.useFakeTimers()
  try {
    const api = {
      engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
      engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
      engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
      engineerDeclineStop: vi.fn(async () => ({ ok: true })),
    }
    const stop = { id: 's1', status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: true,
      pressures: { cold: [21, 21, 21, 21], expectedHot: null }, fuelAddL: 12, repair: false, rientra: true, optionalTyreExtraS: null }
    const g = { ...grid, id: 'g1' }
    const pop = mount(Panel, { props: { engineer: { grid: g, stop } as never, api: api as never, popup: true } })
    await flushPromises()
    expect(pop.text()).toContain('Sosta proposta')
    expect(pop.text()).not.toContain('Partenza')
    expect(pop.find('[data-overlay-wheel-action="engineer-stop-confirm"]').text()).toBe('Applica')
    await pop.find('[data-overlay-wheel-action="engineer-stop-decline"]').trigger('click')
    await flushPromises()
    expect(api.engineerDeclineStop).toHaveBeenCalledOnce()
    expect(api.engineerApplyStop).not.toHaveBeenCalled()
    expect(pop.emitted('done')).toHaveLength(1)
    const yes = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
    await flushPromises()
    await yes.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
    await flushPromises()
    expect(api.engineerApplyStop).toHaveBeenCalledOnce()
    expect(yes.text()).toContain('Sosta impostata')
    await vi.advanceTimersByTimeAsync(1500)
    expect(yes.emitted('done')).toHaveLength(1)
    // the normal Box screen keeps "Imposta", no "No"
    const normal = mount(Panel, { props: { engineer: { stop } as never, api: api as never } })
    await flushPromises()
    expect(normal.find('[data-overlay-wheel-action="engineer-stop-confirm"]').text()).toBe('Imposta')
    // user 01/12: Rifiuta on the Box screen too - Sara stops talking about it, the screen stays
    await normal.find('[data-overlay-wheel-action="engineer-stop-decline"]').trigger('click')
    await flushPromises()
    expect(api.engineerDeclineStop).toHaveBeenCalledTimes(2)
    expect(normal.emitted('done')).toBeUndefined()
    expect(normal.text()).toContain('Sosta rifiutata')
  } finally {
    vi.useRealTimers()
  }
})

it('user 01/12 evening: the race line - stops, window, minutes; moving the first stop changes the start litres sent', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
    engineerApplyGrid: vi.fn(async () => ({ ok: true })),
  }
  const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: 50, stops: 1,
    fuelSplit: { startLaps: 20, needL: 120 },
    timeline: { raceMin: 60, windowMin: [20, 50], stopMin: [30], fuelPerMinL: 1.5, formationL: 2, tankL: 120 } }
  const wrapper = mount(Panel, { props: { engineer: { grid: g, rulesFromGame: true } as never, api: api as never } })
  await flushPromises()
  expect(wrapper.text()).toContain('30 min')
  expect(wrapper.text()).toContain('60 min')
  expect(wrapper.text()).toContain('Pit 1')
  expect(wrapper.find('.box__window').attributes('style')).toContain('left: 33.3')
  expect(wrapper.find('.box__window--late').attributes('style')).toContain('left: 80%')   // owner 12/12: 48-50 dashed
  expect(wrapper.text()).toContain('50 L')
  await wrapper.find('[data-overlay-wheel-action="engineer-stop-later-1"]').trigger('click')
  expect(wrapper.text()).toContain('31 min')
  expect(wrapper.text()).toContain('49 L')                        // ceil(2 + 31 x 1.5) = 49
  for (let i = 0; i < 30; i++) await wrapper.find('[data-overlay-wheel-action="engineer-stop-later-1"]').trigger('click')
  expect(wrapper.text()).toContain('48 min')                        // never past the window: one lap (2 min) before it closes (owner 12/12)
  await wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyGrid).toHaveBeenCalledWith(expect.objectContaining({ proposalId: 'g1', startFuelL: 74, planStopsMin: [48] }))
  await wrapper.find('[data-overlay-wheel-action="engineer-stop-reset"]').trigger('click')
  expect(wrapper.text()).toContain('30 min')
  expect(wrapper.text()).toContain('50 L')
})

it('the grid has no duct switch even when fitted and suggested ducts match', async () => {
  localStorage.removeItem('acc.box.keepDucts')
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, ductsSource: 'memoria', pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: true, advice: { front: { duct: 3, reason: 'x', brake_mean: 500, core: 80 }, rear: { duct: 2, reason: 'x', brake_mean: 450, core: 82 } },
      box: { grid: { cold: [25.4, 26.2, 25.0, 25.6], source: 'simulation' }, gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], source: 'simulation' } } })),
  }
  const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: 40, stops: 0 }
  const wrapper = mount(Panel, { props: { engineer: { grid: g } as never, api: api as never } })
  await flushPromises()
  // Both wheel navigation actions are absent.
  expect(wrapper.find('[data-overlay-wheel-action="engineer-ducts-mine"]').exists()).toBe(false)
  expect(wrapper.find('[data-overlay-wheel-action="engineer-ducts-box"]').exists()).toBe(false)
  expect(wrapper.find('.box__facts button').exists()).toBe(false)
})

it('user 01/12 evening: a stop row is green with a check when done; no repair line without damage', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const stop = { id: 's1', status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: false,
    pressures: null, fuelAddL: 21, repair: false, rientra: true, optionalTyreExtraS: null }
  const wrapper = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  const tyres = wrapper.find('[data-overlay-wheel-action="engineer-part-tyres"]')
  expect(tyres.classes()).toContain('on')
  expect(tyres.text()).toContain('Bagnato')
  expect(wrapper.find('[data-overlay-wheel-action="engineer-part-fuel"]').text()).toContain('+21 L')
  expect(wrapper.find('[data-overlay-wheel-action="engineer-part-repair"]').exists()).toBe(false)
  // night 07/12 (owner 06/12 "nothing moves", newer than 01/12): the repair line stays, "No", not pressable
  expect(wrapper.findAll('.box__tile')[2]!.text()).toContain('No')
  expect(wrapper.find('[data-overlay-wheel-action="engineer-stop-decline"]').text()).toBe('Rifiuta')
  expect(wrapper.text()).not.toContain('30 s')
})

it('night 06/12: in the pop-up the "Calcolo…" line keeps its place once calculated (Applica must not jump under a click)', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: false, tyresRequired: false,
    pressures: null, fuelAddL: 11, repair: false, rientra: false, optionalTyreExtraS: null }
  const pop = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  // PIP-786: the calculation is a veil over the content (nothing in the layout), the notes have their fixed slot
  expect(pop.find('.box__veil').exists()).toBe(false)                // calculated: no veil ...
  expect(pop.find('.box__message').exists()).toBe(true)              // ... and the message slot keeps Applica in place
  const full = mount(Panel, { props: { engineer: { stop } as never, api: api as never } })
  await flushPromises()
  expect(full.find('.box__message').exists()).toBe(true)
})

it('review 01/12 late: no system target (weather unknown) - Consigliati shows why and cannot be chosen, Imposta still works', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 0, rear: 0 }, ductsSource: 'memoria', pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, reason: 'Condizioni della pista non ancora lette: condotti non calcolati.',
      box: { grid: { cold: [26, 26, 26, 26], source: 'simulation' }, gridKeep: { cold: [26, 26, 26, 26], source: 'simulation' } } })),
    engineerApplyGrid: vi.fn(async () => ({ ok: true })),
  }
  const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: 40, stops: 0 }
  const wrapper = mount(Panel, { props: { engineer: { grid: g, weatherSource: 'ultima lettura' } as never, api: api as never } })
  await flushPromises()
  const box = wrapper.find('[data-overlay-wheel-action="engineer-ducts-box"]')
  expect(box.exists()).toBe(false)
  expect(wrapper.text()).not.toContain('Consigliati: Condizioni della pista non ancora lette')
  expect(wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').attributes('disabled')).toBeUndefined()
  await wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyGrid).toHaveBeenCalledWith(expect.objectContaining({ keepDucts: true, cold: [26, 26, 26, 26] }))
})

describe('review 01/12 late (Codex + Opus): the plan on the Box line', () => {
  const api = () => ({
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
    engineerApplyGrid: vi.fn(async () => ({ ok: true })),
  })
  const tl = { raceMin: 90, windowMin: [20, 80], stopMin: [30, 60], fuelPerMinL: 1.5, formationL: 2, tankL: 120 }
  const g = (over = {}) => ({ id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null },
    fuelStartL: 50, stops: 2, fuelSplit: { startLaps: 20, needL: 120 }, timeline: tl, ...over })
  it('moving only P2 keeps the start litres; the plan sent is the stops on screen', async () => {
    const a = api()
    const w = mount(Panel, { props: { engineer: { grid: g(), rulesFromGame: true, raceId: 'r1' } as never, api: a as never } })
    await flushPromises()
    await w.find('[data-stop-pick="2"]').trigger('click')     // P2 (PIP-786: its box)
    await w.find('[data-overlay-wheel-action="engineer-stop-later-2"]').trigger('click')
    expect(w.text()).toContain('61 min')
    expect(w.text()).toContain('50 L')
    await w.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
    await flushPromises()
    const sent = a.engineerApplyGrid.mock.calls[0]![0] as Record<string, unknown>
    expect(sent.planStopsMin).toEqual([30, 61])
    expect(sent.startFuelL).toBeUndefined()
  })
  it('owner 06/12: refuelling allowed but Box carries the whole race - a moved P1 still takes the start litres', async () => {
    for (const [canSplit, litres] of [[true, 2 + 29 * 1.5], [false, undefined]] as const) {
      const a = api()
      const grid = g({ fuelSplit: null, fuelCanSplit: canSplit, fuelStartL: 55 })
      const w = mount(Panel, { props: { engineer: { grid, rulesFromGame: true, raceId: 'r1' } as never, api: a as never } })
      await flushPromises()
      await w.find('[data-overlay-wheel-action="engineer-stop-earlier-1"]').trigger('click')     // P1 30' -> 29'
      await w.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
      await flushPromises()
      const sent = a.engineerApplyGrid.mock.calls[0]![0] as Record<string, unknown>
      expect(sent.planStopsMin).toEqual([29, 60])
      expect(sent.startFuelL).toBe(litres === undefined ? undefined : Math.ceil(litres))
    }
  })
  it('the draft survives a recalculation of the same race; a new race (Riavvia) clears it', async () => {
    const w = mount(Panel, { props: { engineer: { grid: g(), rulesFromGame: true, raceId: 'r1' } as never, api: api() as never } })
    await flushPromises()
    await w.find('[data-overlay-wheel-action="engineer-stop-later-1"]').trigger('click')
    await w.setProps({ engineer: { grid: g({ id: 'g2' }), rulesFromGame: true, raceId: 'r1' } as never })
    await flushPromises()
    expect(w.text()).toContain('31 min')
    await w.setProps({ engineer: { grid: g({ id: 'g3' }), rulesFromGame: true, raceId: 'r2' } as never })
    await flushPromises()
    expect(w.text()).toContain('30 min')
    expect(w.text()).not.toContain('31 min')
  })
  it('after the driver\'s plan is applied, "torna alle soste consigliate" goes back to Box\'s own and its litres', async () => {
    const a = api()
    const mine = g({ fuelStartL: 47, timeline: { ...tl, stopMin: [29, 60], boxStopMin: [30, 60], boxStartL: 50 } })
    const w = mount(Panel, { props: { engineer: { grid: mine, rulesFromGame: true, raceId: 'r1' } as never, api: a as never } })
    await flushPromises()
    expect(w.text()).toContain('47 L')
    await w.find('[data-overlay-wheel-action="engineer-stop-reset"]').trigger('click')
    expect(w.text()).toContain('30 min')
    expect(w.text()).toContain('50 L')
    await w.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
    await flushPromises()
    const sent = a.engineerApplyGrid.mock.calls[0]![0] as Record<string, unknown>
    expect(sent.planStopsMin).toEqual([30, 60]) // Imposta accepts the displayed default too
    expect(sent.startFuelL).toBe(50)
  })
})

describe('review 01/12 late: the stop screen', () => {
  const api = (decline: unknown = { ok: true }) => ({
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
    engineerDeclineStop: vi.fn(async () => decline),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  })
  const stop = { id: 's1', status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: true, tyresMandatory: false,
    fuelMandatory: false, repairAvailable: true, pressures: null, fuelAddL: 12, repair: false, rientra: true, optionalTyreExtraS: null }
  it('a weather stop is not "obbligatorio"; damage can be repaired even when Box does not advise it', async () => {
    const w = mount(Panel, { props: { engineer: { stop } as never, api: api() as never } })
    await flushPromises()
    expect(w.text()).not.toContain('obbligatorio')
    const repair = w.find('[data-overlay-wheel-action="engineer-part-repair"]')
    expect(repair.classes()).not.toContain('on')
    await repair.trigger('click')
    expect(repair.classes()).toContain('on')
    await w.find('[data-overlay-wheel-action="engineer-part-tyres"]').trigger('click')
    expect(w.find('[data-overlay-wheel-action="engineer-part-tyres"]').classes()).not.toContain('on')
  })
  it('Rifiuta sends the stop shown and says when it was not recorded', async () => {
    const a = api({ ok: false, reason: 'La sosta proposta è cambiata: guarda quella nuova.' })
    const w = mount(Panel, { props: { engineer: { stop } as never, api: a as never, popup: true } })
    await flushPromises()
    await w.find('[data-overlay-wheel-action="engineer-stop-decline"]').trigger('click')
    await flushPromises()
    expect(a.engineerDeclineStop).toHaveBeenCalledWith({ proposalId: 's1' })
    expect(w.emitted('done')).toBeUndefined()
    expect(w.text()).toContain('La sosta proposta è cambiata')
  })
})

it('Codex round 2: a slow advice is not cancelled by the next refresh; Imposta sends the ducts target shown', async () => {
  vi.useFakeTimers()
  try {
    let calls = 0
    const advice = { front: { duct: 3, reason: 'x', brake_mean: 500, core: 80 }, rear: { duct: 4, reason: 'x', brake_mean: 450, core: 82 } }
    const api = {
      engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
      engineerDucts: vi.fn(() => { calls++; return new Promise(resolve => setTimeout(() => resolve({ ok: true, advice,
        box: { grid: { cold: [25.4, 26.2, 25.0, 25.6], source: 'simulation' }, gridKeep: { cold: [26, 26, 26, 26], source: 'simulation' } } }), 6_000)) }),
      engineerApplyGrid: vi.fn(async () => ({ ok: true })),
    }
    const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: 40, stops: 0 }
    const w = mount(Panel, { props: { engineer: { grid: g } as never, api: api as never } })
    await vi.advanceTimersByTimeAsync(5_000)                       // a refresh while the first call still runs
    await vi.advanceTimersByTimeAsync(1_500)
    await flushPromises()
    expect(calls).toBe(1)
    expect(w.text()).not.toContain('Consigliati · 3/4')
    await w.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
    await flushPromises()
    expect(api.engineerApplyGrid).toHaveBeenCalledWith(expect.objectContaining({ keepDucts: true, cold: [26, 26, 26, 26] }))
  } finally {
    vi.useRealTimers()
  }
})


it('live 01/12 + review: Imposta stays selectable (busy, never disabled) until Box\'s pressures arrive, then applies them', async () => {
  let answer: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise(resolve => { answer = resolve })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: true, tyresMandatory: true,
    fuelMandatory: false, repairAvailable: false, pressures: { cold: [27.9, 28.3, 27.4, 27.7], expectedHot: null }, fuelAddL: 27,
    repair: false, rientra: true, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  const confirm = () => w.find('[data-overlay-wheel-action="engineer-stop-confirm"]')
  expect(confirm().attributes('disabled')).toBeUndefined()
  // decision 10 (owner 17/12, supersedes the press kept waiting of 07/12): a press while "Calcolo…" does nothing - the
  // command arrives once the spinner is over and the buttons show (the selection stays on the button)
  await confirm().trigger('click')
  await flushPromises()
  expect(confirm().attributes('aria-busy')).toBeUndefined()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()
  answer({ ok: false, box: { stop: { cold: [27.8, 28.2, 27.3, 27.6], source: 'simulation' } } })
  await flushPromises()
  expect(api.engineerApplyStop).not.toHaveBeenCalled()            // nothing written by itself after the spinner
  expect(w.text()).toContain('Pressioni 27,8 · 28,2 · 27,3 · 27,6')
  await confirm().trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledWith(expect.objectContaining({ proposalId: 's1', cold: [27.8, 28.2, 27.3, 27.6],
    seen: { compound: 'WET', tyres: true, repair: false, fuelAddL: 27, reason: 'compound' } }))   // (Sol P1.1: the reason seen)
})

it('review: pressures held by the MFD minimum are said', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { stop: { cold: [21.4, 20.4, 20.4, 20.4], source: 'simulation' } } })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: true, tyresMandatory: false,
    fuelMandatory: false, repairAvailable: false, pressures: null, fuelAddL: 27, repair: false, rientra: true, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  expect(w.text()).toContain('al minimo dell')
})

it('weather sweep 01/12: a mandatory stop with nothing to change says the driver only has to stop', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: false, tyresRequired: false, tyresMandatory: false,
    fuelMandatory: false, repairAvailable: false, stopOnly: true, pressures: null, fuelAddL: 0, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  expect(w.text()).toContain('Solo sosta: niente da cambiare')
})

it('end-of-day review 01/12: a tyre-only stop with unknown litres sends no fuel; a stop_only stop can be set (clears the MFD)', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { stop: { cold: [28, 28, 28, 28], source: 'simulation' } } })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const wet = { id: 's1', status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: true, tyresMandatory: false,
    fuelMandatory: false, repairAvailable: false, pressures: null, fuelAddL: null, repair: false, rientra: true, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop: wet } as never, api: api as never, popup: true } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledWith(expect.objectContaining({ parts: { tyres: true, fuel: false, repair: false } }))
  const only = { ...wet, id: 's2', reason: 'mandatory', compound: 'DRY', tyres: false, tyresRequired: false, fuelAddL: 0, rientra: false, stopOnly: true }
  const w2 = mount(Panel, { props: { engineer: { stop: only } as never, api: api as never, popup: true } })
  await flushPromises()
  expect(w2.text()).toContain('Solo sosta: niente da cambiare')
  expect(w2.find('[data-overlay-wheel-action="engineer-stop-confirm"]').attributes('disabled')).toBeUndefined()
})

it('Codex review 02/12: a required refuel with the litres unknown says so and leaves no dead Imposta', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: false, tyresRequired: false, tyresMandatory: false,
    fuelMandatory: true, repairAvailable: false, stopOnly: false, pressures: null, fuelAddL: null, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  expect(w.text()).toContain('litri a mano nell')
  expect(w.text()).not.toContain('Solo sosta: niente da cambiare')
  expect(w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').exists()).toBe(false)
  expect(w.find('[data-overlay-wheel-action="engineer-stop-decline"]').exists()).toBe(true)
})

it('Codex round 2 02/12: tyres to change and a required refuel with unknown litres - no Imposta (the whole order would be refused)', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { stop: { cold: [26, 26, 26, 26], source: 'memory' } } })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: true, tyresMandatory: true,
    fuelMandatory: true, repairAvailable: false, stopOnly: false, pressures: null, fuelAddL: null, repair: false, rientra: false, optionalTyreExtraS: null }
  const w = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  expect(w.text()).toContain('litri a mano nell')
  expect(w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').exists()).toBe(false)
})


it('owner 04/12: once the stop is set up the panel shows "Sosta impostata" read-only, with what the game accepted', async () => {
  const stop = { id: 's1', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: true, tyresMandatory: true,
    fuelMandatory: true, repairAvailable: true, pressures: null, fuelAddL: 3, repair: true, repairWhy: 'pace',
    repairLossSPerLap: null, repairS: 19.6, rientra: false, optionalTyreExtraS: null }
  const applied = { tyres: true, compound: 'DRY', fuelL: 3, repair: true }
  const set = mount(Panel, { props: { engineer: { stop, stopSet: true, applied, raceStarted: true } as never, api: {} } })
  await flushPromises()
  expect(set.text()).toContain('Sosta impostata')
  expect(set.text()).toContain('Asciutto')
  expect(set.text()).toContain('+3 L')
  expect(set.text()).toContain('20 s')
  expect(set.find('[data-overlay-wheel-action="engineer-stop-confirm"]').exists()).toBe(false)
  expect(set.find('[data-overlay-wheel-action="engineer-stop-decline"]').exists()).toBe(false)
  const open = mount(Panel, { props: { engineer: { stop, stopSet: false, applied, raceStarted: true } as never, api: {} } })
  await flushPromises()
  expect(open.text()).not.toContain('Sosta impostata')
  expect(open.find('[data-overlay-wheel-action="engineer-stop-decline"]').exists()).toBe(true)
})

it('owner 05/12: the pop-up says "Calcolo…" on its button until the stop is calculated, then asks once for "ecco la sosta"', async () => {
  let answer: (v: unknown) => void = () => undefined
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(() => new Promise(resolve => { answer = resolve })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
    engineerStopShown: vi.fn(async () => ({ ok: true })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: true,
    pressures: { cold: [21, 21, 21, 21], expectedHot: null }, fuelAddL: 12, repair: false, rientra: true, optionalTyreExtraS: null }
  const pop = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  const button = () => pop.find('[data-overlay-wheel-action="engineer-stop-confirm"]')
  expect(button().text()).toBe('Calcolo…')
  expect(api.engineerStopShown).not.toHaveBeenCalled()
  // (live 07/12: a press during "Calcolo…" now waits and writes - boxPanelFeedback.test.ts; not pressed here)
  answer({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })
  await flushPromises()
  expect(button().text()).toBe('Applica')
  expect(api.engineerStopShown).toHaveBeenCalledExactlyOnceWith({ proposalId: 's1' })
  // the Box screen opened by the driver (not by Sara's question) never asks for it
  const normal = mount(Panel, { props: { engineer: { stop } as never, api: { ...api, engineerDucts: vi.fn(async () => ({ ok: false, box: { stop: { cold: [25, 26, 25, 26] } } })) } as never } })
  await flushPromises()
  expect(api.engineerStopShown).toHaveBeenCalledOnce()
  normal.unmount()
})

it('Codex 05/12: a refused "ecco la sosta" (the litres moved) is asked again for the new stop; never with Apply hidden', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' }, stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
    engineerStopShown: vi.fn(async ({ proposalId }: { proposalId: string }) => ({ ok: proposalId === 's2' })),
  }
  const base = { status: 'ready', reason: 'compound', compound: 'WET', tyres: true, tyresRequired: true,
    pressures: { cold: [21, 21, 21, 21], expectedHot: null }, fuelAddL: 12, repair: false, rientra: true, optionalTyreExtraS: null }
  const pop = mount(Panel, { props: { engineer: { stop: { ...base, id: 's1' } } as never, api: api as never, popup: true } })
  await flushPromises()
  await pop.setProps({ engineer: { stop: { ...base, id: 's2', fuelAddL: 13 } } as never })
  await flushPromises()
  expect(api.engineerStopShown.mock.calls.map(c => c[0].proposalId)).toEqual(['s1', 's2'])
  const hidden = { engineerSetupKnown: api.engineerSetupKnown, engineerDucts: api.engineerDucts, engineerStopShown: vi.fn(async () => ({ ok: true })) }
  mount(Panel, { props: { engineer: { stop: { ...base, id: 's3', fuelMandatory: true, fuelAddL: null } } as never, api: hidden as never, popup: true } })
  await flushPromises()
  expect(hidden.engineerStopShown).not.toHaveBeenCalled()
})

it('owner 06/12: stops a lap apart - tick, minute and "PIT n" in one column, never on top of each other', async () => {
  let report: (w: number) => void = () => {}
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: (e: Array<{ contentRect: { width: number } }>) => void) { report = w => cb([{ contentRect: { width: w } }]) }
    observe() {}
    disconnect() {}
  })
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const tl = { raceMin: 30, windowMin: [5, 27], stopMin: [22, 23, 25], fuelPerMinL: 1.5, formationL: 2, tankL: 120 }
  const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, stops: 3, timeline: tl }
  const w = mount(Panel, { props: { engineer: { grid: g, rulesFromGame: true, raceId: 'r1' } as never, api: api as never } })
  await flushPromises()
  report(400)                                                     // the line is 400 px wide (window shown again)
  await flushPromises()
  const left = (sel: string) => w.findAll(sel).map(e => parseFloat((e.attributes('style') ?? '').replace(/.*left:\s*/, '')))
  // PIP-786 (owner 06/12, Fable): the ticks stay at their real minute, the stops are equal boxes under the bar
  const ticks = left('.box__tick')
  expect(ticks[0]).toBeCloseTo(22 / 30 * 100, 5)
  expect(ticks[2]).toBeCloseTo(25 / 30 * 100, 5)                  // the third stop at 25' - inside the window (5'-27')
  expect(ticks[2]!).toBeLessThan(27 / 30 * 100)
  expect(w.findAll('.box__chip').map(c => c.text())).toEqual(['Pit 1 · 22 min', 'Pit 2 · 23 min', 'Pit 3 · 25 min'])
  await w.find('[data-stop-pick="3"]').trigger('click')
  expect(w.findAll('.box__chip')[2]!.classes()).toContain('on')
  expect(w.findAll('.box__tick')[2]!.classes()).toContain('box__tick--picked')
  vi.unstubAllGlobals()
})

it('owner 06/12, decision 13: in qualifying the fuel row replaces the timeline and Imposta sends the litres shown', async () => {
  const { resetFuelChoiceForTests } = await import('~/services/overlay/boxFuelChoice')
  resetFuelChoiceForTests()
  const KEY = '["monza","ferrari","s",1,0]'
  const engineerFuelChoice = vi.fn(async (o: { mode: string, minutes: number }) => o.mode === 'auto'
    ? { ok: true, sessionUsable: true, litres: 42, needed: 42, capped: false, coveredMin: 28, contextKey: KEY }
    : { ok: true, sessionUsable: true, litres: 8 + o.minutes, needed: 8 + o.minutes, capped: false, contextKey: KEY })
  const engineerApplyGrid = vi.fn(async () => ({ ok: true, pressures: { ok: true }, fuel: { ok: true, litres: 19, reason: 'Benzina 30 → 19 L.' } }))
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [26, 26, 26, 26], source: 'simulation' } } })),
    engineerFuelChoice, engineerApplyGrid }
  const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null },
    fuelStartL: null, fuelNotRace: true, timeline: null, stops: null }
  const w = mount(Panel, { props: { engineer: { grid: g, raceId: null } as never, api: api as never } })
  await flushPromises()
  expect(w.find('.box__soste').exists()).toBe(false)
  expect(w.find('[data-overlay-wheel-action="engineer-fuel-session"]').classes()).toContain('on')   // Intera sessione
  await w.find('[data-overlay-wheel-action="engineer-fuel-more"]').trigger('click')            // Minuti 11 -> 19 L
  await flushPromises()
  expect(w.find('[data-test="fuel-minutes"]').text()).toBe('11 min')
  await w.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  expect(engineerApplyGrid).toHaveBeenCalledWith(expect.objectContaining({
    fuelChoice: expect.objectContaining({ mode: 'minutes', minutes: 11, litres: 19, capped: false, contextKey: KEY }) }))
  expect(w.find('.box__veil--ok').text()).toContain('Impostato')                           // PIP-786 (Fable): the answer in the veil
  w.unmount()
  const again = mount(Panel, { props: { engineer: { grid: g, raceId: null } as never, api: api as never } })
  await flushPromises()
  expect(again.find('[data-test="fuel-minutes"]').text()).toBe('11 min')                                        // last choice remembered
  again.unmount()
})

it('Astra 06/12: a choice remembered in another session does not carry over (back to Sessione)', async () => {
  const { rememberFuelChoice } = await import('~/services/overlay/boxFuelChoice')
  rememberFuelChoice('["monza","ferrari","old",1,0]', { mode: 'minutes', minutes: 30 })
  const KEY = '["monza","ferrari","new",1,0]'
  const engineerFuelChoice = vi.fn(async (o: { mode: string, minutes: number }) => o.mode === 'auto'
    ? { ok: true, sessionUsable: true, litres: 42, needed: 42, capped: false, coveredMin: 28, contextKey: KEY }
    : { ok: true, sessionUsable: true, litres: 50, needed: 50, capped: false, contextKey: KEY })
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [26, 26, 26, 26], source: 'simulation' } } })), engineerFuelChoice }
  const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: null, fuelNotRace: true, timeline: null, stops: null }
  const w = mount(Panel, { props: { engineer: { grid: g, raceId: null } as never, api: api as never } })
  await flushPromises()
  await flushPromises()
  expect(w.find('[data-overlay-wheel-action="engineer-fuel-session"]').classes()).toContain('on')
  w.unmount()
})

it('live 06/12 + PIP-786: a full tank says how many minutes it lasts, in the row and in the message slot', async () => {
  const { resetFuelChoiceForTests } = await import('~/services/overlay/boxFuelChoice')
  resetFuelChoiceForTests()
  const KEY = '["donington","ferrari","q",1,0]'
  const engineerFuelChoice = vi.fn(async () => ({ ok: true, sessionUsable: true, litres: 120, needed: 303, capped: true, coveredMin: 180, tankMin: 66, contextKey: KEY }))
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [26, 26, 26, 26], source: 'simulation' } } })), engineerFuelChoice }
  const g = { id: 'g1', status: 'ready', compound: 'WET', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: null, fuelNotRace: true, timeline: null, stops: null }
  const w = mount(Panel, { props: { engineer: { grid: g, raceId: null } as never, api: api as never } })
  await flushPromises()
  expect(w.find('.box__message').text()).toContain('Pieno: basta per 66 min.')
  w.unmount()
})


it('owner 08/12: in "Sosta impostata" a row is green only for what the written stop does (Gomme · No is not)', async () => {
  // Monza MP 07/12: a repair + fuel stop without tyres showed "Gomme · No" green like the rows that do something
  const stop = { id: 's2', reason: 'repair', compound: null, tyres: false, tyresRequired: false, tyresMandatory: false,
    fuelMandatory: false, repairAvailable: true, pressures: null, fuelAddL: 22, repair: true, repairWhy: 'suspension',
    repairLossSPerLap: null, repairS: 38.4, rientra: false, optionalTyreExtraS: null }
  const rows = (applied: Record<string, unknown>) => {
    const w = mount(Panel, { props: { engineer: { stop, stopSet: true, applied, raceStarted: true } as never, api: {} } })
    return w.findAll('.box__tile').map(t => `${t.text().replace(/\s+/g, ' ')}|${t.classes().includes('on')}`)
  }
  await flushPromises()
  const repairOnly = rows({ tyres: false, compound: null, fuelL: 22, repair: true })
  expect(repairOnly[0]).toMatch(/^Gomme ?No\|false$/)
  expect(repairOnly[1]).toMatch(/\+22 L\|true$/)
  expect(repairOnly[2]).toMatch(/38 s\|true$/)
  const tyresOnly = rows({ tyres: true, compound: 'WET', fuelL: 0, repair: false })
  expect(tyresOnly[0]).toMatch(/Bagnato\|true$/)
  expect(tyresOnly[1]).toMatch(/No\|false$/)
  expect(tyresOnly[2]).toMatch(/\|false$/)
})

// Owner 11/12 (live, Monza grid): "Nessuna proposta: serve ACC in pista" for 1.4 s with ACC already on the grid, and
// "Condotti non letti." before the setup answer - a waiting text without a spinner must never show.
it('owner 11/12: ACC in a session and no proposal yet - a spinner and "leggendo il gioco", not "start ACC"', async () => {
  const live = mount(Panel, { props: { engineer: null, api: {}, gameLive: true } })
  expect(live.find('.box__quiet .box__spin').exists()).toBe(true)
  expect(live.text()).toContain('Box sta leggendo il gioco')
  expect(live.text()).not.toContain('serve ACC in pista')
  live.unmount()
  const race = mount(Panel, { props: { engineer: { grid: null, stop: null, raceStarted: true, stopWaiting: 'grip-unknown' } as never, api: {} } })
  expect(race.find('.box__quiet .box__spin').exists()).toBe(true)
  expect(race.text()).not.toContain('Nessuna sosta necessaria')
  race.unmount()
})

it('owner 11/12: pressures back before the setup answer - spinner, no "Condotti non letti."', async () => {
  let known: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(() => new Promise((resolve) => { known = resolve })),
    engineerDucts: vi.fn(async () => ({ ok: true, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })),
  }
  const wrapper = mount(Panel, { props: { engineer: { grid } as never, api: api as never } })
  await flushPromises()
  expect(wrapper.find('.box__veil .box__spin').exists()).toBe(true)
  expect(wrapper.text()).toContain('Box sta leggendo il setup')
  expect(wrapper.text()).not.toContain('Condotti non letti')
  known({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })
  await flushPromises()
  await new Promise(r => setTimeout(r, 300))
  expect(wrapper.find('.box__veil--busy').exists()).toBe(false)
  wrapper.unmount()
})

it('owner 11/12: "conditions not read yet" on entering a session - spinner and a retry every second, the reason only after 15 s', async () => {
  vi.useFakeTimers()
  let calls = 0
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    engineerDucts: vi.fn(async () => (++calls < 3
      ? { ok: false, reason: 'Condizioni della pista non ancora lette: condotti non calcolati.' }
      : { ok: true, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })),
  }
  const wrapper = mount(Panel, { props: { engineer: { grid } as never, api: api as never } })
  await flushPromises()
  expect(wrapper.find('.box__veil .box__spin').exists()).toBe(true)
  expect(wrapper.text()).not.toContain('non ancora lette')
  await vi.advanceTimersByTimeAsync(1000); await flushPromises()
  expect(wrapper.text()).not.toContain('non ancora lette')
  await vi.advanceTimersByTimeAsync(1000); await flushPromises()
  expect(calls).toBe(3)
  expect(wrapper.text()).toContain('25,4')
  wrapper.unmount()
  // never answered: after 15 s the reason is shown, without a spinner
  const never = { ...api, engineerDucts: vi.fn(async () => ({ ok: false, reason: 'Condizioni della pista non ancora lette: condotti non calcolati.' })) }
  const late = mount(Panel, { props: { engineer: { grid } as never, api: never as never } })
  await flushPromises()
  await vi.advanceTimersByTimeAsync(16_000); await flushPromises()
  expect(late.text()).toContain('non ancora lette')
  expect(late.find('.box__veil--busy').exists()).toBe(false)
  late.unmount()
  vi.useRealTimers()
})

// Codex review 11/12 of the spinner change: four ways it could still lie or keep working.
it('Codex 11/12: new proposal ids while waiting keep the same 15 s - the reason still shows', async () => {
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, reason: 'Condizioni della pista non ancora lette: condotti non calcolati.' })),
  }
  const w = mount(Panel, { props: { engineer: { grid: { ...grid, id: 'a' } } as never, api: api as never } })
  for (let i = 0; i < 4; i += 1) {
    await vi.advanceTimersByTimeAsync(4_500)
    await w.setProps({ engineer: { grid: { ...grid, id: `id${i}` } } as never })
  }
  await vi.advanceTimersByTimeAsync(1_500); await flushPromises()
  expect(w.text()).toContain('non ancora lette')
  w.unmount()
  vi.useRealTimers()
})

it('Codex 11/12: an answer arriving after the panel closed asks nothing more', async () => {
  vi.useFakeTimers()
  let answer: (v: unknown) => void = () => {}
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    engineerDucts: vi.fn(() => new Promise((resolve) => { answer = resolve })),
  }
  const w = mount(Panel, { props: { engineer: { grid } as never, api: api as never } })
  await flushPromises()
  w.unmount()
  answer({ ok: false, reason: 'x' })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(api.engineerDucts).toHaveBeenCalledTimes(1)
  vi.useRealTimers()
})

it('Codex 11/12: the setup read of the empty screen does not count for the grid that arrives after', async () => {
  let second: (v: unknown) => void = () => {}
  let calls = 0
  const api = {
    engineerSetupKnown: vi.fn(() => (++calls === 1 ? Promise.resolve({ ok: true, ducts: null, pads: null }) : new Promise((r) => { second = r }))),
    engineerDucts: vi.fn(async () => ({ ok: true, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })),
  }
  const w = mount(Panel, { props: { engineer: { grid: null, stop: null } as never, api: api as never } })
  await flushPromises()
  await w.setProps({ engineer: { grid } as never })
  await flushPromises()
  expect(w.text()).not.toContain('Condotti non letti')
  expect(w.find('.box__veil .box__spin').exists()).toBe(true)
  second({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })
  await flushPromises()
  w.unmount()
})

it('Codex 11/12: on track in practice Box has answered "nothing" - after the first 3 s no spinner', async () => {
  vi.useFakeTimers()
  const w = mount(Panel, { props: { engineer: { grid: null, stop: null, raceStarted: false } as never, api: {}, gameLive: true } })
  expect(w.find('.box__quiet .box__spin').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(3_000)
  expect(w.find('.box__quiet .box__spin').exists()).toBe(false)
  expect(w.text()).toContain('serve ACC in pista')
  w.unmount()
  vi.useRealTimers()
})

it('Codex round 2: ids changing faster than the formula answers - the reason still shows at 15 s', async () => {
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    // every answer takes 3 s: a new id each second supersedes it before it lands
    engineerDucts: vi.fn(() => new Promise((resolve) => setTimeout(() => resolve({ ok: false, reason: 'Acqua in pista non letta.' }), 3_000))),
  }
  const w = mount(Panel, { props: { engineer: { grid: { ...grid, id: 'a' } } as never, api: api as never } })
  for (let i = 0; i < 16; i += 1) {
    await vi.advanceTimersByTimeAsync(1_000)
    await w.setProps({ engineer: { grid: { ...grid, id: `n${i}` } } as never })
  }
  await flushPromises()
  expect(w.text()).toContain('Acqua in pista non letta')
  expect(w.find('.box__veil--busy').exists()).toBe(false)
  w.unmount()
  vi.useRealTimers()
})

it('Codex round 2: a tracker that never answers - "leggendo il gioco" stops after 15 s', async () => {
  vi.useFakeTimers()
  const w = mount(Panel, { props: { engineer: null, api: {}, gameLive: true } })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(w.find('.box__quiet .box__spin').exists()).toBe(true)
  await vi.advanceTimersByTimeAsync(5_000)
  expect(w.find('.box__quiet .box__spin').exists()).toBe(false)
  expect(w.text()).toContain('serve ACC in pista')
  w.unmount()
  vi.useRealTimers()
})

it('Codex round 3: setup reads slower than the 5 s refresh still lift the veil once pressures are there', async () => {
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(() => new Promise((resolve) => setTimeout(() => resolve({ ok: true, ducts: { front: 3, rear: 2 }, pads: null }), 6_000))),
    engineerDucts: vi.fn(async () => ({ ok: true, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })),
  }
  const w = mount(Panel, { props: { engineer: { grid } as never, api: api as never } })
  await vi.advanceTimersByTimeAsync(13_000); await flushPromises()
  expect(w.find('.box__veil--busy').exists()).toBe(false)
  expect(w.text()).toContain('25,4')
  w.unmount()
  vi.useRealTimers()
})

it('Codex round 3: after the deadline a reply of the old proposal never shows under the new one', async () => {
  vi.useFakeTimers()
  const replies: Array<(v: unknown) => void> = []
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    engineerDucts: vi.fn(() => new Promise((resolve) => { replies.push(resolve) })),
  }
  const w = mount(Panel, { props: { engineer: { grid: { ...grid, id: 'a' } } as never, api: api as never } })
  await vi.advanceTimersByTimeAsync(16_000)                          // deadline: the reason shows
  await vi.advanceTimersByTimeAsync(5_000)                           // a background read for A starts
  const forA = replies.length - 1
  await w.setProps({ engineer: { grid: { ...grid, id: 'b' } } as never })
  await flushPromises()
  replies[forA]!({ ok: true, box: { gridKeep: { cold: [20.1, 20.1, 20.1, 20.1], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })
  await flushPromises()
  expect(w.text()).not.toContain('20,1')
  w.unmount()
  vi.useRealTimers()
})

it('Codex round 4: a new id while a background refresh runs - the old reply never shows under it', async () => {
  vi.useFakeTimers()
  const replies: Array<(v: unknown) => void> = []
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    engineerDucts: vi.fn(() => new Promise((resolve) => { replies.push(resolve) })),
  }
  const w = mount(Panel, { props: { engineer: { grid: { ...grid, id: 'a' } } as never, api: api as never } })
  await flushPromises()
  replies[0]!({ ok: true, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })
  await flushPromises()
  await vi.advanceTimersByTimeAsync(5_000)                           // background refresh for A in flight
  const forA = replies.length - 1
  await w.setProps({ engineer: { grid: { ...grid, id: 'b' } } as never })
  await flushPromises()
  replies[forA]!({ ok: true, box: { gridKeep: { cold: [20.1, 20.1, 20.1, 20.1], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })
  await flushPromises()
  expect(w.text()).not.toContain('20,1')
  w.unmount()
  vi.useRealTimers()
})

it('Codex round 4: ids faster than the setup reads - the "reading setup" veil lifts after 15 s', async () => {
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(() => new Promise((resolve) => setTimeout(() => resolve({ ok: true, ducts: { front: 3, rear: 2 }, pads: null }), 3_000))),
    engineerDucts: vi.fn(async () => ({ ok: true, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })),
  }
  const w = mount(Panel, { props: { engineer: { grid: { ...grid, id: 'a' } } as never, api: api as never } })
  // the ids keep changing every second for the whole check: no read ever belongs to the current id
  for (let i = 0; i < 10; i += 1) { await vi.advanceTimersByTimeAsync(1_000); await w.setProps({ engineer: { grid: { ...grid, id: `k${i}` } } as never }) }
  expect(w.find('.box__veil--busy').exists()).toBe(true)
  for (let i = 10; i < 17; i += 1) { await vi.advanceTimersByTimeAsync(1_000); await w.setProps({ engineer: { grid: { ...grid, id: `k${i}` } } as never }) }
  await flushPromises()
  expect(w.find('.box__veil--busy').exists()).toBe(false)
  w.unmount()
  vi.useRealTimers()
})

it('Codex round 5: opened with no proposal, a stop arriving later still gets its own spinner and limit', async () => {
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, reason: 'Acqua in pista non letta.' })),
  }
  const w = mount(Panel, { props: { engineer: { grid: null, stop: null } as never, api: api as never } })
  await vi.advanceTimersByTimeAsync(20_000)
  await w.setProps({ engineer: { grid } as never })
  await flushPromises()
  expect(w.find('.box__veil .box__spin').exists()).toBe(true)          // a fresh wait, not the expired one
  await vi.advanceTimersByTimeAsync(16_000); await flushPromises()
  expect(w.text()).toContain('Acqua in pista non letta')
  w.unmount()
  vi.useRealTimers()
})

it('PIP-791 (owner 12/12): in the race with no stop proposed, "Sosta ora" asks Box once and waits with a spinner', async () => {
  let release: (v: { ok: boolean }) => void = () => {}
  const api = { engineerStopNow: vi.fn(() => new Promise<{ ok: boolean }>((r) => { release = r })) }
  const wrapper = mount(Panel, { props: { engineer: { raceStarted: true, stopWaiting: false } as never, api: api as never } })
  await flushPromises()
  const button = wrapper.find('[data-overlay-wheel-action="engineer-stop-now"]')
  expect(button.text()).toContain('Sosta ora')
  await button.trigger('click')
  await button.trigger('click')
  expect(api.engineerStopNow).toHaveBeenCalledTimes(1)
  expect(wrapper.find('[data-overlay-wheel-action="engineer-stop-now"] .box__spin').exists()).toBe(true)
  release({ ok: false })
  await flushPromises()
  expect(wrapper.text()).toContain('Sosta ora non riuscita')
  expect(wrapper.find('[data-overlay-wheel-action="engineer-stop-now"]').attributes('disabled')).toBeUndefined()
})

it('PIP-791: no "Sosta ora" on the grid, while waiting for the grip, or with a stop already proposed', async () => {
  const api = { engineerStopNow: vi.fn() }
  for (const engineer of [{ gridWaiting: true }, { raceStarted: true, stopWaiting: true }, { raceStarted: true, raceFinished: true }]) {
    const wrapper = mount(Panel, { props: { engineer: engineer as never, api: api as never } })
    await flushPromises()
    expect(wrapper.find('[data-overlay-wheel-action="engineer-stop-now"]').exists()).toBe(false)
  }
})

it('shows only accepted stops in a running race and switches to a real proposal', async () => {
  const active_plan = { elapsed_s: 900, left_s: 2700, window_min: [10, 50], stops: [20, 40], next_index: 0, scheduled_only: true }
  const raw = { race_started: true, active_plan, stop: { status: 'ready', compound: 'DRY', reason: 'mandatory', id: 'm' } }
  const w = mount(Panel, { props: { engineer: normalizeCompact(raw), api: {} } })
  expect(w.text()).toContain('Strategia impostata')
  expect(w.text()).toContain('45:00')
  expect(w.findAll('.box__tick')).toHaveLength(2)
  expect(w.find('.box__now').attributes('style')).toContain('25%')
  expect(w.find('[data-overlay-wheel-action="engineer-stop-now"]').exists()).toBe(true)
  await w.setProps({ engineer: normalizeCompact({ ...raw, active_plan: { ...active_plan, scheduled_only: false } }) })
  expect(w.find('.box__now').exists()).toBe(false)
  expect(w.find('[data-overlay-wheel-action="engineer-stop-confirm"]').exists()).toBe(true)
  w.unmount()
})

it('PIP-792 (owner 12/12): Imposta done - the panel goes back to the compact Ctrl+K; the pit chip is no wheel stop', async () => {
  vi.useFakeTimers()
  try {
    const api = {
      engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
      engineerDucts: vi.fn(async () => ({ ok: false, box: { gridKeep: { cold: [27.9, 28.3, 27.4, 27.7], source: 'simulation' } } })),
      engineerApplyGrid: vi.fn(async () => ({ ok: true, pressures: { ok: true }, fuel: { ok: true, litres: 50 } })),
      engineerAutomationBusy: vi.fn(async () => ({ busy: automationBusy })),
    }
    let automationBusy = true
    const g = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: 50, stops: 1,
      timeline: { raceMin: 60, windowMin: [20, 50], stopMin: [30], fuelPerMinL: 1.5, formationL: 2, tankL: 120 } }
    const wrapper = mount(Panel, { props: { engineer: { grid: g, rulesFromGame: true } as never, api: api as never } })
    await flushPromises()
    expect(wrapper.find('[data-stop-pick="1"]').attributes('data-overlay-wheel-action')).toBeUndefined()
    await wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('cancel')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1600)
    expect(wrapper.emitted('cancel')).toBeUndefined()            // the automation is still clicking (owner 12/12)
    expect(wrapper.find('.box__veil--ok').exists()).toBe(true)  // the green check stays: never the panel under it
    automationBusy = false
    await vi.advanceTimersByTimeAsync(400)
    expect(wrapper.emitted('cancel')).toHaveLength(1)
  } finally { vi.useRealTimers() }
})

it('SARA-SOSTA-08/12 (logic-first 16/12): the version shown stays still; a new cause shows what changed', async () => {
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: false, box: { stop: { cold: [25, 26, 25, 26], source: 'simulation' } } })),
    engineerApplyStop: vi.fn(async () => ({ status: 'applied' })),
  }
  const stop = { id: 's1', status: 'ready', reason: 'fuel', compound: 'DRY', tyres: false, tyresRequired: false,
    pressures: null, fuelAddL: 20, repair: false, rientra: false, optionalTyreExtraS: null }
  const wrapper = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  expect(wrapper.text()).toContain('+20 L')
  await wrapper.setProps({ engineer: { stop: { ...stop, id: 's2', fuelAddL: 21.5 } } as never })   // fuel burnt meanwhile
  await flushPromises()
  expect(wrapper.text()).toContain('+20 L')                                                        // the version shown
  await wrapper.find('[data-overlay-wheel-action="engineer-stop-confirm"]').trigger('click')
  await flushPromises()
  expect(api.engineerApplyStop).toHaveBeenCalledWith(expect.objectContaining({ seen: expect.objectContaining({ fuelAddL: 20 }) }))
  const other = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  await other.setProps({ engineer: { stop: { ...stop, id: 's3', tyres: true, compound: 'WET', reason: 'compound' } } as never })
  await flushPromises()
  expect(other.text()).toMatch(/Cambiata: .*gomme da bagnato\./)
  // (Astra P1-02) the litres moved further by the fuel burnt, no new cause: the version shown stays
  const third = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  await third.setProps({ engineer: { stop: { ...stop, id: 's4', fuelAddL: 24 } } as never })
  await flushPromises()
  expect(third.text()).toContain('+20 L')
  third.unmount()
  wrapper.unmount(); other.unmount()
})

it('decision 10 (owner 17/12): opened by itself on the grid, the Box panel is titled "Strategia proposta"', async () => {
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(async () => ({ ok: false })) }
  const auto = mount(Panel, { props: { engineer: { grid } as never, api: api as never, gridProposal: true } })
  await flushPromises()
  expect(auto.text()).toContain('Strategia proposta')
  const own = mount(Panel, { props: { engineer: { grid } as never, api: api as never } })
  await flushPromises()
  expect(own.text()).not.toContain('Strategia proposta')
  auto.unmount(); own.unmount()
})

it('decision 10 (Sol r5): opened by itself, "Strategia proposta" is not closed by Back while Box calculates', async () => {
  let answer: (v: unknown) => void = () => {}
  const api = { engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: null, pads: null })), engineerDucts: vi.fn(() => new Promise(r => { answer = r })) }
  const w = mount(Panel, { props: { engineer: { grid } as never, api: api as never, gridProposal: true } })
  await flushPromises()
  const back = () => w.find('[data-overlay-wheel-action="engineer-close"]')
  expect(back().attributes('disabled')).toBeDefined()
  answer({ ok: false, box: { grid: { cold: [25.4, 26.2, 25.0, 25.6], source: 'simulation' }, gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], source: 'simulation' } } })
  await flushPromises()
  expect(back().attributes('disabled')).toBeUndefined()
  w.unmount()
})

it('decision 12 (owner 17/12): with no stop needed "Sosta ora" stays in place, greyed, with the reason', async () => {
  const { default: StopNow } = await import('~/components/overlay/ControlKBoxStopNow.vue')
  const request = vi.fn(async () => ({ ok: true }))
  const w = mount(StopNow, { props: { request, notNeeded: true } })
  const button = w.find('[data-overlay-wheel-action="engineer-stop-now"]')
  expect(button.attributes('disabled')).toBeDefined()
  expect(w.text()).toContain('Non serve una sosta')
  await button.trigger('click')
  expect(request).not.toHaveBeenCalled()
  await w.setProps({ notNeeded: false })
  expect(w.find('[data-overlay-wheel-action="engineer-stop-now"]').attributes('disabled')).toBeUndefined()
  expect(w.text()).not.toContain('Non serve una sosta')
  w.unmount()
})
