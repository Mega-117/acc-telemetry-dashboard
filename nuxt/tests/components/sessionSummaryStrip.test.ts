// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { setLocale } from '~/i18n'
import SessionSummaryStrip from '~/components/session-detail/SessionSummaryStrip.vue'
import { deltaClass, repeatsSessionTimes, showStintTarget } from '~/services/session-detail/sessionPresentation'
import { recordedSessionForDetail } from '~/services/session-detail/recordedSessionAdapter'
import type { FullSession } from '~/types/telemetry'

setLocale('it')
const lap = (ms: number, over = {}) => ({ lap_time_ms: ms, is_valid: true, has_pit_stop: false, pit_out_lap: false, ...over })
const session = (over = {}) => ({
  session_info: { avg_clean_lap: 129308, total_drive_time_ms: 1908106, ...over },
  stints: [{ laps: [lap(130092, { is_valid: false }), lap(129000)] }, { laps: [lap(128142, { is_valid: false }), lap(128252)] }],
}) as unknown as FullSession

describe('PIP-829 session summary', () => {
  it('sums up the whole session with recorded facts, not one stint', () => {
    const w = mount(SessionSummaryStrip, { props: { session: session() } })
    expect(w.findAll('div > dt').map(x => x.text())).toEqual(['Giro migliore', 'Passo medio', 'Giri', 'Giri validi', 'Stint', 'Tempo in pista'])
    expect(w.findAll('dd').map(x => x.text())).toEqual(['2:08.252', '2:09.308', '4', '2', '2', '31m'])
  })
  it('leaves out what was not recorded instead of showing an empty time', () => {
    const w = mount(SessionSummaryStrip, { props: { session: session({ avg_clean_lap: 0, total_drive_time_ms: 0 }) } })
    expect(w.text()).not.toContain('Passo medio')
    expect(w.text()).not.toContain('Tempo in pista')
    expect(w.text()).not.toContain('--')
  })
  it('does not count valid laps when the game never said which are valid (EVO, through the real adapter)', () => {
    const evo = (validity: string, ...more: object[]) => recordedSessionForDetail({ schema: 'racercore.session', version: 1, game_id: 'evo', session_info: { track: 'imola', car: 'x' },
      stints: [{ stint_number: 1, fuel_start: 30, laps: [{ lap_number: 1, lap_time_ms: 101000, completeness: 'complete', validity, is_valid: validity === 'valid' }, ...more] }] })!
    expect(mount(SessionSummaryStrip, { props: { session: evo('unknown') } }).text()).not.toContain('Giri validi')
    // One complete lap without an answer is enough to make the total unknown; a lap never finished is not counted anyway.
    expect(mount(SessionSummaryStrip, { props: { session: evo('invalid', { lap_number: 2, lap_time_ms: 102000, completeness: 'complete', validity: 'unknown', is_valid: false }) } }).text()).not.toContain('Giri validi')
    expect(mount(SessionSummaryStrip, { props: { session: evo('valid', { lap_number: 2, completeness: 'partial', validity: 'unknown', is_valid: false }) } }).text()).toContain('Giri validi1')
    expect(mount(SessionSummaryStrip, { props: { session: evo('valid') } }).text()).toContain('Giri validi1')
    expect(mount(SessionSummaryStrip, { props: { session: evo('invalid') } }).text()).toContain('Giri validi0')
  })
})

describe('PIP-829 colour of the gap from the best', () => {
  it('reads the minus sign the page writes: a faster lap is not red', () => {
    expect([deltaClass('−0.110'), deltaClass('-0.110'), deltaClass('+0.000'), deltaClass('+0.200'), deltaClass('+0.400'), deltaClass('+0.778'), deltaClass('-'), deltaClass(undefined)])
      .toEqual(['faster', 'faster', 'ontarget', 'close', 'margin', 'far', 'far', 'far'])
  })
  it('an invalid lap faster than the best is neither slower nor a gain', () => {
    expect(deltaClass('−0.110', false)).toBe('neutral')
    expect(deltaClass('+0.778', false)).toBe('far')
  })
})

describe('PIP-831 session detail hierarchy', () => {
  it('only removes an exact duplicate with two recorded times', () => {
    const summary = { best: 93000, average: 95200 }
    const stint = { bestMs: 93000, avgMs: 95200, avgWarning: false }
    expect(repeatsSessionTimes(summary, stint)).toBe(true)
    expect(repeatsSessionTimes(summary, { ...stint, avgWarning: true })).toBe(false)
    expect(repeatsSessionTimes(summary, { ...stint, avgMs: 95201 })).toBe(false)
    expect(repeatsSessionTimes(summary, { ...stint, bestMs: 92999 })).toBe(false)
    expect(repeatsSessionTimes({ ...summary, average: null }, { ...stint, avgMs: null })).toBe(false)
  })
  it('draws the target only for a race with a real reference outside comparisons', () => {
    expect(showStintTarget(0, false, false)).toBe(false)
    expect(showStintTarget(93.8, false, false)).toBe(true)
    expect(showStintTarget(93.8, true, false)).toBe(false)
    expect(showStintTarget(93.8, false, true)).toBe(false)
  })
})
