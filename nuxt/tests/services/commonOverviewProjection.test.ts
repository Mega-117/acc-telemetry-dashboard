import { describe, expect, it } from 'vitest'
import { buildCommonOverviewProjection as build } from '~/services/projections/buildCommonOverviewProjection'
import { getOverviewCarImage } from '~/utils/overviewCarImage'
import type { SessionDocument } from '~/types/telemetry'

const now = new Date(2026, 9, 4, 12)
const session = (id: string, patch: Partial<SessionDocument> = {}) => ({ sessionId: id,
  meta: { gameId: 'evo', track: 'Monza', trackVariant: 'GP', car: 'Ferrari 296 GT3', date_start: '2026-10-04T10:00:00', sessionKind: 'practice', session_type: 99 },
  summary: { laps: 2, lapsValid: 2, bestLap: 114972, avgCleanLap: 115000, totalTime: 240000 }, ...patch } as SessionDocument)

describe('shared overview projection', () => {
  it('keeps identity, bests and activity in the selected game and comparable car/variant', () => {
    const a = session('latest')
    const old = session('old', { meta: { ...a.meta, date_start: '2026-09-01' }, summary: { ...a.summary, bestLap: 114000, avgCleanLap: 116000 } })
    a.summary.best_by_grip = { Unknown: { bestQualy: 114972 } }
    old.summary.best_by_grip = { Unknown: { bestQualy: 114000 } }
    const wrong = ['acc', 'other-car', 'other-variant'].map((kind, i) => session(kind, {
      meta: { ...a.meta, date_start: '2026-10-03', gameId: i === 0 ? 'acc' : 'evo', car: i === 1 ? 'Ford' : a.meta.car, trackVariant: i === 2 ? 'short' : 'GP' },
      summary: { ...a.summary, bestLap: 1, avgCleanLap: 1 },
    }))
    const result = build([a, a, old, ...wrong], 'evo', now)
    expect(result.lastSession?.id).toBe('latest')
    expect(result.lastTrack?.name).toBe('Monza · GP')
    expect(result.performanceColumns?.map(c => c.best)).toEqual(['1:54.000', '--:--.---', '--:--.---'])
    expect(result.performanceColumns?.[0]?.session).toBe('1:54.972')
    expect(result.activityTotals.practice).toEqual({ minutes: 12, sessions: 3 })
    expect(result.activity7d).toHaveLength(7)
  })
  it('does not infer valid averages, theoretical sectors or another game when empty', () => {
    const a = session('invalid')
    a.summary.lapsValid = 0
    const result = build([a], 'evo', now)
    expect(result.performanceColumns?.every(c => c.best === '--:--.---' && c.session === '--:--.---')).toBe(true)
    const b = session('missing-average')
    b.summary.avgCleanLap = null
    expect(build([b], 'evo', now).performanceColumns?.[1]?.best).toBe('--:--.---')
    expect(build([a], 'synthetic', now).lastTrack).toBeNull()
    expect(build([], 'evo', now).activityTotals.practice.sessions).toBe(0)
  })
  it('does not replace a road car with a same-brand GT3 image', () => {
    expect(getOverviewCarImage('Ferrari 296 GT3', 'evo')).toContain('ferrari_296_gt3')
    expect(getOverviewCarImage('BMW M4 road', 'evo')).toContain('default_gt3')
    expect(getOverviewCarImage('BMW M4', 'acc')).toContain('bmw_m4_gt3')
  })
  it('counts time attack without relabelling it as practice', () => {
    const a = session('attack')
    a.meta.sessionKind = 'time_attack'
    const result = build([a], 'evo', now)
    expect(result.activityTotals.practice.sessions).toBe(0)
    expect(result.otherActivity).toEqual({ minutes: 4, sessions: 1 })
    expect(result.activity7d.reduce((sum, day) => sum + (day.other || 0), 0)).toBe(4)
  })
})

describe('Panoramica of every game but ACC (PIP-797, owner 13/12)', () => {
  it('ACC through the shared projection (offline) keeps its own columns and records (Astra 13/12)', () => {
    const acc = (id: string, start: string, q: number) => session(id, { meta: { ...session('x').meta, gameId: 'acc', sessionKind: undefined, session_type: 1, date_start: start },
      summary: { ...session('x').summary, best_by_grip: { Optimum: { bestQualy: q } } } as never })
    const result = build([acc('a', '2026-10-04T10:00:00', 101000), acc('b', '2026-10-03T10:00:00', 100500)], 'acc', now)
    expect(result.performanceColumns?.map(c => c.label)).toEqual(['Qualifica', 'Gara', 'Media gara'])
    expect(result.performanceColumns?.[0]).toMatchObject({ best: '1:40.500', session: '1:41.000' })
  })

  it('counts sessions per day by kind and shows best lap, qualifying and race with their track+car record', () => {
    const q = session('q', { meta: { ...session('x').meta, sessionKind: 'qualify', date_start: '2026-10-04T09:00:00' } })
    const r = session('r', { meta: { ...session('x').meta, sessionKind: 'race', date_start: '2026-10-04T11:00:00' },
      summary: { ...session('x').summary, bestLap: 116000, best_qualy_ms: null, schema: 'racercore.timing-summary', version: 1 } as never })
    const p = session('p', { meta: { ...session('x').meta, date_start: '2026-10-03T10:00:00' }, summary: { ...session('x').summary, bestLap: 113500 } })
    const result = build([q, r, p], 'evo', now)
    const today = result.activitySessions7d!.find(d => d.date === '2026-10-04')!
    const yesterday = result.activitySessions7d!.find(d => d.date === '2026-10-03')!
    expect([today.practice, today.qualify, today.race, yesterday.practice]).toEqual([0, 1, 1, 1])
    expect(result.performanceColumns?.map(c => c.label)).toEqual(['Giro migliore', 'Qualifica', 'Gara'])
    expect(result.performanceColumns?.[0]).toMatchObject({ best: '1:53.500', session: '1:56.000' }) // record vs the last session (the race)
  })

  it('builds a local game overview from its sessions on this PC (numbers kinds become names)', async () => {
    const { localGameOverview } = await import('~/services/projections/localGameOverview')
    const { iracingModule } = await import('~/simulators/iracing/module')
    const item = (id: string, type: number, start: string, best: number) => ({ sessionId: id, sessionToken: id, fileName: '', laps: [],
      meta: { gameId: 'iracing', track: 'Lime Rock', trackVariant: 'GP', car: 'mx5', date_start: start, session_type: type },
      summary: { bestLap: best, lapsValid: 0, best_qualy_ms: type === 1 ? best : null, best_race_ms: type === 2 ? best : null } })
    const bridge = { localGameListSessions: async () => [item('a', 1, '2026-10-04T09:00:00', 60500), item('b', 2, '2026-10-04T10:00:00', 61000)] }
    const result = await localGameOverview(iracingModule, bridge, now)
    expect(result.lastSession?.id).toBe('b')
    const today = result.activitySessions7d!.find(d => d.date === '2026-10-04')!
    expect([today.qualify, today.race]).toEqual([1, 1])
    expect(result.performanceColumns?.map(c => [c.best, c.session])).toEqual([['1:00.500', '1:01.000'], ['1:00.500', '--:--.---'], ['1:01.000', '1:01.000']])
    expect((await localGameOverview(iracingModule, null, now)).lastSession).toBeNull() // browser: empty, no error
  })
})
