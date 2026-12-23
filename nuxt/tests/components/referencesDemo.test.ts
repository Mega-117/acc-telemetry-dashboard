// @vitest-environment jsdom
// PIP-817 rule N10: the demonstration only draws; the page is locked while it runs and goes back as it was.
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ReferencesDemo from '~/components/voice/ReferencesDemo.vue'
import { setLocale } from '~/i18n'
import { STILL_MS } from '~/services/voice/referencesDemo'

let wrapper: ReturnType<typeof mount> | undefined, shell: HTMLElement
function start(reduced = false) {
  window.matchMedia = ((query: string) => ({ matches: reduced && query.includes('reduce') })) as never
  wrapper = mount(ReferencesDemo, { props: { root: shell.querySelector('section')!, voice: 'if_sara', phrase: 'Frena alla macchia a sinistra.' }, global: { stubs: { SpotterFace: true } } })
  return wrapper
}
const layer = () => document.querySelector('[data-refs-demo]')!
beforeEach(() => {
  setLocale('it')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } }))
  vi.stubGlobal('Audio', class { play() { return Promise.resolve() } pause() {} })
  document.body.innerHTML = '<div class="dashboard-layout"><section><button id="mine">x</button></section></div>'
  shell = document.querySelector('.dashboard-layout')!
})
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = '' })

describe('demonstration of the references', () => {
  it('locks the page and gives it back, focus included', async () => {
    const mine = document.querySelector<HTMLElement>('#mine')!
    mine.focus()
    start()
    expect(shell.inert).toBe(true)
    expect(document.activeElement?.textContent).toBe('Salta')
    wrapper!.unmount(); wrapper = undefined
    expect(shell.inert).toBe(false)
    expect(document.activeElement).toBe(mine)
  })
  it('Esc and Salta end it', async () => {
    const w = start(), outside = vi.fn()
    document.addEventListener('keydown', outside)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    document.removeEventListener('keydown', outside)
    expect(outside).not.toHaveBeenCalled()
    layer().querySelector<HTMLElement>('.tip button')!.click()
    expect(w.emitted('close')).toHaveLength(2)
  })
  it('plays to the end once, then asks: again or try', async () => {
    const w = start()
    await vi.advanceTimersByTimeAsync(21_000); await flushPromises()
    expect(w.emitted('finished')).toHaveLength(1)
    const scenes = w.emitted('scene')!.map(s => s[0] as { made: boolean, saved: boolean })
    expect(scenes[0]!.made).toBe(false)
    expect(scenes.at(-1)!.saved).toBe(true)
    const [again, tryIt] = [...layer().querySelectorAll<HTMLElement>('.end button')]
    expect(document.activeElement).toBe(tryIt)
    again!.click(); await flushPromises()
    expect(w.emitted('started')).toHaveLength(2)
    expect(layer().querySelector('.end')).toBeNull()
    await vi.advanceTimersByTimeAsync(21_000); await flushPromises()
    ;[...layer().querySelectorAll<HTMLElement>('.end button')].at(-1)!.click()
    expect(w.emitted('close')).toHaveLength(1)
  })
  it('with less motion shows three still pictures, without voice', async () => {
    const play = vi.fn(() => Promise.resolve())
    vi.stubGlobal('Audio', class { play = play; pause() {} })
    const w = start(true)
    await vi.advanceTimersByTimeAsync(STILL_MS * 2 + 50)
    expect(w.emitted('scene')).toHaveLength(3)
    expect(w.emitted('finished')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(STILL_MS)
    expect(w.emitted('finished')).toHaveLength(1)
    expect(play).not.toHaveBeenCalled()
  })
})
