// PIP-794 (owner 13/12): simulators in watertight compartments. ACC keeps exactly what it had before the registry; an
// unknown game is never taken for ACC; adding a game (here a fake one) changes nothing for ACC.
import { describe, expect, it, vi } from 'vitest'
import { SIMULATORS, localSimulatorForSession, simulatorById } from '~/simulators/registry'
import { ALL_SECTIONS, type SimulatorModule } from '~/simulators/contracts'
import { accModule } from '~/simulators/acc/module'
import { GAME_OPTIONS, gameLogo } from '~/services/telemetry/gameCatalog'
import { gameSwitchDestination, tabsForGame } from '~/services/ui/gameSwitchDestination'
import { summaryTiming } from '~/services/telemetry/fuelHistorySummary'
import { formatCarName, formatTrackName } from '~/utils/telemetryFormat'

const TABS = ALL_SECTIONS.map(id => ({ id }))

describe('Simulator registry (PIP-794)', () => {
  it('keeps the game list, names and logos exactly as before for ACC and EVO', () => {
    expect(GAME_OPTIONS.slice(0, 2)).toEqual([
      { id: 'acc', label: 'ACC', name: 'Assetto Corsa Competizione', available: true, experimental: false, onlyWithLocalData: false },
      { id: 'evo', label: 'Assetto Corsa EVO', name: 'Assetto Corsa EVO', available: true, experimental: true, onlyWithLocalData: false },
    ])
    expect([gameLogo('acc'), gameLogo('evo'), gameLogo('iracing')]).toEqual(['/images/games/acc.png', '/images/games/evo.png', '/images/games/iracing.svg'])
  })

  it('gives ACC every tab and never moves it on a switch', () => {
    expect(tabsForGame(TABS, 'acc')).toEqual(TABS)
    expect(tabsForGame(TABS, 'evo')).toEqual(TABS)
    for (const path of ['/hud', '/dati', '/pitwall', '/spotter', '/piste', '/panoramica', '/sessioni']) expect(gameSwitchDestination(path, 'acc')).toBeNull()
    expect(gameSwitchDestination('/sessioni/abc', 'acc')).toBe('/sessioni')
    // Pages that are not tabs (home, profile, dev tools) never move ACC either.
    for (const path of ['/', '/profilo', '/training-overlay']) expect(gameSwitchDestination(path, 'acc')).toBeNull()
    expect(gameSwitchDestination('/piste/spa', 'acc')).toBe('/piste')
  })

  it('writes ACC names with the ACC catalog and keeps its bests on the ACC rules', () => {
    const meta = { track: 'spa', car: 'ferrari_296_gt3', trackVariant: null }
    expect(accModule.presentation.track(meta)).toBe(formatTrackName('spa'))
    expect(accModule.presentation.car(meta)).toBe(formatCarName('ferrari_296_gt3'))
    expect(accModule.presentation.bestWithoutValidLaps).toBe(false)
    expect(accModule.timing).toBeUndefined() // ACC keeps its own fuel-history path in summaryTiming
    // ACC's own path (fuel history, then the summary's fields) as before the registry.
    expect(summaryTiming({ best_qualy_ms: 1, best_session_race_ms: 3, best_race_ms: 2 } as never, 'acc')).toEqual({ qualyMs: 1, raceMs: 3 })
  })

  it('never takes an unknown game for ACC', () => {
    expect(simulatorById('rf2')).toBeNull()
    expect(simulatorById(null)).toBeNull()
    expect(tabsForGame(TABS, 'rf2')).toEqual(TABS) // unknown: nothing hidden, nothing added
    expect(localSimulatorForSession('20261207_190146')).toBeNull() // an ACC session id is no local game's
    expect(localSimulatorForSession('iracing_20261207_190146')?.id).toBe('iracing')
  })

  it('adds a game without touching ACC (a fake simulator)', () => {
    const fake: SimulatorModule = {
      id: 'fakesim', label: 'Fake', name: 'Fake Sim', experimental: true, logo: null, visibility: 'withLocalData',
      sections: ['sessioni'], sessionSource: 'local', localSessionPrefix: 'fakesim_',
      presentation: { track: m => `F:${m.track}`, car: m => `F:${m.car}`, bestWithoutValidLaps: true },
      timing: () => ({ qualyMs: 7, raceMs: 8 }),
    }
    const list = [...SIMULATORS, fake]
    expect(simulatorById('fakesim', list)).toBe(fake)
    expect(simulatorById('acc', list)).toBe(accModule) // ACC's module is the same object, untouched
    expect(localSimulatorForSession('fakesim_1', list)).toBe(fake)
    expect(localSimulatorForSession('20261207_190146', list)).toBeNull()
    expect(SIMULATORS.map(s => s.id)).toEqual(['acc', 'evo', 'iracing', 'lmu']) // the real registry: the fake is not in it (PIP-795 added LMU)
  })

  it('keeps every game in its own sections', () => {
    for (const s of SIMULATORS) for (const section of s.sections) expect(ALL_SECTIONS).toContain(section)
    expect(simulatorById('iracing')!.sections).toEqual(['panoramica', 'sessioni'])
  })
})

describe('Watertight references (PIP-794, Sol 13/12)', () => {
  it('refuses a pasted session link of another game', async () => {
    const { ref } = await import('vue')
    const { useLapChoice } = await import('~/composables/useLapChoice')
    const { useReferenceLibrary } = await import('~/composables/useReferenceLibrary')
    const trace = { gameId: 'acc', track: 'spa', car: 'bmw', variant: null } as never
    const traces = ref({ a: trace })
    const lapId = ref('a')
    const getToken = vi.fn(async () => null)
    const entries = ref([])
    const library = useReferenceLibrary({ entries, traces, sessionToken: () => null } as never)
    const choice = useLapChoice({ entries, traces, lapId, refId: ref(''), library, sessionToken: () => null, pilotUid: () => null, myUid: () => 'me',
      sessionType: () => null, bridge: () => null, deps: { getToken },
      readSession: async () => ({ sessionToken: '20261207_190146', track: 'spa', game: 'evo' }) } as never)
    const out = await choice.source.resolveLink('https://app.racercore.app/sessioni/s1?userId=me')
    // Refused for the game itself, before any lap archive is asked (Astra 13/12: an auth error must not pass for it).
    const { t } = (await import('~/i18n')).useI18n()
    expect(out).toEqual({ state: 'error', message: t('telemetry.sharedLap.otherGame') })
    expect(getToken).not.toHaveBeenCalled()
  })
})

describe('AC EVO lap telemetry on this PC (PIP-797)', () => {
  it('reads EVO laps through the shared local calls with the game named, and keeps their validity', async () => {
    const { evoModule } = await import('~/simulators/evo/module')
    const { localLapSource } = await import('~/services/telemetry/lapSources')
    const session = { sessionId: 'evo-1', sessionToken: '20261213_200507', fileName: '', meta: { gameId: 'evo' }, summary: {},
      laps: [{ lap_number: 2, lap_time_ms: 60000, validity: 'valid', file: 'a.json.gz' }, { lap_number: 3, lap_time_ms: 61000, validity: 'invalid', file: 'b.json.gz' }] }
    const bridge = { localGameListSessions: vi.fn(async () => [session]), localGameReadLap: vi.fn(async () => ({ ok: 1 })) }
    expect(await evoModule.local!.list(bridge)).toEqual([session])
    expect(bridge.localGameListSessions).toHaveBeenCalledWith('evo')
    const source = localLapSource('evo', evoModule.local!, bridge, null)
    const laps = await source.list('20261213_200507')
    expect(laps.map(l => [l.id, l.valid])).toEqual([['evo:a.json.gz', true], ['evo:b.json.gz', false]])
    await source.read(laps[0]!)
    expect(bridge.localGameReadLap).toHaveBeenCalledWith('evo', 'a.json.gz')
    expect(await evoModule.local!.list({})).toEqual([]) // an older program: no EVO laps, no error
    expect(evoModule.sessionSource).toBe('cloud') // its sessions stay the cloud ones
  })
})

describe('EVO lap rows (PIP-797, Astra 13/12)', () => {
  it('open the Telemetria only for a lap whose own trace is on this PC; ACC unchanged', async () => {
    const { lapOpensTelemetry } = await import('~/services/session-detail/recordedSessionAdapter')
    const traceLaps = new Set([2, 3])
    expect([1, 2, 3].map(n => lapOpensTelemetry({ hidden: false, evo: true, traceLaps }, n))).toEqual([false, true, true])
    expect(lapOpensTelemetry({ hidden: true, evo: true, traceLaps }, 2)).toBe(false)
    expect(lapOpensTelemetry({ hidden: false, evo: false, traceLaps: new Set() }, 1)).toBe(true) // ACC: every lap, as before
  })
})

describe('Le Mans Ultimate (PIP-795, owner 13/12)', () => {
  it('is a local game with its own sessions, logo, two sections and its own words', async () => {
    const { simulatorById, localSimulatorForSession } = await import('~/simulators/registry')
    const lmu = simulatorById('lmu')!
    expect(lmu).toMatchObject({ sessionSource: 'local', localSessionPrefix: 'lmu_', logo: '/images/games/lmu.svg', detailTexts: 'sessionDetail.lmu' })
    expect(lmu.sections).toEqual(['panoramica', 'sessioni'])
    expect(localSimulatorForSession('lmu_20261206_121252')?.id).toBe('lmu')
    expect(localSimulatorForSession('iracing_20261206_121252')?.id).toBe('iracing')
    const bridge = { localGameListSessions: vi.fn(async () => []), localGameInstalled: vi.fn(async () => true) }
    expect(await lmu.local!.installed!(bridge)).toBe(true)
    expect(bridge.localGameInstalled).toHaveBeenCalledWith('lmu')
    expect(await lmu.local!.installed!({})).toBe(false) // an older program
    expect(lmu.timing!({ best_qualy_ms: 94200, best_race_ms: null } as never)).toEqual({ qualyMs: 94200, raceMs: null })
  })

  it('a lap with its time only (results files) is in the table but never offered as telemetry', async () => {
    const { localLapSource } = await import('~/services/telemetry/lapSources')
    const { lmuModule } = await import('~/simulators/lmu/module')
    const session = { sessionId: 'lmu_1', sessionToken: 't', fileName: 'a.xml', meta: {}, summary: {},
      laps: [{ lap_number: 2, lap_time_ms: 94500, validity: 'unknown', file: null }, { lap_number: 3, lap_time_ms: 94000, validity: 'valid', file: 't/lmu_lap_t_L003_94000ms.json.gz' }] }
    const laps = await localLapSource('lmu', lmuModule.local!, {}, session as never).list('t')
    expect(laps.map(l => l.id)).toEqual(['lmu:t/lmu_lap_t_L003_94000ms.json.gz'])
  })
})
