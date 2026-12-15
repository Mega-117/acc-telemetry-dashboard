// @vitest-environment jsdom
// PIP-784 (owner 09/12, Spa with the English voice): the Box panel was Italian with the interface in English.
import { mount, flushPromises } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import Panel from '~/components/overlay/ControlKEngineerPanel.vue'
import { setLocale } from '~/i18n'

const ITALIAN = /\b(Gomme|Benzina|Condotti|Soste|Sosta|Riparazione|Imposta|Applica|Rifiuta|Bagnato|Asciutto|obbligatorio|Consigliati|Partenza|Calcolo|calcolando|riletti|pressioni|Pressioni)\b/

afterEach(() => setLocale('it'))

it('with the interface in English the grid and the proposed stop read in English', async () => {
  setLocale('en')
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 2 }, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: true, advice: null, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })),
  }
  const grid = { id: 'g1', compound: 'DRY', grip: 0, pressures: { cold: [25.5, 26.4, 25.2, 25.8], expectedHot: null },
    ducts: { front: 3, rear: 2 }, fuel: { start_l: 40, laps_left: null }, stops: [], stopsKnown: false }
  const g = mount(Panel, { props: { engineer: { grid } as never, api: api as never } })
  await flushPromises()
  expect(g.text()).toContain('Box · Start')
  expect(g.text()).toContain('Tyres')
  expect(g.text()).toContain('Dry')
  expect(g.text()).not.toMatch(ITALIAN)

  const stop = { id: 's1', status: 'ready', reason: 'fuel', compound: 'WET', tyres: true, tyresRequired: true,
    pressures: { cold: [21, 21, 21, 21], expectedHot: null }, fuelAddL: 12, repair: false, rientra: true, optionalTyreExtraS: null }
  const pop = mount(Panel, { props: { engineer: { stop } as never, api: api as never, popup: true } })
  await flushPromises()
  expect(pop.text()).toContain('Proposed stop')
  expect(pop.text()).toContain('the fuel will not last to the end')
  expect(pop.find('[data-overlay-wheel-action="engineer-stop-decline"]').text()).toBe('Decline')
  expect(pop.text()).not.toMatch(ITALIAN)

  const quiet = mount(Panel, { props: { engineer: { grid: null, stop: null, raceStarted: true } as never, api: {} } })
  expect(quiet.text()).toContain('No plan')
  expect(quiet.get('[data-overlay-wheel-action="engineer-stop-now"]').text()).toBe('Pit now')
  expect(quiet.text()).not.toMatch(ITALIAN)
})

it('Codex 09/12: in English the "set the fuel by hand" outcome stays as a warning, never green', async () => {
  setLocale('en')
  vi.useFakeTimers()
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: { front: 3, rear: 3 }, pads: null })),
    engineerDucts: vi.fn(async () => ({ ok: true, advice: null, box: { gridKeep: { cold: [25.4, 26.2, 25.0, 25.6], expectedHot: [27, 27, 27, 27], source: 'simulation' } } })),
    engineerApplyGrid: vi.fn(async () => ({ ok: false, pressures: { ok: true } })),
  }
  const grid = { id: 'g1', status: 'ready', compound: 'DRY', pressures: { cold: [26, 26, 26, 26], expectedHot: null }, fuelStartL: null, stops: null, timeline: null }
  const w = mount(Panel, { props: { engineer: { grid, rulesFromGame: true } as never, api: api as never } })
  await flushPromises()
  await w.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  await vi.advanceTimersByTimeAsync(5000)
  expect(w.find('.box__veil--warn').text()).toContain('by hand')
  expect(w.find('[data-overlay-wheel-action="engineer-grid-apply"]').text()).toBe('Set')
  w.unmount()
  vi.useRealTimers()
})
