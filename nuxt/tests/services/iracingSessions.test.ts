// PIP-793: iRacing sessions imported on the PC from the .ibt files: list, laps, game choice.
import { describe, expect, it, vi } from 'vitest'
import { localLapSource, type IracingSession } from '~/services/telemetry/lapSources'
import { iracingModule } from '~/simulators/iracing/module'
const iracingLapSource = (bridge: Parameters<typeof localLapSource>[2], snapshot: IracingSession | null = null) => localLapSource('iracing', iracingModule.local!, bridge, snapshot)
import { iracingSessionDocuments } from '~/composables/useSessionPager'
import { GAME_OPTIONS, gameLogo } from '~/services/telemetry/gameCatalog'
import { useGameContext } from '~/composables/useGameContext'
import { sessionFilterType } from '~/services/telemetry/gameIdentity'

const session = (token: string, extra: Partial<IracingSession['meta']> = {}): IracingSession => ({
  sessionId: `iracing_${token}`, sessionToken: token, fileName: `mx5_summit ${token}.ibt`,
  meta: { gameId: 'iracing', track: 'Summit Point Raceway', trackVariant: null, car: 'Mazda MX-5 Cup', date_start: '2026-12-07T19:00:00', session_type: 0, sessionKind: 'practice', ...extra },
  summary: { laps: 2, lapsValid: 0, bestLap: 84137 },
  laps: [
    { lap_number: 1, lap_time_ms: 85000, validity: 'unknown', pit: false, file: `${token}/iracing_lap_${token}_L001_85000ms.json.gz` },
    { lap_number: 2, lap_time_ms: 84137, validity: 'unknown', pit: false, file: `${token}/iracing_lap_${token}_L002_84137ms.json.gz` },
  ],
})

describe('iRacing sessions (PIP-793)', () => {
  it('lists the laps of one session with unknown validity, and reads them by their file', async () => {
    const read = vi.fn(async (file: string) => ({ file }))
    const source = iracingLapSource({ iracingListSessions: async () => [session('20261207_190000'), session('20261208_100000')], iracingReadLap: read })
    const laps = await source.list('20261207_190000')
    expect(laps.map(l => [l.lapNumber, l.lapTimeMs, l.valid, l.origin])).toEqual([[1, 85000, null, 'local'], [2, 84137, null, 'local']])
    await source.read(laps[1]!)
    expect(read).toHaveBeenCalledWith('20261207_190000/iracing_lap_20261207_190000_L002_84137ms.json.gz')
    expect(await source.list('20990101_000000')).toEqual([])
    // With the page's snapshot the laps come from it, never from a newer import listed later (Astra 13/12).
    const newer = vi.fn(async () => [{ ...session('20261207_190000'), laps: [] }])
    const pinned = iracingLapSource({ iracingListSessions: newer, iracingReadLap: read }, session('20261207_190000'))
    expect((await pinned.list('20261207_190000')).map(l => l.lapTimeMs)).toEqual([85000, 84137])
    expect(newer).not.toHaveBeenCalled()
  })

  it('PIP-796: reads through the shared local-game calls when the program has them', async () => {
    const list = vi.fn(async (game: string) => game === 'iracing' ? [session('20261207_190000')] : [])
    const readLap = vi.fn(async (game: string, file: string) => ({ game, file }))
    const legacy = vi.fn(async () => [])
    const source = iracingLapSource({ localGameListSessions: list, localGameReadLap: readLap, iracingListSessions: legacy })
    const laps = await source.list('20261207_190000')
    expect(laps).toHaveLength(2)
    expect(await source.read(laps[0]!)).toEqual({ game: 'iracing', file: '20261207_190000/iracing_lap_20261207_190000_L001_85000ms.json.gz' })
    expect(list).toHaveBeenCalledWith('iracing')
    expect(legacy).not.toHaveBeenCalled()
  })

  it('turns imported sessions into local-only session documents and applies the filters', () => {
    const items = [session('20261207_190000'), session('20261101_100000', { track: 'Lime Rock Park', session_type: 2, sessionKind: 'race', date_start: '2026-11-01T10:00:00' })]
    const all = iracingSessionDocuments(items, {})
    expect(all.map(s => [s.sessionId, s.meta.gameId, s.source, s.syncState])).toEqual([
      ['iracing_20261207_190000', 'iracing', 'local', 'local_only'], ['iracing_20261101_100000', 'iracing', 'local', 'local_only']])
    // The list page filters again by the common kind (Codex 13/12): a race stays a race there too.
    expect(all.map(sessionFilterType)).toEqual([0, 2])
    expect(iracingSessionDocuments(items, { track: 'Lime Rock Park' }).map(s => s.sessionId)).toEqual(['iracing_20261101_100000'])
    expect(iracingSessionDocuments(items, { sessionTypes: [2] }).map(s => s.sessionId)).toEqual(['iracing_20261101_100000'])
    expect(iracingSessionDocuments(items, { fromDateIso: '2026-12-01T00:00:00Z' }).map(s => s.sessionId)).toEqual(['iracing_20261207_190000'])
  })

  it('is a game of the selector, with its own logo', () => {
    expect(GAME_OPTIONS.find(g => g.id === 'iracing')?.onlyWithLocalData).toBe(true)
    expect(gameLogo('iracing')).toBe('/images/games/iracing.svg')
    const { consultedGame, selectGame } = useGameContext()
    selectGame('iracing')
    expect(consultedGame.value).toBe('iracing')
    selectGame('acc')
  })
})
