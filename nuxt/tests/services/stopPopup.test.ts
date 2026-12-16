import { describe, expect, it } from 'vitest'
import { STOP_POPUP_MAX_AGE_S, stopPopupAsk } from '~/services/overlay/stopPopup'
import type { SpotterEpisode } from '~/types/liveTelemetry'

const ep = (id: string, kind: string, at: number, decision: 'announce' | 'silent' = 'announce') =>
  ({ id, kind, parts: [], at, ttlS: 30, session: 'race', decision, reason: '' }) as SpotterEpisode

describe('Box pop-up for Sara\'s stop question (user 01/12 evening)', () => {
  const now = 1000
  it('shows the latest announced question while the stop is proposed', () => {
    expect(stopPopupAsk([ep('a', 'box_ask', 990)], [], true, new Set(), now)).toBe('a')
    expect(stopPopupAsk([ep('a', 'box_ask', 980), ep('b', 'box_ask', 995)], [], true, new Set(), now)).toBe('b')
  })
  it('not when the stop is gone, the question was silent, withdrawn, handled or too old', () => {
    expect(stopPopupAsk([ep('a', 'box_ask', 990)], [], false, new Set(), now)).toBeNull()
    expect(stopPopupAsk([ep('a', 'box_ask', 990, 'silent')], [], true, new Set(), now)).toBeNull()
    // SARA-SOSTA-12 (16/12): withdrawn because its stop changed - the pop-up stays with the new version; withdrawn with no
    // new version (Sol P1.9) or in the pit lane - it goes
    const asked = { ...ep('a', 'box_ask', 990), ask: { tyres: false, repair: true, reason: 'repair' } }
    expect(stopPopupAsk([asked], ['a'], true, new Set(), now, null, true, false, { tyres: true, compound: 'WET', repair: true, reason: 'compound' })).toBe('a')
    expect(stopPopupAsk([asked], ['a'], true, new Set(), now, null, true, false, { tyres: false, repair: true, reason: 'repair' })).toBeNull()
    expect(stopPopupAsk([asked], ['a'], true, new Set(), now, null, true, true, { tyres: true, compound: 'WET', repair: true, reason: 'compound' })).toBeNull()
    expect(stopPopupAsk([ep('a', 'box_ask', 990)], [], true, new Set(['a']), now)).toBeNull()
    expect(stopPopupAsk([ep('a', 'box_ask', now - STOP_POPUP_MAX_AGE_S - 1)], [], true, new Set(), now)).toBeNull()
  })
  it('not once "sosta pronta" was said after it (set up with the wheel\'s OK while Ctrl+K was hidden)', () => {
    expect(stopPopupAsk([ep('a', 'box_ask', 990), ep('r', 'box_ready', 995)], [], true, new Set(), now)).toBeNull()
    expect(stopPopupAsk([ep('r', 'box_ready', 980), ep('a', 'box_ask', 990)], [], true, new Set(), now)).toBe('a')
  })
})

describe('Owner 05/12 evening (race 17:17: the pop-up vanished while he was about to confirm)', () => {
  it('owner 12/12 (PIP-792): one minute after the question, then it goes', () => {
    expect(stopPopupAsk([ep('a', 'box_ask', 945)], [], true, new Set(), 1000)).toBe('a')
    expect(stopPopupAsk([ep('a', 'box_ask', 935)], [], true, new Set(), 1000)).toBeNull()
    expect(STOP_POPUP_MAX_AGE_S).toBe(60)                  // owner 12/12: one minute
  })
})

describe('Codex review 01/12 evening', () => {
  it('a "No" given with Back after the question closes the pop-up too', () => {
    const now = 1000
    expect(stopPopupAsk([ep('a', 'box_ask', 990)], [], true, new Set(), now, 995_000)).toBeNull()
    expect(stopPopupAsk([ep('a', 'box_ask', 990)], [], true, new Set(), now, 980_000)).toBe('a')   // an older "No"
  })
})

describe('PIP-800: Proposte di Box', () => {
  it('with the spotter or Box proposals off the pop-up never opens by itself', () => {
    const now = 1000
    const ask = [{ id: 'a', kind: 'box_ask', decision: 'announce', at: 990 }] as never
    expect(stopPopupAsk(ask, [], true, new Set(), now, null, true)).toBe('a')
    expect(stopPopupAsk(ask, [], true, new Set(), now, null, false)).toBeNull()
  })
})

describe('SARA-SOSTA-12 (Astra round 3 P1-B): from the raw logger episode to the pop-up', () => {
  it('the version asked survives the adapter: a new version keeps the pop-up, a decay closes it', async () => {
    const { normalizeSpotterEpisodes } = await import('~/services/sim/acc/fastStateAdapter')
    const raw = { episodes: [{ id: 'spotter-1-9', kind: 'box_ask', decision: 'announce', session: 'race', at: 990, ttl_s: 120,
      parts: ['spPreparoLaSosta'], reason: 'race', ask: { tyres: false, compound: null, repair: true, reason: 'repair' } }] }
    const episodes = normalizeSpotterEpisodes(raw)
    expect(episodes[0]!.ask).toEqual({ tyres: false, compound: null, repair: true, reason: 'repair' })
    const wets = { tyres: true, compound: 'WET', repair: true, reason: 'compound' }
    expect(stopPopupAsk(episodes, ['spotter-1-9'], true, new Set(), 1000, null, true, false, wets)).toBe('spotter-1-9')
    expect(stopPopupAsk(episodes, ['spotter-1-9'], true, new Set(), 1000, null, true, false, { tyres: false, repair: true, reason: 'repair' })).toBeNull()
  })
})
