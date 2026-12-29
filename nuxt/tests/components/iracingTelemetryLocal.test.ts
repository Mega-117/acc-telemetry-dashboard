// @vitest-environment jsdom
// PIP-793 (Codex and Sol 13/12): an iRacing session's Telemetria reads its laps from this PC and sends nothing online,
// signed in or not: no other drivers, no coach laps, no archive. Its laps have unknown validity: "Tu" is the fastest.
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('~/composables/usePublicPath', () => ({ usePublicPath: () => ({ getPublicPath: (path: string) => path }) }))
import { setLocale } from '~/i18n'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'

vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ currentUser: ref({ uid: 'me', getIdToken: async () => 'token' }) }) }))
vi.mock('~/composables/useTrackEdges', () => ({ useTrackEdges: () => ref(null) }))
vi.mock('~/repositories/publicProfileRepository', () => ({ loadPublicNickname: vi.fn(async () => 'Marco') }))

import SessionAnalysisPanel from '~/components/session-detail/analysis/SessionAnalysisPanel.vue'
import { localLapSource } from '~/services/telemetry/lapSources'
import { iracingModule } from '~/simulators/iracing/module'

const TOKEN = '20261208_132700'
function rawLap(lapTime: number) {
  const n = 600
  const speed = Array.from({ length: n }, (_, i) => 150 + 50 * Math.sin(i / 12))
  return { schema: 'racercore.laptrace.v1', grid_step_m: 2,
    meta: { game_id: 'iracing', track: 'Summit Point Raceway', car: 'Mazda MX-5 Cup', source: 'iracing-ibt', lap_time_s: lapTime, complete: true, valid: null, recorded_at: TOKEN,
      extra: { validity: 'unknown', session_token: TOKEN } },
    channels: { time_s: Array.from({ length: n }, (_, i) => i / (n - 1) * lapTime), speed_kmh: speed, brake_pct: speed.map(() => 0), throttle_pct: speed.map(() => 100),
      pos_x: speed.map((_, i) => Math.cos(i / 95) * 300), pos_z: speed.map((_, i) => Math.sin(i / 95) * 300) } }
}
// The fastest lap comes first: the last lap (the fallback) is the slow one.
const files = [`${TOKEN}/iracing_lap_${TOKEN}_L001_84137ms.json.gz`, `${TOKEN}/iracing_lap_${TOKEN}_L002_91569ms.json.gz`]

afterEach(() => { delete (window as any).electronAPI; vi.unstubAllGlobals() })
setLocale('it')

describe('iRacing Telemetria stays on this PC (PIP-793)', () => {
  it('opens with no online request and the fastest lap as Tu', async () => {
    const fetchSpy = vi.fn(async () => { throw new Error('must not be called') })
    vi.stubGlobal('fetch', fetchSpy)
    // The PC's own lap list is full (40): the lap picker would then ask the online archive for older laps.
    const full = Array.from({ length: 40 }, (_, i) => ({ id: `s__f/lap_20261101_1000${String(i).padStart(2, '0')}_L001_90000ms.json.gz` }))
    const noteFeatureUse = vi.fn()
    ;(window as any).electronAPI = { listLapTraces: vi.fn(async () => full), readLapTrace: vi.fn(), noteFeatureUse }
    const bridge = {
      iracingListSessions: async () => [{ sessionId: `iracing_${TOKEN}`, sessionToken: TOKEN, fileName: 'x.ibt', meta: {}, summary: {},
        laps: [{ lap_number: 1, lap_time_ms: 84137, file: files[0]! }, { lap_number: 2, lap_time_ms: 91569, file: files[1]! }] }],
      iracingReadLap: async (file: string) => rawLap(file.includes('L001') ? 84.137 : 91.569),
    }
    const view = mount(SessionAnalysisPanel, {
      props: { sessionToken: TOKEN, laps: [{ lap_number: 1, lap_time_ms: 84137, is_valid: null }, { lap_number: 2, lap_time_ms: 91569, is_valid: null }], lapSource: localLapSource('iracing', iracingModule.local!, bridge) },
      global: { stubs: { AnalysisMap: true, AnalysisCharts: true, AnalysisCar: true, teleport: true } },
    })
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 0))
    await flushPromises()
    expect(fetchSpy).not.toHaveBeenCalled()
    const you = view.find('.lap-pill--you')
    expect(you.text()).toContain('1:24.137') // the fastest of two laps of unknown validity, not the last one
    // Riferimento → Cambia → I miei giri (the PC's list is full): still nothing online.
    await view.find('.lap-pill--ref .lap-pill__change').trigger('click')
    await flushPromises()
    const mine = view.findAll('.choice-dialog button').find(b => b.text().includes('I miei giri'))
    expect(mine).toBeTruthy()
    await mine!.trigger('click')
    await flushPromises()
    await new Promise(resolve => setTimeout(resolve, 0))
    await flushPromises()
    // PIP-794: the picker names the game: the PC's lap archive is ACC's and answers nothing for iRacing.
    expect((window as any).electronAPI.listLapTraces).toHaveBeenCalledWith(expect.objectContaining({ game: 'iracing' }))
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(noteFeatureUse).not.toHaveBeenCalled() // nothing for the diagnostic journal either (Sol 13/12)
    view.unmount()
    const { noteFeatureUse: note } = await import('~/services/usage/featureUseNote')
    note({ event: 'laps.segments' } as never)
    expect(noteFeatureUse).toHaveBeenCalledTimes(1) // leaving the page gives the notes back
  })
})

describe('Watertight simulators in the Telemetria (PIP-794)', () => {
  it('asks the PC for its own laps always naming the game, and never compares a lap of another game', async () => {
    const { listOwnLaps, listFastestLaps } = await import('~/services/telemetry/lapSources')
    const calls: unknown[] = []
    const bridge = { listLapTraces: async (f: unknown) => { calls.push(f); return [] }, readLapTrace: async () => null }
    await listOwnLaps(bridge, 'Spa', 'ferrari_296_gt3', 'acc')
    await listFastestLaps(bridge, { track: 'Spa', car: 'ferrari_296_gt3', game: 'acc', exceptSessionToken: null, limit: 3 })
    expect(calls).toEqual([{ track: 'Spa', car: 'ferrari_296_gt3', game: 'acc' },
      { track: 'Spa', game: 'acc', fastest: true, limit: 3, car: 'ferrari_296_gt3' }])
  })
})

describe('sameGame (PIP-794)', () => {
  it('compares only laps of the same game', async () => {
    const { sameGame } = await import('~/services/telemetry/lapChoice')
    expect(sameGame({ gameId: 'acc' }, { gameId: 'acc' })).toBe(true)
    expect(sameGame({ gameId: 'acc' }, { gameId: 'iracing' })).toBe(false)
    expect(sameGame({ gameId: 'evo' }, { gameId: 'acc' })).toBe(false)
    expect(sameGame(null, { gameId: 'acc' })).toBe(false)
  })
})
