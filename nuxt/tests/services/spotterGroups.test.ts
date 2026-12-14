// PIP-800 (owner 13/12): Imposta spotter - groups of Sara's calls and Box's proposals.
import { describe, expect, it } from 'vitest'
import { BOX_PROPOSAL_KINDS, defaultSpotterGroups, parseSpotterGroups, spotterKindEnabled } from '~/services/spotter/spotterGroups'
import { createSpotterVoiceState, decideSpotterEpisodes } from '~/services/spotter/spotterRadioVoice'

describe('spotter groups', () => {
  it('car left/right is off by default, the rest on; garbage in storage keeps the defaults', () => {
    expect(defaultSpotterGroups()).toEqual({ side: false, damage: true, pitwindow: true, weather: true, pitexit: true, penalty: true })
    expect(parseSpotterGroups('{"side":true,"weather":false,"x":1}')).toMatchObject({ side: true, weather: false, damage: true })
    expect(parseSpotterGroups('not json')).toEqual(defaultSpotterGroups())
  })

  it('the safety calls are never switched off; box proposals follow their own switch', () => {
    const allOff = { side: false, damage: false, pitwindow: false, weather: false, pitexit: false, penalty: false }
    for (const kind of ['box_box', 'box_call', 'pit_last_lap', 'stop_not_counted', 'rientra']) expect(spotterKindEnabled(kind, allOff, false)).toBe(true)
    expect(spotterKindEnabled('side_by_side', allOff, true)).toBe(false)
    expect(spotterKindEnabled('pit_window_soon', allOff, true)).toBe(false)
    expect(spotterKindEnabled('penalty', allOff, true)).toBe(false)              // owner 14/12: its own switch
    expect(spotterKindEnabled('penalty', defaultSpotterGroups(), true)).toBe(true)
    for (const kind of BOX_PROPOSAL_KINDS) expect(spotterKindEnabled(kind, defaultSpotterGroups(), false)).toBe(false)
  })

  it('a muted group is "muted" in the audio window, the others play', () => {
    const ep = (id: string, kind: string) => ({ id, kind, decision: 'announce', parts: ['spX'], at: 100, ttl: 30 }) as never
    const out = decideSpotterEpisodes(createSpotterVoiceState(), [ep('a', 'side_by_side'), ep('b', 'box_box')],
      { enabled: true, canRun: true, nowSec: 100, kindEnabled: k => spotterKindEnabled(k, defaultSpotterGroups(), true) })
    expect(out.map(d => [d.episode.id, d.outcome])).toEqual([['a', 'muted'], ['b', 'announce']])
  })
})

describe('muted kinds for the logger (Astra 13/12)', () => {
  it('lists the kinds of the groups switched off, and the box proposals when off', async () => {
    const { mutedSpotterKinds } = await import('~/services/spotter/spotterGroups')
    expect(mutedSpotterKinds(defaultSpotterGroups(), true)).toEqual(['side_by_side'])
    const groups = { ...defaultSpotterGroups(), side: true, pitwindow: false }
    expect(mutedSpotterKinds(groups, false)).toEqual(['pit_window_open', 'pit_window_closed', 'pit_window_soon', 'pit_window_closing', 'box_ask'])
    expect(spotterKindEnabled('box_ready', groups, false)).toBe(true)
  })
})
