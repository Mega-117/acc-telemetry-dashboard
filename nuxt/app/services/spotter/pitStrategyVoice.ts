import type { VoiceCue } from '../audio/voicePlaybackQueue'
import { spotterClipPath } from './spotterRadioVoice'
import { isVoiceId } from '~/config/voiceCatalog'

function playbackId(event: unknown, fallback: string) {
  const id = (event as { voiceCheckId?: unknown }).voiceCheckId
  return typeof id === 'string' && /^[a-zA-Z0-9._:-]{1,96}$/.test(id) ? id : fallback
}

/** Live completion from the local executor only; never feed recovered outcomes here. */
export function pitStrategyAppliedCue(event: unknown, voice: string): VoiceCue | null {
  if (!event || typeof event !== 'object') return null
  const value = event as { orderId?: unknown, operation?: unknown, outcome?: { method?: unknown, status?: unknown } }
  if (!['strategy', 'preset'].includes(String(value.operation)) || value.outcome?.method !== 'mfd-v4' || value.outcome.status !== 'applied'
    || typeof value.orderId !== 'string' || !value.orderId.trim() || value.orderId.length > 96
    || !isVoiceId(voice)) return null
  return {
    id: `pitStrategyApplied:${value.orderId}`,
    path: `/voice/qualifying/pitStrategyApplied-${voice}.wav`,
    source: 'pit-strategy',
    correlationId: playbackId(event, value.orderId),
    scenarioId: 'pitStrategyApplied',
  }
}

/** Live Setup completion only. Both fuel modes share the same Voice Lab phrase. */
export function setupAutomationCompletedCue(event: unknown, voice: string): VoiceCue | null {
  if (!event || typeof event !== 'object' || !isVoiceId(voice)) return null
  const value = event as { requestId?: unknown, operation?: unknown, status?: unknown }
  if (value.status !== 'completed' || typeof value.requestId !== 'string' || !value.requestId.trim() || value.requestId.length > 96) return null
  const scenarioId = value.operation === 'pressures' ? 'setupPressuresCompleted'
    : ['fuel-session', 'fuel-minutes'].includes(String(value.operation)) ? 'setupFuelCompleted' : null
  if (!scenarioId) return null
  return { id: `setup:${value.requestId}`, path: `/voice/qualifying/${scenarioId}-${voice}.wav`,
    source: 'setup-automation', correlationId: playbackId(event, value.requestId), scenarioId }
}

// User 01/12 evening ("premo ok e non succede niente, non so se è partito"): the desktop answers every OK on
// Sara's stop question (desktop-app spokenStopConfirm.okVoicePhase) and a write that set nothing up.
// One clip per phase, in the spotter catalogue (logger_core/spotter/phrases.py), in the spotter voice.
export const ENGINEER_STOP_CLIPS = {
  received: 'spRicevutoPreparo',
  busy: 'spStoImpostando',
  stale: 'spSostaCambiata',
  'already-set': 'spSostaGiaImpostata',
  cannot: 'spSostaNonRiesco',
  failed: 'spSostaNonImpostata',
  'set-unconfirmed': 'spSetNonConfermato',     // no white dot in 8 sets (Box's new-set search)
  shown: 'spEccoLaSosta',                     // owner 05/12: the Box screen opened by the question has the stop
} as const

export function engineerStopVoiceCue(event: unknown, voice: string): VoiceCue | null {
  if (!event || typeof event !== 'object') return null
  const value = event as { phase?: unknown, at?: unknown }
  const clip = (ENGINEER_STOP_CLIPS as Record<string, string>)[String(value.phase)]
  if (!clip || !Number.isFinite(value.at)) return null
  return { id: `engineerStop:${String(value.phase)}:${String(value.at)}`, path: spotterClipPath(clip, voice),
    source: 'engineer-stop', correlationId: playbackId(event, String(value.at)), scenarioId: clip }
}
