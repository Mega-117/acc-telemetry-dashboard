// @vitest-environment jsdom
// PIP-793 (owner 13/12): the small Sessione tab of an iRacing session, from the index alone.
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { setLocale } from '~/i18n'
import IracingSessionOverview from '~/components/session-detail/IracingSessionOverview.vue'
import { formatIracingLapTime, iracingOverview, pacePoints } from '~/services/telemetry/iracingSessionOverview'
import type { IracingSession } from '~/services/telemetry/lapSources'

setLocale('it')
const lap = (n: number, ms: number, extra: Record<string, unknown> = {}) => ({ lap_number: n, lap_time_ms: ms, validity: 'unknown', pit: false,
  kind: 'race', fuel_l: 20 - n, fuel_used_l: 0.72, air_c: 29.6, road_c: 55.8, grip: 'optimum', file: `t/L${n}`, ...extra })
const session: IracingSession = {
  sessionId: 'iracing_20261208_132700', sessionToken: '20261208_132700', fileName: 'x.ibt', meta: {}, summary: {},
  laps: [lap(1, 91569, { pit: true, fuel_used_l: null }), lap(2, 85100, { kind: 'qualify' }), lap(3, 84137), lap(4, 84900, { grip: 'bogus' })],
} as never

describe('iRacing Sessione tab (PIP-793)', () => {
  it('sums the session from the laps without stops', () => {
    const v = iracingOverview(session)!
    expect([v.laps, v.bestMs, v.avgCleanMs, v.bestQualifyMs, v.bestRaceMs]).toEqual([4, 84137, Math.round((85100 + 84137 + 84900) / 3), 85100, 84137])
    expect(v.rows.map(r => [r.lapNumber, r.deltaMs, r.best])).toEqual([[1, null, false], [2, 963, false], [3, 0, true], [4, 763, false]])
    expect(v.rows[3]!.grip).toBeNull() // an unknown word is not shown
  })

  it('keeps a pit lap from stretching the pace scale', () => {
    const p = pacePoints(iracingOverview(session)!.rows)
    expect(p[0]).toMatchObject({ pit: true, y: 1 })
    expect(p[2]).toMatchObject({ best: true, y: 0 })
    expect(p[1]!.y).toBe(1) // the slowest clean lap
  })

  it('shows the summary and the laps, never calls a lap valid, and opens a lap in the Telemetria', async () => {
    const view = mount(IracingSessionOverview, { props: { session } })
    const text = view.text()
    expect(text).toContain('1:24.137')
    expect(text).toContain('+0.963')
    expect(text).toContain('Qualifica')
    expect(text).toContain('0,72 L')
    expect(text).toContain('Ottimale')
    expect(text).toContain('BOX')
    // The figures and the table never call a lap valid; only the note says validity is unknown.
    expect(view.find('.ir-stats').text() + view.find('.ir-laps').text()).not.toMatch(/valid/i)
    expect(view.find('.ir-foot').text()).toContain('valido')
    await view.findAll('tbody tr')[2]!.trigger('click')
    expect(view.emitted('openLap')).toEqual([[3]])
  })
  it('writes laps over ten minutes too (long layouts)', () => {
    expect(formatIracingLapTime(630000)).toBe('10:30.000')
    expect(formatIracingLapTime(84137)).toBe('1:24.137')
    expect(formatIracingLapTime(null)).toBe('–')
  })
})
