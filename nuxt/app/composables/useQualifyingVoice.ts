import { ref, watch, onScopeDispose } from 'vue'
import { recordUsage } from '~/services/usage/usageClient'
import {
  getRandomQualifyingVoicePhrase,
  getQualifyingVoiceAudioPath,
  getStepStartAudioPath,
  type QualifyingVoicePhrase,
  type QualifyingVoiceScenario,
  type QualifyingVoiceId,
} from '~/config/qualifyingVoiceNotifications'
import { composedLapTimePaths, lapTimeParts, timeBrickPath } from '~/services/overlay/lapTimeAnnouncer'
import { composeWav } from '~/services/audio/wavConcat'
import { RESOLVE_TIMEOUT_MS } from '~/services/audio/voicePlaybackQueue'
import { playAudioWithWatchdog } from '~/services/audio/audioPlayback'

/**
 * @description Manages the qualifying voice notification system: queues audio phrases for
 * scenario-based notifications (lap-time comparisons, improvement cues, etc.), primes the
 * Web Audio API context after user gesture, and plays step-done sound effects.
 * @param getPublicPath - Resolves a relative asset path to an absolute public URL.
 * @param selectedVoiceId - Returns the currently selected voice pack id.
 * @param isSoundEnabled - Returns whether audio feedback is enabled.
 * @param _selectedTrainingId - Reserved positional callback for the training overlay contract.
 * @returns Object with soundEnabled ref, enqueueVoice, stopVoice, primeStepAudio, playStepDoneSound functions.
 */
export function useQualifyingVoice(
  getPublicPath: (p: string) => string,
  selectedVoiceId: () => QualifyingVoiceId,
  isSoundEnabled: () => boolean,
  _selectedTrainingId: () => string,
) {
  let audio: HTMLAudioElement | null = null
  let queue = Promise.resolve()
  let generation = 0
  let stepAudioContext: AudioContext | null = null
  const soundEnabled = ref(isSoundEnabled())
  const usageRun = crypto.randomUUID()
  let usageSequence = 0
  watch(soundEnabled, active => recordUsage({ feature: 'voice.spotter', active }), { immediate: true })
  onScopeDispose(() => recordUsage({ feature: 'voice.spotter', active: false }))
  function playObserved(el: HTMLAudioElement, label: string) {
    const id = `${usageRun}:${++usageSequence}`
    return playAudioWithWatchdog(el, { label, onStarted: () => recordUsage({ feature: 'voice.spotter', event: 'played', id }) })
      .then(outcome => {
        recordUsage({ feature: 'voice.spotter', event: outcome === 'ended' ? 'completed' : 'failed', id })
        return outcome
      })
  }

  function getStepAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    const Ctor = window.AudioContext || (window as any).webkitAudioContext
    if (!Ctor) return null
    if (!stepAudioContext) stepAudioContext = new Ctor()
    return stepAudioContext
  }

  async function primeStepAudio(force = false) {
    if (!force && !soundEnabled.value) return
    const ctx = getStepAudioContext()
    if (!ctx) return
    if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined)
  }

  function playStepDoneSound(repetitions = 3, force = false) {
    if (!force && !soundEnabled.value) return
    const ctx = getStepAudioContext()
    if (!ctx) return
    void ctx.resume().catch(() => undefined)
    const firstBeepAt = ctx.currentTime + 0.01
    const base = [0, 0.22, 0.44]
    const offsets = Array.from({ length: repetitions }, (_, i) => base.map(o => o + i * 0.95)).flat()
    offsets.forEach((offset) => {
      const t = firstBeepAt + offset
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(980, t)
      osc.frequency.exponentialRampToValueAtTime(760, t + 0.14)
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.38, t + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.18)
    })
  }

  // Bip countdown "da palestra" (PIP-97): corto e piano a -3/-2, lungo su 1.
  function playCountdownBeep(final = false) {
    if (!soundEnabled.value) return
    const ctx = getStepAudioContext()
    if (!ctx) return
    void ctx.resume().catch(() => undefined)
    const t = ctx.currentTime + 0.01
    const duration = final ? 0.45 : 0.1
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(final ? 1180 : 880, t)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(final ? 0.32 : 0.16, t + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t)
    osc.stop(t + duration + 0.02)
  }

  function isEnabled() {
    return soundEnabled.value && typeof window !== 'undefined'
  }

  function playPhrase(phrase: QualifyingVoicePhrase, gen: number): Promise<void> {
    if (!isEnabled() || gen !== generation) return Promise.resolve()
    const voice = selectedVoiceId() || phrase.voice
    const el = new Audio(getPublicPath(getQualifyingVoiceAudioPath(phrase.scenario, voice)))
    audio = el
    // Watchdog PIP-254: una traccia in stallo viene saltata, la coda prosegue.
    return playObserved(el, phrase.scenario).then(() => {
      if (audio === el) audio = null
    })
  }

  function stopVoice() {
    generation += 1
    if (audio) { audio.pause(); audio.currentTime = 0; audio = null }
    queue = Promise.resolve()
  }

  function enqueue(scenario: QualifyingVoiceScenario, opts: { replace?: boolean } = {}) {
    if (!isEnabled()) return
    const phrase = getRandomQualifyingVoicePhrase(scenario)
    if (!phrase) return
    if (opts.replace) stopVoice()
    const gen = generation
    queue = queue.then(() => playPhrase(phrase, gen))
  }

  /** Plays the pre-generated WAV intro for a specific training+step id combo. */
  function enqueueStepStart(trainingId: string, stepId: string) {
    if (!isEnabled()) return
    const voice = selectedVoiceId()
    const path = getPublicPath(getStepStartAudioPath(trainingId, stepId, voice))
    const gen = generation
    queue = queue.then(() => {
      if (!soundEnabled.value || gen !== generation) return
      const el = new Audio(path)
      audio = el
      return playObserved(el, path).then(() => {
        if (audio === el) audio = null
      })
    })
  }

  function playAudioPath(path: string, gen: number): Promise<boolean> {
    if (!soundEnabled.value || gen !== generation) return Promise.resolve(false)
    const el = new Audio(path)
    audio = el
    return playObserved(el, path).then((outcome) => {
      if (audio === el) audio = null
      return outcome === 'ended'
    })
  }

  /**
   * Announces a lap crossing. PIP-155 prefers one full pre-generated WAV
   * ("uno, quarantanove, punto tre") so Kokoro never has to pronounce short
   * isolated bricks while driving. If the full WAV is missing/out of range,
   * it stays silent instead of falling back to lower-quality audio bricks.
   */
  function enqueueAudioPath(path: string, opts: { replace?: boolean } = {}) {
    if (!isEnabled() || !path) return
    if (opts.replace) stopVoice()
    const gen = generation
    queue = queue.then(() => playAudioPath(getPublicPath(path), gen).then(() => undefined))
  }

  // User 28/11: any time, composed from pieces into one clip (as the spotter's finish line). An invalid
  // lap still says only "Giro invalidato" here; out of range (60 min and more) stays silent.
  function announceLap(_lapNum: number, timeMs: number | null, valid: boolean) {
    if (!isEnabled()) return
    const voice = selectedVoiceId()
    const paths = valid
      ? (lapTimeParts(timeMs) ? composedLapTimePaths(timeMs, true, voice) : [])
      : [timeBrickPath('invalid', voice)]
    if (paths.length === 0) return
    const gen = generation
    queue = queue.then(async () => {
      let url: string | null = null
      try {
        // Bounded like the spotter queue (Codex 28/11): a stuck fetch never blocks this queue.
        const blob = await Promise.race([
          composeWav(paths.map(path => getPublicPath(path))),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('compose timeout')), RESOLVE_TIMEOUT_MS)),
        ])
        url = URL.createObjectURL(blob)
        await playAudioPath(url, gen)
      } catch {
        // Codex 28/11: never half a time. "Giro invalidato" alone is a single file and is still said.
        if (paths.length === 1) await playAudioPath(getPublicPath(paths[0]!), gen)
      } finally {
        if (url) URL.revokeObjectURL(url)
      }
    })
  }

  return { soundEnabled, primeStepAudio, playStepDoneSound, playCountdownBeep, enqueue, enqueueStepStart, enqueueAudioPath, announceLap, stopVoice, getStepAudioContext }
}
