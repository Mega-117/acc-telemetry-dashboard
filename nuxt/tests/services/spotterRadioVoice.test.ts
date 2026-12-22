import { describe, expect, it, vi } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  RECAP_CLIP_OVERLAP_S,
  createSpotterVoiceState,
  createSidePlaybackState,
  createPenaltyPlaybackState,
  decideSpotterEpisodes,
  spotterClipPath,
  spotterCutsIn,
  spotterDropReason,
  spotterIsEnglish,
  SPOTTER_VOICES,
  spotterSentenceGate,
  spotterStillPlayable,
} from '../../app/services/spotter/spotterRadioVoice'

it('allows a two-lap replacement unless the previous DT was actually played', () => {
  const playback = createPenaltyPlaybackState()
  expect(playback.allowed('spotter-a-10')).toBe(true)
  const [replacement] = episodes(wire({ kind: 'penalty', previous_penalty_id: 'spotter-a-10', parts: ['spPenDtPit'] }))
  expect(replacement?.previousPenaltyId).toBe('spotter-a-10')
  playback.completed('spotter-a-10')
  expect(playback.allowed('spotter-a-10')).toBe(false)
  expect(playback.allowed('spotter-a-11')).toBe(true)
  expect(playback.allowed(undefined)).toBe(true)
})
import { normalizeSpotterEpisodes, normalizeSpotterWithdrawn, refusedSpotterEpisodes, SPOTTER_MAX_PARTS } from '../../app/services/sim/acc/fastStateAdapter'
import spotterRadio from '../../app/config/spotterRadio.json'
import { voiceScript } from '../../app/config/voiceScript'

// PIP-774: the wire shape written by logger_core/spotter/director.py.
const wire = (overrides: Record<string, unknown> = {}) => ({
  id: 'spotter-ab12cd34-1', seq: 1, kind: 'rival_change', parts: ['spDavantiOra', 'spNum23'], decision: 'announce',
  reason: 'race', priority: 4, session: 'race', at: 1003, ttl_s: 8, lap: 4, spline: 0.4, ...overrides,
})
const episodes = (...items: Record<string, unknown>[]) => normalizeSpotterEpisodes({ episodes: items })
const context = { enabled: true, canRun: true, nowSec: 1004 }

describe('spotter radio, audio side (PIP-774)', () => {
  it('a race call becomes one Sara clip per part, in order, then never again', () => {
    const state = createSpotterVoiceState(null)
    const [decision] = decideSpotterEpisodes(state, episodes(wire()), context)
    expect(decision!.outcome).toBe('announce')
    expect(decision!.cues.map(cue => cue.path)).toEqual([
      '/voice/spotter-radio/spDavantiOra-if_sara.ogg', '/voice/spotter-radio/spNum23-if_sara.ogg'])
    expect(decision!.cues.every(cue => cue.source === 'spotter' && cue.correlationId === 'spotter-ab12cd34-1')).toBe(true)
    expect(decideSpotterEpisodes(state, episodes(wire()), context)).toEqual([])
  })

  it('pressure-loss clips are spotter clips, in the voice of the call (iniziativa 29/11)', () => {
    expect(spotterClipPath('pressureLossRR')).toBe('/voice/spotter-radio/pressureLossRR-if_sara.ogg')
    expect(spotterClipPath('spNum23', 'am_michael')).toBe('/voice/spotter-radio/spNum23-am_michael.ogg')
    expect(spotterClipPath('spNum23', 'unknown')).toBe('/voice/spotter-radio/spNum23-if_sara.ogg')
  })

  it('the voice is fixed per call and English voices read the English catalogue', () => {
    const [d] = decideSpotterEpisodes(createSpotterVoiceState(null), episodes(wire({ session: 'qualify', parts: ['spAutoLente'] })),
      { ...context, voice: 'af_heart' })
    expect(d?.voice).toBe('af_heart')
    expect(d?.cues[0]?.path).toBe('/voice/spotter-radio/spAutoLente-af_heart.ogg')
    expect(spotterIsEnglish('af_heart') && spotterIsEnglish('am_michael') && !spotterIsEnglish('im_nicola')).toBe(true)
    const en = (spotterRadio as { clipsEn: Record<string, string> }).clipsEn
    expect(Object.keys(en).sort()).toEqual(Object.keys(spotterRadio.clips).sort())
  })

  // Owner 09/12: only the session recap runs its clips together.
  it('recap clips carry the 0.1 s overlap, other calls do not', () => {
    const [recap] = decideSpotterEpisodes(createSpotterVoiceState(null),
      episodes(wire({ session: 'qualify', kind: 'recap_temps', parts: ['spAria18', 'spAsfalto15'] })), context)
    expect(recap?.cues.map(c => c.earlyEndS)).toEqual([RECAP_CLIP_OVERLAP_S, RECAP_CLIP_OVERLAP_S])
    expect(RECAP_CLIP_OVERLAP_S).toBe(0.1)
    const [other] = decideSpotterEpisodes(createSpotterVoiceState(null), episodes(wire({ session: 'qualify', parts: ['spAutoLente'] })), context)
    expect(other?.cues[0]?.earlyEndS).toBeUndefined()
  })

  it('the Spotter beta switch off is the mute: recorded, nothing queued, not replayed when switched on', () => {
    const state = createSpotterVoiceState(null)
    const [muted] = decideSpotterEpisodes(state, episodes(wire({ session: 'qualify', parts: ['spAutoLente'] })),
      { ...context, enabled: false })
    expect(muted).toMatchObject({ outcome: 'muted', cues: [] })
    expect(decideSpotterEpisodes(state, episodes(wire({ session: 'qualify', parts: ['spAutoLente'] })), context)).toEqual([])
  })

  it('a silent decision of the director stays silent', () => {
    const [decision] = decideSpotterEpisodes(createSpotterVoiceState(null),
      episodes(wire({ decision: 'silent', reason: 'qualify_flying', session: 'qualify' })), context)
    expect(decision).toMatchObject({ outcome: 'silent', cues: [] })
  })

  it('late: expired; already old at start: stale; from the future: never spoken; logged out: off', () => {
    const state = createSpotterVoiceState(null)
    decideSpotterEpisodes(state, [], context)
    expect(decideSpotterEpisodes(state, episodes(wire()), { ...context, nowSec: 1020 })[0]!.outcome).toBe('expired')
    expect(decideSpotterEpisodes(createSpotterVoiceState(null), episodes(wire()), { ...context, nowSec: 1020 })[0]!.outcome).toBe('stale')
    expect(decideSpotterEpisodes(createSpotterVoiceState(null), episodes(wire({ at: 2000 })), context)[0]!.outcome).not.toBe('announce')
    expect(decideSpotterEpisodes(createSpotterVoiceState(null), episodes(wire()), { ...context, canRun: false })[0]!.outcome).toBe('off')
  })

  it('a call of several clips keeps a few seconds of room while it plays', () => {
    const [episode] = episodes(wire())
    expect(spotterStillPlayable(episode!, 1003 + 8 + 5)).toBe(true)
    expect(spotterStillPlayable(episode!, 1003 + 8 + 7)).toBe(false)
  })

  it('a reloaded audio window does not say the same call again', () => {
    const memory = new Map<string, string>()
    const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value) } }
    expect(decideSpotterEpisodes(createSpotterVoiceState(storage), episodes(wire()), context)[0]!.outcome).toBe('announce')
    expect(decideSpotterEpisodes(createSpotterVoiceState(storage), episodes(wire()), context)).toEqual([])
  })

  it('an urgent call gets queue priority, an ordinary one waits its turn (PIP-776)', () => {
    const [urgent] = episodes(wire({ kind: 'hazard_ahead', parts: ['spAutoFermaA', 'spMetri200'], immediate: true }))
    const [far] = episodes(wire({ kind: 'hazard_ahead', parts: ['spAutoFermaA', 'spMetri500'] }))
    const [grave] = episodes(wire({ kind: 'damage_grave', parts: ['spDannoGrave'] }))
    expect([urgent, far, grave].map(item => spotterCutsIn(item!))).toEqual([true, false, true])
    expect(episodes(wire({ immediate: 'yes' }))[0]!.immediate).toBe(false)
  })

  it('in practice only a stopped or slow car ahead is spoken (PIP-776)', () => {
    const hazard = wire({ session: 'practice', kind: 'hazard_ahead', parts: ['spAutoFermaA', 'spMetri300', 'spLatoDestro'] })
    const [decision] = decideSpotterEpisodes(createSpotterVoiceState(null), episodes(hazard), context)
    expect(decision!.outcome).toBe('announce')
    expect(decision!.cues.map(cue => cue.scenarioId)).toEqual(['spAutoFermaA', 'spMetri300', 'spLatoDestro'])
    expect(decision!.cues.every(cue => existsSync(resolve(__dirname, '../../public', cue.path.slice(1))))).toBe(true)
    expect(episodes(wire({ session: 'practice', kind: 'rival_change' }))).toEqual([])
  })

  it('owner 05/12: in practice the pressure losses, the recap and "sosta pronta" are spoken too', () => {
    for (const [kind, part] of [['pressure_loss', 'pressureLossFront'], ['recap_fuel', 'spBenzinaMin10'], ['box_ready', 'spSostaPronta']]) {
      expect(episodes(wire({ session: 'practice', kind, parts: [part] }))[0]?.session).toBe('practice')
    }
    expect(episodes(wire({ session: 'practice', kind: 'pit_exit', parts: ['spUscitaLibera'] }))).toEqual([])
  })

  it('owner 05/12: the player drops a call only when the logger withdrew it, and says why', () => {
    const [call] = episodes(wire({ ttl_s: 120 }))
    expect(spotterDropReason(call!, 1003 + 30, [call!], [])).toBeNull()               // still true after 30 s: it plays
    expect(spotterDropReason(call!, 1004, [call!], [call!.id])).toBe('withdrawn')
    expect(spotterDropReason(call!, 1004, [], [])).toBe('gone')
    const [later] = episodes(wire({ id: 'spotter-ab12cd34-30', ttl_s: 120 }))
    expect(spotterDropReason(call!, 1004, [later!], [])).toBe('slid')                 // same run, slid out: a lost call
    const [otherRun] = episodes(wire({ id: 'spotter-ffff0000-1', ttl_s: 120 }))
    expect(spotterDropReason(call!, 1004, [otherRun!], [])).toBe('gone')
    expect(spotterDropReason(call!, 1003 + 200, [call!], [])).toBe('expired')
  })

  it('owner 05/12: a pressure call speaks in corners but never cuts in (logger: immediate false)', () => {
    const [pressure] = episodes(wire({ kind: 'pressure_loss', parts: ['pressureLossFL'], immediate: false }))
    expect(spotterCutsIn(pressure!)).toBe(false)
  })

  it('in practice the grip and forecast changes are spoken too (PIP-777, Monza 27/11: they were dropped)', () => {
    const grip = wire({ session: 'practice', kind: 'weather_grip', parts: ['spGripCambiatoAllagata'] })
    const rain = wire({ session: 'practice', kind: 'weather_forecast', parts: ['spPiuPioggia10'] })
    for (const call of [grip, rain]) {
      const [decision] = decideSpotterEpisodes(createSpotterVoiceState(null), episodes(call), context)
      expect(decision!.outcome).toBe('announce')
      expect(decision!.cues.every(cue => existsSync(resolve(__dirname, '../../public', cue.path.slice(1))))).toBe(true)
    }
  })

  it.each([
    wire({ parts: ['spDavantiOra', 'spNum1000'] }), wire({ parts: ['../evil'] }), wire({ parts: [] }),
    wire({ parts: Array(SPOTTER_MAX_PARTS + 1).fill('spNum1') }), wire({ decision: 'maybe' }), wire({ session: 'practice' }),
    wire({ id: '' }), wire({ id: 'x'.repeat(97) }), null, 'text',
  ])('drops a malformed call instead of guessing: %j', item => {
    expect(normalizeSpotterEpisodes({ episodes: [item] })).toEqual([])
  })

  it('live 08/12: the stop question brought forward for fuel (7 clips) reaches the audio window', () => {
    // Donington, single player: "anticipiamo la sosta. rientra fra cinque giri. preparo la sosta. gomme da asciutto.
    // dodici litri. te la mostro" was dropped by a limit of 6 written by hand: never said, no stop pop-up, no diary line
    const ask = ['spAnticipiamoSosta', 'spRientraFra', 'spGiri5', 'spPreparoLaSosta', 'spSostaGommeAsciutto', 'spLitri12', 'spTeLaMostro']
    expect(normalizeSpotterEpisodes({ episodes: [wire({ kind: 'box_ask', parts: ask })] }).map(e => e.parts)).toEqual([ask])
    // the longest sentence the logger builds today (9 clips), and the contract's own figure from the catalogue
    const longest = [...ask.slice(0, 6), 'spSostaRiparazione', 'spSostaNonContaAncora', 'spTeLaMostro']
    expect(normalizeSpotterEpisodes({ episodes: [wire({ kind: 'box_ask', parts: longest })] })).toHaveLength(1)
    expect(SPOTTER_MAX_PARTS).toBe(12)
  })

  it('08/12: a call the logger decided to say and the window cannot say is reported, never silent', () => {
    const tooLong = wire({ id: 'spotter-a-9', kind: 'box_ask', parts: Array(SPOTTER_MAX_PARTS + 1).fill('spNum1') })
    const unknown = wire({ id: 'spotter-a-10', kind: 'box_call', parts: ['spDavantiOra', 'spNotAClip'] })
    const silent = wire({ id: 'spotter-a-11', decision: 'silent', parts: ['spNotAClip'] })
    const fine = wire({ id: 'spotter-a-12' })
    expect(refusedSpotterEpisodes({ episodes: [tooLong, unknown, silent, fine, null] }))
      .toEqual([{ id: 'spotter-a-9', kind: 'box_ask' }, { id: 'spotter-a-10', kind: 'box_call' }])
    expect(refusedSpotterEpisodes(null)).toEqual([])
  })

  it('withdrawn ids come through as plain strings only', () => {
    expect(normalizeSpotterWithdrawn({ withdrawn: ['spotter-a-1', 7, '', 'x'.repeat(97), 'spotter-a-2'] })).toEqual(['spotter-a-1', 'spotter-a-2'])
    expect(normalizeSpotterWithdrawn(undefined)).toEqual([])
  })

  it('the catalogue writes numbers as Italian words with the right article', () => {
    const clips = spotterRadio.clips as Record<string, string>
    expect(clips.spNum1).toBe("l'uno")
    expect(clips.spNum8).toBe("l'otto")
    expect(clips.spNum23).toBe('il ventitré')
    expect(clips.spNum108).toBe('il centotto')
    expect(clips.spPos2).toBe('secondo.')                  // iniziativa 29/11: positions as words
    expect(Object.values(clips).every(text => text === text.toLowerCase())).toBe(true)
  })

  it('a sentence once started is finished; one not started stays silent (user 28/11: "Gara di…")', () => {
    let stillTrue = true
    let on = true
    const gate = spotterSentenceGate(() => on, () => stillTrue)
    expect(gate(0)).toBe(true)
    stillTrue = false                     // the logger updated the call while "Gara di" was playing
    expect(gate(1)).toBe(true)            // "15 minuti" is still said
    on = false                            // the driver switched the spotter off: stop at once
    expect(gate(2)).toBe(false)
    const late = spotterSentenceGate(() => true, () => false)
    expect([late(0), late(1)]).toEqual([false, false])
  })

  it('every clip of the catalogue has its clip in every voice (iniziativa 29/11), the leak calls too', () => {
    for (const voice of SPOTTER_VOICES) {
      const missing = Object.keys(spotterRadio.clips).filter(clip => !existsSync(resolve('public', spotterClipPath(clip, voice).slice(1))))
      expect({ voice, missing: missing.slice(0, 10) }).toEqual({ voice, missing: [] })
    }
    for (const side of ['FL', 'FR', 'RL', 'RR', 'Left', 'Right']) {
      const ogg = readFileSync(resolve('public', spotterClipPath(`pressureLoss${side}`).slice(1)))
      expect(ogg.subarray(0, 4).toString()).toBe('OggS')
      // Same words as the qualifying voice script, which keeps its own Sara clips.
      expect((spotterRadio.clips as Record<string, string>)[`pressureLoss${side}`])
        .toBe(voiceScript.scenarios.find(s => s.id === `pressureLoss${side}`)?.text)
    }
  })
})

describe('one diary row per dropped call (08/12)', () => {
  it('records a dropped call once, however many times the gate sees it dropped', async () => {
    const { createSpotterDropRecorder } = await import('../../app/services/spotter/spotterRadioVoice')
    const rows: unknown[] = []
    const drop = createSpotterDropRecorder(row => rows.push(row))
    drop('a', 'box_ask', 'malformed')
    drop('a', 'box_ask', 'expired')
    drop('b', 'blue_behind', 'withdrawn')
    expect(rows).toEqual([
      { kind: 'spotter_dropped', correlationId: 'a', source: 'spotter', scenarioId: 'box_ask', outcome: 'malformed' },
      { kind: 'spotter_dropped', correlationId: 'b', source: 'spotter', scenarioId: 'blue_behind', outcome: 'withdrawn' },
    ])
  })
})

it('RC13 converts Donington 61 and 62 and a side warning into queue ranks', () => {
  const calls = episodes(
    wire({ id: 'spotter-ab12cd34-61', seq: 61, kind: 'box_ask', parts: ['spPreparoLaSosta'] }),
    wire({ id: 'spotter-ab12cd34-62', seq: 62, kind: 'box_box', parts: ['spBoxBox'], immediate: true, at: 1003.058 }),
    wire({ id: 'spotter-ab12cd34-63', seq: 63, kind: 'side_by_side', parts: ['spMacchinaDestra'] }),
  )
  const decisions = decideSpotterEpisodes(createSpotterVoiceState(null), calls, context)
  expect(decisions.map(d => d.cues[0]?.priority)).toEqual([0, 2, 1.92])
})

it('finishes the lap audio then serves a valid final DT before traffic', async () => {
  const { createVoicePlaybackQueue } = await import('~/services/audio/voicePlaybackQueue')
  const decisions = decideSpotterEpisodes(createSpotterVoiceState(null), episodes(
    wire({ id: 's', kind: 'side_by_side', priority: 2, parts: ['spMacchinaDestra'] }),
    wire({ id: 'dt', kind: 'penalty', priority: 1, immediate: false, parts: ['spBoxBox'] }),
  ), context)
  const played: string[] = []
  let finish!: () => void
  const queue = createVoicePlaybackQueue({ createAudio: () => ({} as any), play: async (_, path) => {
    if (path === 'lap') await new Promise<void>(r => { finish = r })
    played.push(path)
    return 'ended'
  } })
  queue.enqueue({ id: 'lap', source: 'lap-time', path: 'lap' })
  await Promise.resolve()
  for (const d of decisions) queue.enqueue(d.cues[0]!)
  finish()
  await queue.drain()
  expect(played.map(p => p.split('/').pop()?.split('-')[0])).toEqual(['lap', 'spBoxBox', 'spMacchinaDestra'])
})

it('only a completed side call authorizes its own clear', () => {
  const side = createSidePlaybackState()
  expect(side.allowed('spLiberaDestra')).toBe(false)
  side.completed('spMacchinaSinistra')
  expect(side.allowed('spLiberaDestra')).toBe(false)
  expect(side.allowed('spLiberaSinistra')).toBe(true)
  side.completed('spLiberaSinistra')
  expect(side.allowed('spLiberaSinistra')).toBe(false)
  side.completed('spTreAffiancati')
  expect(side.allowed('spLiberaDestra')).toBe(true)
  side.reset()
  expect(side.allowed('spLiberaDestra')).toBe(false)
})

it('five seconds of busy radio, a withdrawn pass and its clear stay silent', async () => {
  const { createVoicePlaybackQueue } = await import('~/services/audio/voicePlaybackQueue')
  const state = createSidePlaybackState()
  const heard: string[] = []
  vi.useFakeTimers()
  try {
    let present = true
    const queue = createVoicePlaybackQueue({ createAudio: () => ({} as any), play: async (_, path) => {
      heard.push(path)
      if (path === 'lap') await new Promise(r => setTimeout(r, 5000))
      return 'ended'
    }, onEvent: e => { if (e.kind === 'playback_ended') state.completed(e.cue.path) } })
    queue.enqueue({ id: 'lap', source: 'lap-time', path: 'lap' })
    await vi.advanceTimersByTimeAsync(100)
    queue.enqueue({ id: 'car', source: 'spotter', path: 'spMacchinaDestra', canPlay: () => present })
    await vi.advanceTimersByTimeAsync(500)
    present = false
    queue.enqueue({ id: 'clear', source: 'spotter', path: 'spLiberaDestra', canPlay: () => state.allowed('spLiberaDestra') })
    await vi.advanceTimersByTimeAsync(4400)
    await queue.drain()
    expect(heard).toEqual(['lap'])
  } finally { vi.useRealTimers() }
})
