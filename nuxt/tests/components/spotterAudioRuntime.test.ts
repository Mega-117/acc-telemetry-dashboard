// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'
import SpotterAudio from '~/pages/spotter-audio-runtime.vue'
import { commonFastPresentation } from '~/services/telemetry/commonFastPresentation'
import { defaultSpotterGroups } from '~/services/spotter/spotterGroups'

const mocks = vi.hoisted(() => ({ fast: {} as any, live: {} as any, settings: {} as any, played: [] as string[] }))
vi.mock('~/composables/useFastStatePoller', () => ({ useFastStatePoller: () => ({ fastState: mocks.fast, startFastStatePolling() {}, stopFastStatePolling() {} }) }))
vi.mock('~/composables/useLiveStatePoller', () => ({ useLiveStatePoller: () => ({ liveLap: mocks.live, startLiveStatePolling() {}, stopLiveStatePolling() {} }) }))
vi.mock('~/composables/useCoachStatePoller', () => ({ useCoachStatePoller: () => ({ coachState: { value: null }, startCoachStatePolling() {}, stopCoachStatePolling() {} }) }))
vi.mock('~/composables/useFirebaseAuth', () => ({ useFirebaseAuth: () => ({ canEnterApp: { value: true }, isSecondaryLocalRuntime: { value: true }, isLocalRuntimeAttested: { value: true } }) }))
// The coach logic keeps its tests: here the 06/11 switch is on.
vi.mock('~/composables/useSpotterVoiceSettings', () => ({ ADAPTIVE_COACH_AVAILABLE: true, useSpotterVoiceSettings: () => mocks.settings }))
vi.mock('~/composables/usePublicPath', () => ({ usePublicPath: () => ({ getPublicPath: (path: string) => path }) }))
vi.mock('~/composables/useVoiceLabRuntime', () => ({ useVoiceLabRuntime: () => ({ readVoicePoints: async () => ({ points: [] }) }) }))
vi.mock('~/services/spotter/trackVoiceReferenceChanges', () => ({ subscribeTrackVoiceReferencesChanged: () => () => {} }))

// User 28/11: lap times are composed from pieces into one clip, in the lap's place in the queue. Here
// each piece fetched becomes a tiny WAV and the joined clip is played as 'blob:' + the pieces it joined.
const INVALID = '/voice/qualifying/time-invalid-if_sara.wav'
// (owner 05/12: 1:00-3:59 in two pieces, "uno, ventotto," + "punto quattro."; four pieces otherwise)
const pieceList = (min: number | null, sec: number, tenth: number, voice = 'if_sara') => (min && min >= 1 && min <= 3)
  ? [`/voice/qualifying/time-ms-${min}-${String(sec).padStart(2, '0')}-${voice}.wav`, `/voice/qualifying/time-pt-${tenth}-${voice}.wav`]
  : [...(min ? [`/voice/qualifying/time-min-${min}-${voice}.wav`] : []), `/voice/qualifying/time-sec-${sec}-${voice}.wav`,
    `/voice/qualifying/time-point-${voice}.wav`, `/voice/qualifying/time-tenth-${tenth}-${voice}.wav`]
/** The one clip played for a lap: its pieces joined ("giro non valido" first when invalid). */
const pieces = (min: number | null, sec: number, tenth: number, invalid = false) => [[...(invalid ? [INVALID] : []), ...pieceList(min, sec, tenth)].join('+')]
const LAP = pieces(1, 41, 9)   // 101_900 ms = 1:41.9
let app: ReturnType<typeof createApp>
let host: HTMLElement
let targetUpdate: (settings: any) => void
let removeTargetListener: ReturnType<typeof vi.fn>
async function settle() { for (let i = 0; i < 30; i++) await nextTick() }
async function feed(lap: number, session: string, valid = true, time = 101_900) {
  mocks.fast.value = {
    isFresh: true, isLive: true, sessionType: 0, lapsCompleted: lap,
    context: { sessionUid: session, track: session === 'A' ? 'Spa' : 'Imola', sessionType: 0, sessionIndex: 0 },
    info: { lapsCompleted: lap, lastLapTimeMs: time, lastLapValid: valid }, lastLapTimeMs: time,
    tyreSetup: { pressureRecommendation: { sessionId: session, stintNumber: 1,
      completedLaps: lap, sourceCompletedLaps: lap, status: lap === 3 ? 'ready' : 'waiting_for_laps',
      eligible: lap === 3, needsAdjustment: lap === 3 } },
  }
  await settle()
}
beforeEach(() => {
  localStorage.clear()
  mocks.fast = ref({ isFresh: false, tyreSetup: { pressureRecommendation: null } })
  mocks.live = ref({ lapsCompleted: null, track: null }) // live poller never reports crossings
  mocks.played = []
  mocks.settings = { targetLapVoiceEnabled: ref(true), selectedVoice: ref('if_sara'), coachEnabled: ref(true), pressureWarningsEnabled: ref(true), spotterRadioEnabled: ref(true), spotterGroups: ref(defaultSpotterGroups()), boxProposalsEnabled: ref(true),
    referencesEnabled: ref(false), adaptiveCoachEnabled: ref(false), adaptiveCoachMode: ref('all'),
    lapTimeSessionModes: ref(['practice']), pressureWarningSessionModes: ref(['practice']),
    referenceSessionModes: ref(['practice']), adaptiveCoachSessionModes: ref(['practice']),
    targetLapSessionModes: ref(['practice', 'qualify', 'race']), load() {} }
  // Each piece is a 1-sample WAV whose sample encodes the piece's position in `pieceIndex`, so the
  // played clip says exactly which pieces it joined, in which order.
  const fetchedOrder: string[] = []
  vi.stubGlobal('fetch', async (path: string) => {
    fetchedOrder.push(path)
    const b = new ArrayBuffer(46); const v = new DataView(b); const w = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)) }
    w(0, 'RIFF'); v.setUint32(4, 38, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
    v.setUint32(24, 24000, true); v.setUint32(28, 48000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, 2, true)
    v.setInt16(44, fetchedOrder.length, true)
    return new Response(b)
  })
  // Compositions run one at a time (the queue is sequential): a clip is the pieces fetched since the
  // previous one, joined by '+'.
  let consumed = 0
  URL.createObjectURL = (() => { const joined = fetchedOrder.slice(consumed); consumed = fetchedOrder.length; return joined.join('+') }) as any
  URL.revokeObjectURL = (() => {}) as any
  vi.stubGlobal('definePageMeta', () => {})
  vi.stubGlobal('useHead', () => {})
  vi.stubGlobal('Audio', class {
    duration = 0.01; onended: (() => void) | null = null; onerror = null; ondurationchange = null
    constructor(public path: string) {}
    async play() { mocks.played.push(this.path); queueMicrotask(() => this.onended?.()) }
    pause() {}
  })
  removeTargetListener = vi.fn()
  ;(window as any).electronAPI = {
    infoTargetGetSettings: async () => ({ active: false, targetTimeMs: null, toleranceMs: 500 }),
    onInfoTargetSettings: (callback: (settings: any) => void) => { targetUpdate = callback; return removeTargetListener },
  }
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp(SpotterAudio); app.mount(host)
})

it.each([true, false])('repeats a DT at the line only when a fragment failed (%s)', async (fail) => {
  vi.stubGlobal('Audio', class {
    duration = 0.01; onended: (() => void) | null = null; onerror = null; ondurationchange = null
    constructor(public path: string) {}
    async play() {
      mocks.played.push(this.path)
      if (fail && this.path.includes('spNum44')) throw new Error('missing fragment')
      queueMicrotask(() => this.onended?.())
    }
    pause() {}
  })
  const frame = (id: string, parts: string[], previousPenaltyId?: string) => ({
    isFresh: true, isLive: true, sessionType: 2, lapsCompleted: 4,
    context: { sessionUid: 'R', track: 'Spa', sessionType: 2, sessionIndex: 0 },
    info: { lapsCompleted: 4, lastLapTimeMs: null, lastLapValid: true }, lastLapTimeMs: null,
    tyreSetup: { pressureRecommendation: null },
    spotterEpisodes: [{ id, kind: 'penalty', previousPenaltyId, parts, at: Date.now() / 1000 - 1,
      ttlS: 8, session: 'race', decision: 'announce', reason: 'race' }],
  })
  mocks.fast.value = frame('dt-1', ['spPenDtPit', 'spNum44']); await settle()
  expect(mocks.played).toHaveLength(2)
  mocks.fast.value = frame('dt-2', ['spPenDtPit'], 'dt-1'); await settle()
  expect(mocks.played).toHaveLength(fail ? 3 : 2)
})
afterEach(() => { app.unmount(); expect(removeTargetListener).toHaveBeenCalledOnce(); delete (window as any).electronAPI; host.remove(); vi.unstubAllGlobals() })

it('plays each lap and then third-lap pressure across server/track changes without live-state crossings', async () => {
  for (const session of ['A', 'B']) for (let lap = 0; lap <= 3; lap++) await feed(lap, session)
  expect(mocks.played).toEqual(Array.from({ length: 2 }, () => [
    ...LAP, ...LAP,
    ...LAP, '/voice/qualifying/pressureAdjustmentNeeded-if_sara.wav',
  ]).flat())
  await feed(3, 'B')
  expect(mocks.played).toHaveLength(8)
})
it('user 28/11: any time is said as ONE clip (no more 1:20-2:30 range); an invalid lap is called invalid first', async () => {
  await feed(0, 'A'); await feed(1, 'A', false)
  await feed(2, 'A', true, 170_000); await feed(3, 'A', false, 170_000); await feed(4, 'A', true, 70_000)
  expect(mocks.played.filter(path => !path.includes('pressureAdjustmentNeeded'))).toEqual([
    ...pieces(1, 41, 9, true), ...pieces(2, 50, 0), ...pieces(2, 50, 0, true), ...pieces(1, 10, 0),
  ])
  expect(mocks.played.some(path => path.includes('/time-num-') || path.includes('/time-e-') || path.includes('/lap-time-'))).toBe(false)
})
it('Codex 28/11: a lap time whose pieces cannot be fetched says nothing, and the next voice still plays', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 404 }))
  targetUpdate({ active: true, targetTimeMs: 101_900, toleranceMs: 500, keepBetweenSessions: false })
  await feed(2, 'A'); await feed(3, 'A')
  expect(mocks.played).toEqual(['/voice/qualifying/pressureAdjustmentNeeded-if_sara.wav', '/voice/qualifying/targetInside-if_sara.wav'])
})
it('pressure still speaks when lap times are disabled', async () => {
  mocks.settings.coachEnabled.value = false
  await feed(0, 'A'); await feed(1, 'A'); await feed(2, 'A'); await feed(3, 'A')
  expect(mocks.played).toEqual(['/voice/qualifying/pressureAdjustmentNeeded-if_sara.wav'])
})

it('announces a normalized non-ACC lap through the real audio component without pressure rules', async () => {
  for (let lap = 0; lap <= 2; lap++) {
    mocks.fast.value = { tyreSetup: { pressureRecommendation: null }, ...commonFastPresentation({
      gameId: 'synthetic', sessionId: 'common-one', connected: true, fresh: true, lifecycle: 'live', sessionKind: 'practice',
      identity: { track: 'Spa', car: 'EV', variant: null }, capabilities: { lap_timing: true, lap_validity: true },
      fields: { lap_count: { value: lap, availability: 'available', unit: 'count' },
        last_lap_time: { value: 101900, availability: 'available', unit: 'ms' },
        last_lap_valid: { value: 1, availability: 'available', unit: 'boolean' } },
    }) }
    await settle()
  }
  expect(mocks.played).toEqual([...LAP, ...LAP])
})

it('target broadcasts beat an older initial IPC response and work independently of lap/pressure voice', async () => {
  // Sent while the initial async get is pending: the older inactive snapshot must not win.
  targetUpdate({ active: true, targetTimeMs: 101_900, toleranceMs: 500, keepBetweenSessions: false })
  mocks.settings.coachEnabled.value = false
  mocks.settings.pressureWarningsEnabled.value = false
  await feed(0, 'A'); await feed(1, 'A'); await feed(1, 'A')
  await feed(2, 'A', true, 102_401); await feed(3, 'A', false)
  expect(mocks.played).toEqual(['/voice/qualifying/targetInside-if_sara.wav', '/voice/qualifying/targetOutside-if_sara.wav'])
  mocks.settings.targetLapVoiceEnabled.value = false; await feed(4, 'A')
  mocks.settings.targetLapVoiceEnabled.value = true; await feed(4, 'A')
  expect(mocks.played).toHaveLength(2)
  mocks.settings.selectedVoice.value = 'im_nicola'; await feed(5, 'A')
  expect(mocks.played.at(-1)).toBe('/voice/qualifying/targetInside-im_nicola.wav')
  targetUpdate({ active: false, targetTimeMs: null, toleranceMs: 500 }); await feed(6, 'A')
  expect(mocks.played).toHaveLength(3)
})
it('mounted audio queues target after the lap and same-frame pressure warning', async () => {
  targetUpdate({ active: true, targetTimeMs: 101_900, toleranceMs: 500, keepBetweenSessions: false })
  await feed(2, 'A'); await feed(3, 'A')
  expect(mocks.played).toEqual([
    ...LAP,
    '/voice/qualifying/pressureAdjustmentNeeded-if_sara.wav',
    '/voice/qualifying/targetInside-if_sara.wav',
  ])
})
it('PIP-774: the real audio window plays a spotter call clip by clip, once; muted by session; records every decision', async () => {
  const recorded = () => JSON.parse(localStorage.getItem('acc.voice-runtime-diagnostics.v1') || '[]') as any[]
  const frame = (id: string, extra: Record<string, unknown> = {}) => ({
    isFresh: true, isLive: true, sessionType: 2, lapsCompleted: 4,
    context: { sessionUid: 'R', track: 'Spa', sessionType: 2, sessionIndex: 0 },
    info: { lapsCompleted: 4, lastLapTimeMs: null, lastLapValid: true }, lastLapTimeMs: null,
    tyreSetup: { pressureRecommendation: null },
    spotterEpisodes: [{ id, kind: 'rival_change', parts: ['spDavantiOra', 'spNum23'], at: Date.now() / 1000 - 1, ttlS: 8,
      session: 'race', decision: 'announce', reason: 'race', ...extra }],
  })
  mocks.fast.value = frame('spotter-t-1'); await settle()
  mocks.fast.value = { ...frame('spotter-t-1') }; await settle()
  expect(mocks.played).toEqual(['/voice/spotter-radio/spDavantiOra-if_sara.ogg', '/voice/spotter-radio/spNum23-if_sara.ogg'])
  mocks.fast.value = frame('spotter-t-2', { kind: 'pressure_loss', parts: ['pressureLossRR'] }); await settle()
  // Since 29/11 every spotter call is played from the spotter catalogue (all voices), pressure losses too.
  expect(mocks.played.at(-1)).toBe('/voice/spotter-radio/pressureLossRR-if_sara.ogg')
  mocks.settings.spotterRadioEnabled.value = false
  mocks.fast.value = frame('spotter-t-3', { kind: 'damage_light', parts: ['spDannoLieveAnt'] }); await settle()
  mocks.fast.value = frame('spotter-t-4', { session: 'qualify', decision: 'silent', reason: 'qualify_flying' }); await settle()
  expect(mocks.played).toHaveLength(3)
  const decisions = recorded().filter(event => event.kind === 'spotter_decision')
  expect(decisions.map(event => [event.correlationId, event.outcome])).toEqual([
    ['spotter-t-1', 'announce'], ['spotter-t-2', 'announce'], ['spotter-t-3', 'muted'], ['spotter-t-4', 'silent'],
  ])
  expect(decisions.every(event => event.source === 'spotter')).toBe(true)
})
it('PIP-774: a call the logger withdraws is never played; grave damage waits for the entire active sentence', async () => {
  const frame = (episodes: Record<string, unknown>[], withdrawn: string[] = []) => ({
    isFresh: true, isLive: true, sessionType: 2, lapsCompleted: 4,
    context: { sessionUid: 'R', track: 'Spa', sessionType: 2, sessionIndex: 0 },
    info: { lapsCompleted: 4, lastLapTimeMs: null, lastLapValid: true }, lastLapTimeMs: null,
    tyreSetup: { pressureRecommendation: null }, spotterWithdrawn: withdrawn,
    spotterEpisodes: episodes.map(extra => ({ kind: 'rival_change', parts: ['spDavantiOra', 'spNum44'], at: Date.now() / 1000 - 1,
      ttlS: 8, session: 'race', decision: 'announce', reason: 'race', ...extra })),
  })
  mocks.fast.value = frame([{ id: 'w-1' }], ['w-1']); await settle()
  expect(mocks.played).toEqual([])
  const paused: string[] = []
  let finish!: () => void
  vi.stubGlobal('Audio', class {
    duration = 5; onended: (() => void) | null = null; onerror = null; ondurationchange = null
    constructor(public path: string) {}
    async play() { mocks.played.push(this.path); finish = () => this.onended?.() }
    pause() { paused.push(this.path) }
  })
  mocks.fast.value = frame([{ id: 'w-2', kind: 'slow_sector', parts: ['spPerdiNel', 'spSettore2'] }]); await settle()
  mocks.fast.value = frame([{ id: 'w-3', kind: 'damage_grave', parts: ['spDannoGraveSosp'] }]); await settle()
  expect(paused).toEqual([])
  expect(mocks.played).toEqual(['/voice/spotter-radio/spPerdiNel-if_sara.ogg'])
  finish(); await settle()
  expect(mocks.played.at(-1)).toBe('/voice/spotter-radio/spSettore2-if_sara.ogg')
  finish(); await settle()
  expect(mocks.played.at(-1)).toBe('/voice/spotter-radio/spDannoGraveSosp-if_sara.ogg')
  finish(); await settle()
})

it('RC13 mounted player drops an orphan clear, accepts a matching one and resets on session change', async () => {
  mocks.settings.spotterGroups.value.side = true
  const send = async (id: string, clip: string, sessionUid = 'R') => {
    mocks.fast.value = {
      isFresh: true, isLive: true, sessionType: 2, lapsCompleted: 4,
      context: { sessionUid, track: 'Spa', sessionType: 2, sessionIndex: 0 },
      info: { lapsCompleted: 4, lastLapTimeMs: null, lastLapValid: true }, lastLapTimeMs: null,
      tyreSetup: { pressureRecommendation: null },
      spotterEpisodes: [{ id, kind: 'side_by_side', parts: [clip], at: Date.now() / 1000 - 1,
        ttlS: 8, session: 'race', decision: 'announce', reason: 'race' }],
    }
    await settle()
  }
  await send('orphan', 'spLiberaDestra')
  expect(mocks.played).toEqual([])
  expect(JSON.parse(localStorage.getItem('acc.voice-runtime-diagnostics.v1') || '[]'))
    .toContainEqual(expect.objectContaining({ kind: 'spotter_dropped', outcome: 'unheard' }))
  await send('car', 'spMacchinaDestra')
  await send('clear', 'spLiberaDestra')
  await send('car2', 'spMacchinaDestra')
  await send('new', 'spLiberaDestra', 'Q')
  expect(mocks.played.map(p => p.split('/').pop()?.split('-')[0])).toEqual(['spMacchinaDestra', 'spLiberaDestra', 'spMacchinaDestra'])
})
