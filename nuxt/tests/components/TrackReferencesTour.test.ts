// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TrackReferencesTour from '~/components/news/TrackReferencesTour.vue'
import { setLocale } from '~/i18n'
import en from '~/i18n/en/news'
import it_ from '~/i18n/it/news'
import { onTheWay, REFS_TOUR, SPA_REFERENCES } from '~/services/news/refsTour'

setLocale('it')
const ring = Array.from({ length: 101 }, (_, i) => [Math.cos(i / 50 * Math.PI) * 500, Math.sin(i / 50 * Math.PI) * 500] as [number, number])
const desktop = (answer: unknown) => vi.stubGlobal('electronAPI', { hudOverlayGetTrackMap: vi.fn(async () => answer), hudOverlayGetTrackEdges: vi.fn(async () => null) })
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('matchMedia', () => ({ matches: false })) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('track references in the news', () => {
  it('goes round the references of Spa: the dot first, then what is said there, and again', async () => {
    desktop({ status: 'available', points: ring, rotationDeg: 0 })
    const w = mount(TrackReferencesTour); await flushPromises()
    expect(w.findAll('[data-ref-id]')).toHaveLength(11)
    expect(w.text()).toContain('Frena alla macchia a sinistra.')
    await vi.advanceTimersByTimeAsync(REFS_TOUR[0]!.ms + 300)
    expect(w.find('.car').exists()).toBe(true); expect(w.find('.say').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(1000)
    expect(w.find('.car').exists()).toBe(false); expect(w.get('.say').text()).toBe('Sistema il traction.')
    expect(w.get('.is-selected').attributes('data-ref-id')).toBe('2')
    await vi.advanceTimersByTimeAsync(REFS_TOUR.reduce((s, f) => s + f.ms, 0) - REFS_TOUR[0]!.ms)
    expect(w.get('.say').text()).toBe('Frena alla macchia a sinistra.')
    w.unmount()
  })

  it('is only to look at: no tools, no hints', async () => {
    desktop({ status: 'available', points: ring, rotationDeg: 0 })
    const w = mount(TrackReferencesTour); await flushPromises()
    expect(w.findAll('button')).toHaveLength(0); expect(w.text()).not.toContain('Trascina')
    w.unmount()
  })

  it('without the desktop app, or without the real shape, only the words stay', async () => {
    for (const answer of [null, { status: 'available', fallback: true, points: ring }, { status: 'missing' }]) {
      if (answer) desktop(answer)
      const w = mount(TrackReferencesTour); await flushPromises()
      expect(w.find('svg').exists()).toBe(false); expect(w.text()).toContain('Sara')
      w.unmount()
    }
  })

  it('every reference has its words in both languages, and the dot never goes back', () => {
    for (const words of [it_, en]) expect(Object.keys(words.news.refs.says)).toEqual(SPA_REFERENCES.map(r => `p${r.n}`))
    expect(onTheWay(0.99, 0.09, 0.5)).toBeCloseTo(0.04); expect(onTheWay(0.2, 0.4, 1)).toBeCloseTo(0.4)
  })
})
