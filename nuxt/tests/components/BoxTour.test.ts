// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BoxTour from '~/components/news/BoxTour.vue'
import { setLocale } from '~/i18n'
import { BOX_TOUR, BOX_TOUR_START } from '~/services/news/boxTour'

setLocale('it')
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('useRuntimeConfig', () => ({ app: { baseURL: '/' } })); vi.stubGlobal('matchMedia', () => ({ matches: false })) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
const upTo = (i: number) => BOX_TOUR.slice(0, i).reduce((sum, f) => sum + f.ms, 0)

describe('Box in the news', () => {
  it('shows the grid, the race and the stop in turn, and starts again', async () => {
    const w = mount(BoxTour, { global: { stubs: { transition: false } } })
    const lit = () => w.findAll('ol button').findIndex(b => b.attributes('aria-current') === 'step')
    expect(lit()).toBe(0); expect(w.text()).toContain('Strategia proposta')
    await vi.advanceTimersByTimeAsync(upTo(BOX_TOUR_START[1]!)); expect(lit()).toBe(1)
    await vi.advanceTimersByTimeAsync(upTo(BOX_TOUR_START[2]!) - upTo(BOX_TOUR_START[1]!))
    expect(lit()).toBe(2); expect(w.get('.line').text()).toContain('Preparo la sosta?')
    await vi.advanceTimersByTimeAsync(BOX_TOUR[BOX_TOUR_START[2]!]!.ms); expect(w.get('.line').text()).toContain('Tu')
    await vi.advanceTimersByTimeAsync(upTo(BOX_TOUR.length) - upTo(BOX_TOUR_START[2]! + 1)); expect(lit()).toBe(0)
    w.unmount()
  })

  it('a step pressed under the mouse stays', async () => {
    const w = mount(BoxTour, { global: { stubs: { transition: false } } })
    await w.trigger('mouseenter'); await w.findAll('ol button')[2]!.trigger('click')
    await vi.advanceTimersByTimeAsync(upTo(BOX_TOUR.length) * 2)
    expect(w.get('.ck').attributes('data-view')).toBe('stop'); expect(w.text()).toContain('Sosta proposta')
    w.unmount()
  })

  it('the keyboard\'s focus in it stops it, leaving starts it again', async () => {
    const w = mount(BoxTour, { global: { stubs: { transition: false } } })
    const button = w.findAll('ol button')[0]!
    button.element.matches = (s: string) => s === ':focus-visible'
    await button.trigger('focusin')
    await vi.advanceTimersByTimeAsync(upTo(BOX_TOUR_START[1]!) + 50)
    const lit = () => w.findAll('ol button').findIndex(b => b.attributes('aria-current') === 'step')
    expect(lit()).toBe(0)
    await button.trigger('focusout'); await vi.advanceTimersByTimeAsync(upTo(BOX_TOUR_START[1]!)); expect(lit()).toBe(1)
    w.unmount()
  })
})
