// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TalkKeyCard from '~/components/news/TalkKeyCard.vue'
import { setLocale } from '~/i18n'
import { EMPTY_WHEEL_BINDINGS } from '~/services/controls/wheelBindingModel'

setLocale('it')
const bridge = vi.hoisted(() => ({ state: null as any, testMode: null as any, start: vi.fn(async () => true), beginCapture: vi.fn(), cancelCapture: vi.fn(), captureKey: vi.fn() }))
vi.mock('~/composables/useWheelInputBridge', () => ({ useWheelInputBridge: () => bridge }))
const wheel = { deviceId: 'w', deviceLabel: 'Fanatec', button: 6 }
const set = (patch: object) => { bridge.state.value = { ...bridge.state.value, ...patch } }
let talkMode = 'hold'
beforeEach(() => {
  vi.clearAllMocks(); talkMode = 'hold'
  bridge.testMode = ref(false)
  bridge.state = ref({ available: true, bindings: { ...EMPTY_WHEEL_BINDINGS }, devices: [{ deviceId: 'w', deviceLabel: 'Fanatec', buttons: [] }], capture: null, lastError: null, ambiguousDeviceIds: [], inputBackend: 'native', inputStatus: 'ready' })
  bridge.beginCapture.mockImplementation((action: string) => set({ capture: { action } }))
  bridge.cancelCapture.mockImplementation(() => set({ capture: null }))
  Object.assign(window, { electronAPI: { spotterGetTalkMode: async () => ({ talkMode }) } })
})
afterEach(() => { delete (window as any).electronAPI })
const make = async () => {
  const w = mount(TalkKeyCard)
  await flushPromises()
  return w
}

describe('The talk key in the news', () => {
  it('leaves alone the wait asked from Ctrl+K: no key taken, nothing cancelled (PIP-817)', async () => {
    const w = await make()
    set({ capture: { action: 'talkToSpotter', only: 'controller' } }); await flushPromises()
    expect(w.text()).not.toContain('Premi ora il pulsante')
    const key = new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', cancelable: true, bubbles: true })
    window.dispatchEvent(key); window.dispatchEvent(new KeyboardEvent('keyup', { key: 'k', code: 'KeyK' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(key.defaultPrevented).toBe(false)
    expect(bridge.captureKey).not.toHaveBeenCalled()
    w.unmount()
    expect(bridge.cancelCapture).not.toHaveBeenCalled()
  })
  it('invites who has none, listens, and says what was chosen', async () => {
    const w = await make()
    expect(w.text()).toContain('Imposta qui il tasto dello spotter')
    await w.get('button').trigger('click')
    expect(bridge.beginCapture).toHaveBeenCalledWith('talkToSpotter')
    expect(w.text()).toContain('Premi ora il pulsante')
    set({ capture: null, bindings: { ...EMPTY_WHEEL_BINDINGS, talkToSpotter: wheel } }); await flushPromises()
    expect(w.text()).toContain('Fatto! Pulsante 7')
    expect(w.get('.cap').text()).toBe('7')
    expect(w.text()).toContain('Tienilo premuto per parlare.')
    expect(w.classes()).toContain('chosen')
    w.unmount()
    expect(bridge.cancelCapture).not.toHaveBeenCalled()
  })

  it('says when no wheel is there, and reads the number of a raw wheel button from its name', async () => {
    set({ devices: [], bindings: { ...EMPTY_WHEEL_BINDINGS, talkToSpotter: { ...wheel, button: 4294967303, buttonLabel: 'Pulsante 8' } } })
    const w = await make()
    expect(w.get('.cap').text()).toBe('8')
    await w.get('button').trigger('click')
    expect(w.text()).toContain('Non vedo il volante')
    w.unmount()
  })

  it('a button already used is refused with the reason, and can be tried again', async () => {
    const w = await make()
    await w.get('button').trigger('click')
    set({ capture: null, lastError: 'binding_conflict', operation: { ok: false, reason: 'binding_conflict' } }); await flushPromises()
    expect(w.classes()).not.toContain('chosen')
    expect(w.get('.error').text()).not.toBe('')
    expect(w.get('button').text()).toContain('Imposta')
    w.unmount()
  })

  it('closed right after "Imposta", before the desktop app answers: the listening on its way is cancelled', async () => {
    const w = await make()
    bridge.beginCapture.mockImplementation(() => new Promise(() => {}))
    await w.get('button').trigger('click'); w.unmount()
    expect(bridge.cancelCapture).toHaveBeenCalledTimes(1)
  })

  it('a key and the "press again" choice are not held; closing while it listens stops listening', async () => {
    set({ bindings: { ...EMPTY_WHEEL_BINDINGS, talkToSpotter: { deviceId: 'keyboard:system', deviceLabel: 'Tastiera', button: 116, buttonLabel: 'F5' } } })
    const key = await make()
    expect(key.text()).toContain('Il tuo tasto: Tasto F5'); expect(key.text()).toContain('ripremilo per finire')
    await key.get('button').trigger('click'); key.unmount()
    expect(bridge.cancelCapture).toHaveBeenCalledTimes(1)
    set({ bindings: { ...EMPTY_WHEEL_BINDINGS, talkToSpotter: wheel } }); talkMode = 'toggle'
    const toggled = await make()
    expect(toggled.text()).toContain('ripremilo per finire'); toggled.unmount()
  })
})
