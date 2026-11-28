// @vitest-environment jsdom
// PIP-777 (28/11): after "Imposta nel setup" the "Ora sull'auto" line shows the ducts just written.
import { mount, flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import Panel from '~/components/overlay/ControlKEngineerPanel.vue'

const grid = { id: 'g1', compound: 'WET', grip: 5, pressures: { cold: [27.9, 28.3, 27.4, 27.7], expected_hot: [30.5, 30.5, 30.5, 30.5], target: 30.5 },
  ducts: { front: 0, rear: 0 }, fuel: { start_l: null, laps_left: null }, stops: [], stopsKnown: false }

it('in a running race with no stop needed it says so, not "start ACC"', async () => {
  const wrapper = mount(Panel, { props: { engineer: { grid: null, stop: null, raceStarted: true } as never, api: {} } })
  expect(wrapper.text()).toContain('Nessuna sosta necessaria per ora')
  const before = mount(Panel, { props: { engineer: { grid: null, stop: null, raceStarted: false } as never, api: {} } })
  expect(before.text()).toContain('serve ACC in pista')
})

it('refreshes the ducts on the car after the grid apply', async () => {
  let onCar = { front: 4, rear: 4 }
  const api = {
    engineerSetupKnown: vi.fn(async () => ({ ok: true, ducts: onCar, pads: { front: 1, rear: 1 } })),
    engineerApplyGrid: vi.fn(async () => { onCar = { front: 3, rear: 3 }; return { ok: true, ducts: { ok: true, after: onCar }, pressures: { ok: true }, fuel: { ok: false, reason: 'x' } } }),
    engineerDucts: vi.fn(async () => ({ ok: false })),
  }
  const wrapper = mount(Panel, { props: { engineer: { grid } as never, api } })
  await flushPromises()
  expect(wrapper.text()).toContain('condotti 4 davanti, 4 dietro')
  await wrapper.find('[data-overlay-wheel-action="engineer-grid-apply"]').trigger('click')
  await flushPromises()
  expect(wrapper.text()).toContain('condotti 3 davanti, 3 dietro')
})
