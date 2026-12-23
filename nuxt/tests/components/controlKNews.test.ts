// @vitest-environment jsdom
// PIP-817 (docs/wiki/product/2026-12-23-novita-regole.md): "Novità" in Ctrl+K - list, three points, the rehearsal and the talk key.
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ControlKNews from '~/components/overlay/ControlKNews.vue'
import { useAppNews, useAppNewsButton } from '~/composables/useAppNews'
import { setLocale } from '~/i18n'
import { APP_NEWS_HIDDEN_KEY, APP_NEWS_SEEN_KEY, APP_NEWS_VERSION } from '~/services/news/appNews'
import { resetDemo, voiceDemo } from '~/services/spotter/voiceDemo'

const notes = vi.hoisted(() => [] as unknown[])
vi.mock('~/services/usage/featureUseNote', () => ({ noteFeatureUse: (note: unknown) => notes.push(note) }))
vi.mock('~/composables/useSpotterVoiceSettings', () => ({ useSpotterVoiceSettings: () => ({ selectedVoice: ref('if_sara') }) }))
vi.mock('~/components/ui/ResponsiveImage.vue', () => ({ default: { template: '<img>' } }))

const BOUND = { binding: { deviceLabel: 'Volante', number: 8 }, toggle: false, wheel: true, waiting: false, last: null }
let api: any
let tell: (key: unknown) => void
const states = new Map<string, ReturnType<typeof ref>>()
const mounted: { unmount: () => void }[] = []
function open(props = {}) {
  const w = mount(ControlKNews, { props: { api, moving: false, ...props }, global: { stubs: { TrackReferenceMap: true, BoxTourPanel: true, UiResponsiveImage: true } } })
  mounted.push(w)
  return w
}
const press = async (w: ReturnType<typeof open>, action: string) => { await w.get(`[data-overlay-wheel-action="${action}"]`).trigger('click'); await flushPromises() }
beforeEach(() => {
  setLocale('it'); notes.length = 0; localStorage.clear(); states.clear()
  vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } }))
  vi.stubGlobal('useState', (key: string, init: () => unknown) => { if (!states.has(key)) states.set(key, ref(init())); return states.get(key) })
  voiceDemo.available = true
  api = {
    overlayTalkKeyGet: vi.fn(async () => BOUND), overlayTalkKeyBegin: vi.fn(async () => ({ ...BOUND, waiting: true })), overlayTalkKeyEnd: vi.fn(async () => BOUND),
    onOverlayTalkKey: (cb: typeof tell) => { tell = cb; return () => {} }, overlayOpenReferences: vi.fn(async () => ({ ok: true })),
    getSuiteVersion: async () => ({ suite: APP_NEWS_VERSION, baseVersion: APP_NEWS_VERSION }),
  }
})
afterEach(() => { mounted.splice(0).forEach(w => w.unmount()); resetDemo(); voiceDemo.available = false; vi.useRealTimers(); vi.unstubAllGlobals(); delete (window as any).electronAPI })

describe('Novità in Ctrl+K', () => {
  it('goes back one step at a time: point, list, commands', async () => {
    const w = open()
    expect(w.findAll('[data-overlay-wheel-action^="news-"]').map(b => b.attributes('data-overlay-wheel-action'))).toEqual(['news-back', 'news-hide', 'news-talk', 'news-strategy', 'news-references'])
    await press(w, 'news-strategy')
    expect(w.attributes('data-point')).toBe('strategy')
    expect(w.find('[data-overlay-wheel-action="news-hide"]').exists()).toBe(false)
    await press(w, 'news-back')
    expect(w.attributes('data-point')).toBe('list')
    expect(w.emitted('back')).toBeUndefined()
    expect(w.emitted('select')!.at(-1)).toEqual(['news-strategy'])
    await press(w, 'news-back')
    expect(w.emitted('back')).toHaveLength(1)
    await press(w, 'news-hide')
    expect(w.emitted('hide')).toHaveLength(1)
    expect(notes).toEqual([{ event: 'news.point', point: 0 }, { event: 'news.point', point: 2 }])
  })

  it('in the strategy only "Ho capito" can be pressed, and it goes back to the list', async () => {
    const w = open()
    await press(w, 'news-strategy')
    expect(w.findAll('[data-news-strategy] button')).toHaveLength(1)
    await press(w, 'news-done')
    expect(w.attributes('data-point')).toBe('list')
  })

  it('rehearses until the car moves, and gives the key back on leaving', async () => {
    const w = open()
    await press(w, 'news-talk')
    expect(voiceDemo.active).toBe(true)
    await w.setProps({ moving: true })
    expect(voiceDemo.active).toBe(false)
    expect(w.get('[data-news-talk]').attributes('data-state')).toBe('moving')
    await w.setProps({ moving: false })
    expect(voiceDemo.active).toBe(true)
    await press(w, 'news-back')
    expect(voiceDemo.active).toBe(false)
  })

  it('without a key it asks for one; the key taken meanwhile elsewhere already rehearses (R3)', async () => {
    api.overlayTalkKeyGet = async () => ({ ...BOUND, binding: null })
    const w = open()
    await press(w, 'news-talk')
    expect(voiceDemo.active).toBe(true)
    expect(w.get('[data-news-talk]').attributes('data-state')).toBe('empty')
  })

  it('chooses the key: waits, cancels, saves; leaving the view stops the wait', async () => {
    const w = open()
    await press(w, 'news-talk'); await press(w, 'news-talk-key')
    expect(w.get('[data-news-talk]').attributes('data-state')).toBe('wait')
    expect(voiceDemo.active).toBe(false)
    await press(w, 'news-talk-key')
    expect(api.overlayTalkKeyEnd).toHaveBeenLastCalledWith('cancel')
    await press(w, 'news-talk-key')
    tell({ ...BOUND, binding: { number: 12 }, last: { outcome: 'saved' } }); await nextTick()
    expect(w.get('[data-news-talk]').attributes('data-state')).toBe('hold')
    expect(w.text()).toContain('12')
    await press(w, 'news-talk-key'); await press(w, 'news-back')
    expect(api.overlayTalkKeyEnd).toHaveBeenLastCalledWith('left')
  })

  it('the wheel changes the list of sentences', async () => {
    const w = open()
    await press(w, 'news-talk')
    const first = w.findAll('li').map(li => li.text())
    await press(w, 'news-talk-stopped')
    expect(w.findAll('li').map(li => li.text())).not.toEqual(first)
    await press(w, 'news-talk-driving')
    expect(w.findAll('li').map(li => li.text())).toEqual(first)
  })

  it('Box passing in front gives the view back where it was, without counting it again', async () => {
    const w = open({ point: 'talk' })
    expect(w.attributes('data-point')).toBe('talk')
    expect(notes).toEqual([])
  })

  it('a wheel that is off cannot give a new key', async () => {
    api.overlayTalkKeyGet = async () => ({ ...BOUND, wheel: false })
    const w = open()
    await press(w, 'news-talk')
    expect(w.get('[data-overlay-wheel-action="news-talk-key"]').attributes('disabled')).toBeDefined()
  })

  it('shows the sentence heard on its own list and what the spotter says', async () => {
    const w = open()
    await press(w, 'news-talk')
    Object.assign(voiceDemo, { status: 'playback_started', said: 'Pieno per la gara.', heard: { intent: 'ck_fuel_full', value: null } }); await nextTick(); await nextTick()
    expect(w.get('[data-news-talk]').attributes('data-state')).toBe('answer')
    expect(w.get('[data-news-talk] strong').text()).toBe('«Pieno per la gara.»')
    expect(w.findAll('li.hit')).toHaveLength(1)
  })

  // 23/12, the owner's test: «Mi senti?» was not understood and the card vanished - its state had the name of the class that hides it
  it('a sentence not understood keeps the card in sight, with its words', async () => {
    const w = open()
    await press(w, 'news-talk')
    const source = (await import('node:fs')).readFileSync('app/components/overlay/news/NewsTalk.vue', 'utf8')
    const hides = /\.card\.([\w-]+) \{ visibility: hidden/.exec(source)![1]!
    for (const status of ['demo_retry', 'unrecognized', 'demo_silent', 'too_short', 'mic_open_pending', 'failed']) {
      Object.assign(voiceDemo, { status, said: '', heard: null }); await nextTick()
      expect(w.get('.card').classes(), status).not.toContain(hides)
      expect(w.get('.card strong').text(), status).not.toBe('')
    }
  })

  it('opens the references in the program, never while the car moves', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const w = open()
    await press(w, 'news-references')
    await w.setProps({ moving: true })
    expect(w.get('[data-overlay-wheel-action="news-open-references"]').attributes('disabled')).toBeDefined()
    await w.setProps({ moving: false })
    await press(w, 'news-open-references')
    expect(api.overlayOpenReferences).toHaveBeenCalledOnce()
  })
})

describe('the button Novità, in Ctrl+K and in the desktop bar', () => {
  const host = async () => {
    let button!: ReturnType<typeof useAppNewsButton>
    mounted.push(mount(defineComponent({ setup() { button = useAppNewsButton(); return () => h('i') } })))
    await flushPromises()
    return button
  }
  it('is there only in the version it tells about, with its dot until seen', async () => {
    Object.assign(window, { electronAPI: api })
    const button = await host()
    expect([button.shown.value, button.dot.value]).toEqual([true, true])
    button.markSeen()
    expect([button.shown.value, button.dot.value]).toEqual([true, false])
    states.clear()
    api.getSuiteVersion = async () => ({ suite: '9.9.9', baseVersion: '9.9.9' })
    expect((await host()).shown.value).toBe(false)
  })
  it('seen or hidden in the other window, it follows at once', async () => {
    Object.assign(window, { electronAPI: api })
    const button = await host()
    window.dispatchEvent(new StorageEvent('storage', { key: APP_NEWS_SEEN_KEY, newValue: '1' }))
    expect([button.shown.value, button.dot.value]).toEqual([true, false])
    window.dispatchEvent(new StorageEvent('storage', { key: APP_NEWS_HIDDEN_KEY, newValue: '1' }))
    expect(button.shown.value).toBe(false)
  })
  it('the window opened by itself takes the dot away at once, or when a program started in the tray comes forward', async () => {
    Object.assign(api, { localIdentityRole: 'primary' })
    Object.assign(window, { electronAPI: api })
    const button = await host()
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    await useAppNews().showIfNew()
    expect(button.dot.value).toBe(true)
    state.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(button.dot.value).toBe(false)
    expect(localStorage.getItem(APP_NEWS_SEEN_KEY)).toBeNull()
    state.mockRestore()
  })
  it('hidden stays hidden at the next start', async () => {
    Object.assign(window, { electronAPI: api })
    const button = await host()
    button.hide()
    states.clear()
    const later = await host()
    expect(later.shown.value).toBe(false)
    expect(later.current.value).toBe(true)          // the desktop's own button stays (R1)
  })
})
