// @vitest-environment jsdom
// PIP-800: the gear on the Spotter button opens Imposta spotter; a switch writes the choice.
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { setLocale } from '~/i18n'
import QuickPanelVoiceControls from '~/components/overlay/QuickPanelVoiceControls.vue'

setLocale('it')

it('opens Imposta spotter from the gear, switches a group and comes back', async () => {
  window.localStorage.clear()
  const w = mount(QuickPanelVoiceControls, { props: { coach: false, references: false, pressure: false, target: false, disabled: false, spotter: true } })
  await w.get('[data-overlay-wheel-action="spotter-settings"]').trigger('click')
  expect(w.text()).toContain('Imposta spotter')
  const side = w.get('[data-overlay-wheel-action="spotter-group-side"]')
  expect(side.attributes('aria-checked')).toBe('false')
  await side.trigger('click')
  expect(JSON.parse(window.localStorage.getItem('acc.spotter.groups') || '{}').side).toBe(true)
  await w.get('[data-overlay-wheel-action="spotter-box-proposals"]').trigger('click')
  expect(window.localStorage.getItem('acc.spotter.boxProposals')).toBe('0')
  await w.get('[data-overlay-wheel-action="spotter-settings-back"]').trigger('click')
  expect(w.find('[data-overlay-wheel-action="spotter-radio"]').exists()).toBe(true)
})

it('no gear without the spotter switch (other games)', () => {
  const w = mount(QuickPanelVoiceControls, { props: { coach: false, references: false, pressure: false, target: false, disabled: false, spotter: null } })
  expect(w.find('[data-overlay-wheel-action="spotter-settings"]').exists()).toBe(false)
})

it('every change is mirrored to the logger through the desktop app', async () => {
  window.localStorage.clear()
  const calls: string[][] = []
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { spotterSetMutedKinds: async (k: string[]) => { calls.push(k) } }
  const w = mount(QuickPanelVoiceControls, { props: { coach: false, references: false, pressure: false, target: false, disabled: false, spotter: true } })
  await w.get('[data-overlay-wheel-action="spotter-settings"]').trigger('click')
  await w.get('[data-overlay-wheel-action="spotter-group-weather"]').trigger('click')
  expect(calls.at(-1)).toEqual(expect.arrayContaining(['weather_forecast', 'weather_grip']))
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
})
