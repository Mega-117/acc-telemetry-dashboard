// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SpotterSettingsTour from '~/components/news/SpotterSettingsTour.vue'
import { setLocale } from '~/i18n'
import { TOUR } from '~/services/news/spotterTour'

setLocale('it')
let reduced = false
beforeEach(() => {
  reduced = false
  vi.useFakeTimers()
  vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } }))
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const make = () => mount(SpotterSettingsTour, { global: { stubs: { transition: false } } })
const view = (w: ReturnType<typeof make>) => w.find('.ck').attributes('data-view')
const step = (w: ReturnType<typeof make>) => w.findAll('ol button').findIndex(b => b.attributes('aria-current') === 'step')
const total = TOUR.reduce((sum, f) => sum + f.ms, 0)
const until = (name: string) => TOUR.slice(0, TOUR.findIndex(f => f.view === name)).reduce((sum, f) => sum + f.ms, 0)

describe('The walk to the spotter settings (Novità)', () => {
  it('walks by itself to Avvisi, to the settings, and starts again', async () => {
    const w = make()
    expect([view(w), step(w)]).toEqual(['main', 0])
    await vi.advanceTimersByTimeAsync(until('alerts'))
    expect([view(w), step(w)]).toEqual(['alerts', 1])
    await vi.advanceTimersByTimeAsync(until('settings') - until('alerts'))
    expect(view(w)).toBe('settings')
    await vi.advanceTimersByTimeAsync(total - until('settings'))
    expect([view(w), step(w)]).toEqual(['main', 0])
    await vi.advanceTimersByTimeAsync(300)          // the change of view has its own short timers
    w.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops under the mouse, where the steps can be pressed, and goes on when it leaves', async () => {
    const w = make()
    await w.trigger('mouseenter')
    await vi.advanceTimersByTimeAsync(total * 2)
    expect(view(w)).toBe('main')
    await w.findAll('ol button')[2]!.trigger('click')
    await vi.advanceTimersByTimeAsync(total * 2)
    expect(view(w)).toBe('settings')
    expect(w.text()).toContain('Auto a destra / sinistra')
    await w.findAll('ol button')[1]!.trigger('click')
    expect([view(w), step(w)]).toEqual(['alerts', 1])
    await w.trigger('mouseleave')
    await vi.advanceTimersByTimeAsync(until('settings') - until('alerts'))
    expect(view(w)).toBe('settings')
    w.unmount()
  })

  it('stays still on the settings for who asked for less motion', async () => {
    reduced = true
    const w = make()
    await vi.advanceTimersByTimeAsync(total)
    expect(view(w)).toBe('settings')
    w.unmount()
  })
})
