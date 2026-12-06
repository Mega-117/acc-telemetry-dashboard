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
