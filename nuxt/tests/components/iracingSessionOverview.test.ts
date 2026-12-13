// @vitest-environment jsdom
// PIP-793 (owner 13/12): the Sessione tab of an iRacing session, from the index alone: only what iRacing records
// (lap and official sector times, the session's air, track and track state in iRacing's words).
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setLocale } from '~/i18n'

vi.mock('vue-chartjs', () => ({ Line: { props: ['data', 'options'], template: '<div class="chart-stub" />' } }))

import IracingSessionOverview from '~/components/session-detail/IracingSessionOverview.vue'
import { formatIracingLapTime, formatSectorTime, iracingOverview } from '~/services/telemetry/iracingSessionOverview'
import type { IracingSession } from '~/services/telemetry/lapSources'

setLocale('it')
const lap = (n: number, ms: number, sectors: number[] | null, extra: Record<string, unknown> = {}) => ({ lap_number: n, lap_time_ms: ms, validity: 'unknown', pit: false,
  kind: 'race', sector_times_ms: sectors, file: `t/L${n}`, ...extra })
const session: IracingSession = {
  sessionId: 'iracing_20261208_132700', sessionToken: '20261208_132700', fileName: 'x.ibt', meta: {},
  summary: { air_c: 29.6, road_c: 55.8, rubber: 'moderate usage', wetness: 1 },
  laps: [lap(1, 91569, [30000, 31569, 30000], { pit: true }), lap(2, 85100, [28000, 29100, 28000], { kind: 'qualify' }),
    lap(3, 84137, [28100, 28037, 28000]), lap(4, 84900, [27900, 29000, 28000])],
} as never

describe('iRacing Sessione tab (PIP-793)', () => {
  it('sums the session from the laps without stops, with the best of each official sector', () => {
    const v = iracingOverview(session)!
    expect([v.laps, v.bestMs, v.bestQualifyMs, v.bestRaceMs, v.sectors]).toEqual([4, 84137, 85100, 84137, 3])
    expect(v.rows.map(r => [r.lapNumber, r.deltaMs, r.best])).toEqual([[1, null, false], [2, 963, false], [3, 0, true], [4, 763, false]])
    // S1 best 27.900 (L4), S2 28.037 (L3), S3 28.000 shared by L2, L3, L4; the pit lap never holds a best.
    expect(v.rows.map(r => r.bestSector)).toEqual([[false, false, false], [false, false, true], [false, true, true], [true, false, true]])
    expect([v.airC, v.roadC, v.rubber, v.wetness]).toEqual([29.6, 55.8, 'moderate', 1])
  })

  it('shows lap, time, gap and sectors only, the conditions in iRacing\'s words, and opens a lap in the Telemetria', async () => {
    const view = mount(IracingSessionOverview, { props: { session } })
    expect(view.findAll('thead th').map(th => th.text())).toEqual(['Giro', 'Tempo', 'Distacco', 'S1', 'S2', 'S3'])
    expect(view.find('tbody').text()).toContain('27.900')
    expect(view.findAll('[data-testid="iracing-conditions"] > span').map(s => s.text())).toEqual(['Aria 30°', 'Asfalto 56°', 'Pista asciutta, gommata'])
    expect(view.text()).not.toMatch(/Optimum|Ottimale|Carburante|Benzina|Consumo/)
    // The figures and the table never call a lap valid; only the note says validity is unknown.
    expect(view.find('.ir-stats').text() + view.find('.ir-laps').text()).not.toMatch(/valid/i)
    await view.findAll('tbody tr')[2]!.trigger('click')
    expect(view.emitted('openLap')).toEqual([[3]])
  })

  it('draws the pace as a real chart, leaving out the pit laps', () => {
    const view = mount(IracingSessionOverview, { props: { session } })
    const chart = view.findComponent({ name: 'Line' })
    const data = (chart.exists() ? chart.props('data') : view.findComponent('.chart-stub').vm.$props.data) as { labels: string[], datasets: { data: (number | null)[] }[] }
    expect(data.labels).toEqual(['L1', 'L2', 'L3', 'L4'])
    expect(data.datasets[0]!.data).toEqual([null, 85.1, 84.137, 84.9])
  })

  it('writes long laps and sector times', () => {
    expect(formatIracingLapTime(630000)).toBe('10:30.000')
    expect(formatIracingLapTime(84137)).toBe('1:24.137')
    expect(formatSectorTime(27900)).toBe('27.900')
    expect(formatSectorTime(72500)).toBe('1:12.500')
    expect(formatSectorTime(null)).toBe('–')
  })
})

describe('Le Mans Ultimate on the same Sessione tab (PIP-795, Astra 13/12)', () => {
  const lmu = {
    sessionId: 'lmu_20261213_200000', sessionToken: '20261213_200000', fileName: null, meta: {},
    summary: { best_qualy_ms: 92000, best_race_ms: null },
    laps: [
      { lap_number: 1, lap_time_ms: 95000, validity: 'unknown', pit: false, file: null, sector_times_ms: null },
      { lap_number: 2, lap_time_ms: 90000, validity: 'invalid', pit: false, file: 't/L2', sector_times_ms: [29000, 30000, 31000] },
      { lap_number: 3, lap_time_ms: 92000, validity: 'valid', pit: false, file: 't/L3', sector_times_ms: [30000, 31000, 31000] },
    ],
  } as never

  it('an invalid lap never makes a best; Q/R bests from the session (laps have no kind)', () => {
    const v = iracingOverview(lmu)!
    expect([v.bestMs, v.bestQualifyMs, v.bestRaceMs]).toEqual([92000, 92000, null])
    expect(v.rows.map(r => r.best)).toEqual([false, false, true])
    expect(v.rows[1]!.bestSector).toEqual([false, false, false])
  })

  it('a lap with its time only does not open the Telemetria', async () => {
    const view = mount(IracingSessionOverview, { props: { session: lmu, notes: 'sessionDetail.lmu' } })
    await view.findAll('tbody tr')[0]!.trigger('click')
    expect(view.emitted('openLap')).toBeUndefined()
    await view.findAll('tbody tr')[2]!.trigger('click')
    expect(view.emitted('openLap')).toEqual([[3]])
    expect(view.text()).toContain('Le Mans Ultimate')
  })
})

it('LMU: with valid laps, a faster unknown (partial) lap is not the best (Sol 13/12)', () => {
  const s = { sessionId: 'lmu_1', sessionToken: '1', fileName: null, meta: {}, summary: {}, laps: [
    { lap_number: 1, lap_time_ms: 89000, validity: 'unknown', pit: false, file: null, sector_times_ms: null },
    { lap_number: 2, lap_time_ms: 92000, validity: 'valid', pit: false, file: 't/L2', sector_times_ms: null }] } as never
  const v = iracingOverview(s)!
  expect([v.bestMs, v.rows.map(r => r.best)]).toEqual([92000, [false, true]])
})
