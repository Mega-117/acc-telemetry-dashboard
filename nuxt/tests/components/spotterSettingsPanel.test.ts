// @vitest-environment jsdom
// PIP-800: the gear on the Spotter button opens Imposta spotter; a switch writes the choice.
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import { setLocale } from '~/i18n'
import QuickPanelVoiceControls from '~/components/overlay/QuickPanelVoiceControls.vue'
import SpotterSettingsPanel from '~/components/overlay/SpotterSettingsPanel.vue'

setLocale('it')

it('the gear asks the page to open Imposta spotter; the panel switches a group and Box proposals', async () => {
  window.localStorage.clear()
  const w = mount(QuickPanelVoiceControls, { props: { coach: false, references: false, pressure: false, target: false, disabled: false, spotter: true } })
  await w.get('[data-overlay-wheel-action="spotter-settings"]').trigger('click')
  expect(w.emitted('open-spotter-settings')).toHaveLength(1)
  window.localStorage.setItem('acc.spotter.voiceIntroSeen', '1')
  const panel = mount(SpotterSettingsPanel)
  expect(panel.text()).toContain('Auto a destra / sinistra')
  const side = panel.get('[data-overlay-wheel-action="spotter-group-side"]')
  expect(side.attributes('aria-checked')).toBe('false')
  await side.trigger('click')
  expect(JSON.parse(window.localStorage.getItem('acc.spotter.groups') || '{}').side).toBe(true)
  await panel.get('[data-overlay-wheel-action="spotter-box-proposals"]').trigger('click')
  expect(window.localStorage.getItem('acc.spotter.boxProposals')).toBe('0')
})

it('no gear without the spotter switch (other games)', () => {
  const w = mount(QuickPanelVoiceControls, { props: { coach: false, references: false, pressure: false, target: false, disabled: false, spotter: null } })
  expect(w.find('[data-overlay-wheel-action="spotter-settings"]').exists()).toBe(false)
})

it('every change is mirrored to the logger through the desktop app', async () => {
  window.localStorage.clear()
  const calls: string[][] = []
  ;(window as unknown as { electronAPI: unknown }).electronAPI = { spotterSetMutedKinds: async (k: string[]) => { calls.push(k) } }
  window.localStorage.setItem('acc.spotter.voiceIntroSeen', '1')
  const w = mount(SpotterSettingsPanel)
  await w.get('[data-overlay-wheel-action="spotter-group-weather"]').trigger('click')
  expect(calls.at(-1)).toEqual(expect.arrayContaining(['weather_forecast', 'weather_grip']))
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
})

describe('voice questions intro (PIP-801, owner 14/12)', () => {
  it('shown until "Ho capito", then never again', async () => {
    window.localStorage.clear()
    const panel = mount(SpotterSettingsPanel)
    expect(panel.find('[data-testid="voice-intro"]').text()).toContain('Parla con lo spotter')
    await panel.get('[data-overlay-wheel-action="spotter-voice-intro-ok"]').trigger('click')
    expect(panel.find('[data-testid="voice-intro"]').exists()).toBe(false)
    expect(window.localStorage.getItem('acc.spotter.voiceIntroSeen')).toBe('1')
    expect(mount(SpotterSettingsPanel).find('[data-testid="voice-intro"]').exists()).toBe(false)
  })
})

it('can reopen the short help from the wheel after dismissal', async () => {
  window.localStorage.setItem('acc.spotter.voiceIntroSeen', '1')
  const panel = mount(SpotterSettingsPanel)
  await panel.get('[data-overlay-wheel-action="spotter-voice-info"]').trigger('click')
  expect(panel.get('[data-testid="voice-intro"]').text()).toContain('Parla con lo spotter')
  await panel.get('[data-overlay-wheel-action="spotter-voice-intro-ok"]').trigger('click')
  expect(panel.find('[data-testid="voice-intro"]').exists()).toBe(false)
})

// PIP-807 (owner 16/12): the radio key mode lives in Impostazioni spotter and is kept by the desktop app.
it('the radio key switch reads and writes the talk mode', async () => {
  window.localStorage.setItem('acc.spotter.voiceIntroSeen', '1')
  const sent: string[] = []
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    spotterGetTalkMode: async () => ({ talkMode: 'hold' }),
    spotterSetTalkMode: async (mode: string) => { sent.push(mode); return { talkMode: mode } },
  }
  const w = mount(SpotterSettingsPanel)
  await new Promise(r => setTimeout(r, 0))
  const sw = w.get('[data-overlay-wheel-action="spotter-talk-toggle"]')
  expect(sw.attributes('aria-checked')).toBe('false')
  await sw.trigger('click'); await new Promise(r => setTimeout(r, 0))
  expect(sent).toEqual(['toggle'])
  expect(w.get('[data-overlay-wheel-action="spotter-talk-toggle"]').attributes('aria-checked')).toBe('true')
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
})

it('the stationary test says press and press again when the radio key works that way (Astra 22/12)', async () => {
  window.localStorage.clear()
  ;(window as unknown as { electronAPI: unknown }).electronAPI = {
    spotterGetTalkMode: async () => ({ talkMode: 'toggle' }), voiceQuestionBinding: async () => ({ deviceLabel: 'Fanatec', number: 8 }),
  }
  const panel = mount(SpotterSettingsPanel, { props: { stationary: true } })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(panel.get('[data-testid="voice-intro"]').text()).toContain('Volante · Premi per iniziare e ripremi per finire.')
  delete (window as unknown as { electronAPI?: unknown }).electronAPI
})
