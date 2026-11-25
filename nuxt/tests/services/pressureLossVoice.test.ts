import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  createPressureLossVoiceState,
  decidePressureLossEpisodes,
  PRESSURE_LOSS_MAX_AGE_S,
} from '../../app/services/spotter/pressureLossVoice'
import { normalizeSpotterPressureEpisodes } from '../../app/services/sim/acc/fastStateAdapter'
import { voiceScript } from '../../app/config/voiceScript'
import type { SpotterPressureEpisode } from '../../app/types/liveTelemetry'

// PIP-773: the wire shape written by logger_core/spotter_pressure_loss.py.
const wire = (overrides: Record<string, unknown> = {}) => ({
  id: 'pressure-loss-ab12cd34-1', seq: 1, wheels: ['RR'], phrase: 'pressureLossRR', loss_psi: 0.08,
  ts: 1000, at: 1003, session: 'race', decision: 'announce', reason: 'race', ...overrides,
})
const episodes = (...items: Record<string, unknown>[]) => normalizeSpotterPressureEpisodes({ episodes: items })
const context = { voiceEnabled: true, canRun: true, nowSec: 1004, voice: 'if_sara' }

describe('spotter pressure-loss call (PIP-773)', () => {
  it('a race episode becomes one Sara cue, then never again', () => {
    const state = createPressureLossVoiceState(null)
    const [decision] = decidePressureLossEpisodes(state, episodes(wire()), context)
    expect(decision.outcome).toBe('announce')
    expect(decision.cue).toMatchObject({
      path: '/voice/qualifying/pressureLossRR-if_sara.wav', source: 'pressure-loss',
      correlationId: 'pressure-loss-ab12cd34-1', scenarioId: 'pressureLossRR',
    })
    expect(decidePressureLossEpisodes(state, episodes(wire()), context)).toEqual([])
  })

  it('muted: the decision is recorded, nothing is queued, and unmuting does not replay it', () => {
    const state = createPressureLossVoiceState(null)
    const [muted] = decidePressureLossEpisodes(state, episodes(wire()), { ...context, voiceEnabled: false })
    expect(muted).toMatchObject({ outcome: 'muted' })
    expect(muted.cue).toBeUndefined()
    expect(decidePressureLossEpisodes(state, episodes(wire()), context)).toEqual([])
  })

  it.each([['qualify'], ['practice']])('a %s episode stays silent whatever the switch says', session => {
    const [decision] = decidePressureLossEpisodes(createPressureLossVoiceState(null),
      episodes(wire({ session, decision: 'silent', reason: session })), context)
    expect(decision).toMatchObject({ outcome: 'silent' })
    expect(decision.cue).toBeUndefined()
  })

  it('too old when it reaches the audio window: expired, not played late', () => {
    const state = createPressureLossVoiceState(null)
    decidePressureLossEpisodes(state, [], context)
    const [decision] = decidePressureLossEpisodes(state, episodes(wire()), { ...context, nowSec: 1003 + PRESSURE_LOSS_MAX_AGE_S + 1 })
    expect(decision.outcome).toBe('expired')
  })

  it('already old when the audio window opens: stale (a start, not a fault)', () => {
    const [decision] = decidePressureLossEpisodes(createPressureLossVoiceState(null), episodes(wire()),
      { ...context, nowSec: 1003 + PRESSURE_LOSS_MAX_AGE_S + 1 })
    expect(decision.outcome).toBe('stale')
  })

  it('from the future (the clock jumped): never spoken', () => {
    const [decision] = decidePressureLossEpisodes(createPressureLossVoiceState(null), episodes(wire({ at: 2000 })), context)
    expect(decision.outcome).not.toBe('announce')
  })

  it('a reloaded audio window does not say the same loss again (Codex 25/11)', () => {
    const memory = new Map<string, string>()
    const storage = { getItem: (key: string) => memory.get(key) ?? null, setItem: (key: string, value: string) => { memory.set(key, value) } }
    expect(decidePressureLossEpisodes(createPressureLossVoiceState(storage), episodes(wire()), context)[0]!.outcome).toBe('announce')
    expect(decidePressureLossEpisodes(createPressureLossVoiceState(storage), episodes(wire()), context)).toEqual([])
  })

  it.each([
    wire({ wheels: ['RR'], phrase: 'pressureLossFL' }), wire({ wheels: ['FL', 'RR'], phrase: 'pressureLossLeft' }),
    wire({ session: 'qualify', decision: 'announce' }), wire({ session: null, decision: 'announce' }),
  ])('drops an episode whose phrase or session does not match what it says: %j', item => {
    expect(normalizeSpotterPressureEpisodes({ episodes: [item] })).toEqual([])
  })

  it('logged out or not the local runtime: off', () => {
    const [decision] = decidePressureLossEpisodes(createPressureLossVoiceState(null), episodes(wire()), { ...context, canRun: false })
    expect(decision.outcome).toBe('off')
  })

  it('two calls published between two reads are both handled, in order', () => {
    const decisions = decidePressureLossEpisodes(createPressureLossVoiceState(null), episodes(
      wire({ id: 'pressure-loss-x-1', wheels: ['FL'], phrase: 'pressureLossFL' }),
      wire({ id: 'pressure-loss-x-2', seq: 2 }),
    ), context)
    expect(decisions.map(d => d.cue?.scenarioId)).toEqual(['pressureLossFL', 'pressureLossRR'])
  })

  it.each([
    wire({ wheels: ['RR', 'XX'] }), wire({ wheels: [] }), wire({ phrase: '../evil' }), wire({ decision: 'maybe' }),
    wire({ id: '' }), wire({ id: 'x'.repeat(97) }), null, 'text',
  ])('drops a malformed episode instead of guessing a wheel: %j', item => {
    expect(normalizeSpotterPressureEpisodes({ episodes: [item] })).toEqual([])
  })

  it('missing or odd payload means no episodes', () => {
    expect(normalizeSpotterPressureEpisodes(undefined)).toEqual([])
    expect(normalizeSpotterPressureEpisodes({ episodes: 'x' })).toEqual([])
  })

  const phrases: Array<[string, SpotterPressureEpisode['wheels']]> = [
    ['pressureLossFL', ['FL']], ['pressureLossFR', ['FR']], ['pressureLossRL', ['RL']], ['pressureLossRR', ['RR']],
    ['pressureLossLeft', ['FL', 'RL']], ['pressureLossRight', ['FR', 'RR']],
  ]
  // 25/11 (user): first demo in Italian with Sara only, whatever voice is chosen.
  it.each(phrases.flatMap(([phrase, wheels]) => ['if_sara', 'im_nicola', 'af_heart', 'am_michael'].map(voice => [phrase, wheels, voice] as const)))(
    'says %s (%j) with Sara even when %s is chosen, from a playable WAV with its script line', (phrase, wheels, voice) => {
      const [decision] = decidePressureLossEpisodes(createPressureLossVoiceState(null),
        episodes(wire({ phrase, wheels })), { ...context, voice })
      expect(decision.cue!.path).toBe(`/voice/qualifying/${phrase}-if_sara.wav`)
      const wav = readFileSync(resolve('public', decision.cue!.path.slice(1)))
      expect(wav.subarray(0, 4).toString()).toBe('RIFF')
      expect(wav.length).toBeGreaterThan(24000)
      const line = voiceScript.scenarios.find(s => s.id === phrase)
      expect(line?.text).toMatch(/^perdita di pressione, /)
    })

  it('the script names the same wheel the phrase id says (no swapped sides)', () => {
    const text = (id: string) => voiceScript.scenarios.find(s => s.id === id)?.text
    expect(text('pressureLossFL')).toContain('anteriore sinistra')
    expect(text('pressureLossFR')).toContain('anteriore destra')
    expect(text('pressureLossRL')).toContain('posteriore sinistra')
    expect(text('pressureLossRR')).toContain('posteriore destra')
    expect(text('pressureLossLeft')).toContain('sinistre')
    expect(text('pressureLossRight')).toContain('destre')
  })
})
