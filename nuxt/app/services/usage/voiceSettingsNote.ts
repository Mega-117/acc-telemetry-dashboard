/**
 * PIP-784 point 8 (owner 08/12): which voice alerts the testers keep on, in which language and with which
 * voice. The diary keeps numbers only (desktop-app/runtime/featureUseNotes.js), so every value is a code:
 * voice = index in VOICE_CODES (9 = other), lang 0 it / 1 en, each alert a mask of sessions
 * (practice 1, qualifying 2, race 4), spotter 0/1.
 */
export const VOICE_CODES = ['if_sara', 'im_nicola', 'af_heart', 'am_michael'] as const

export interface VoiceSettingsInput {
  voice: string
  locale: string
  laps: readonly string[]
  references: readonly string[]
  pressure: readonly string[]
  target: readonly string[]
  spotter: boolean
}

const SESSION_BITS: Record<string, number> = { practice: 1, qualify: 2, race: 4 }
const mask = (modes: readonly string[]) => modes.reduce((sum, mode) => sum | (SESSION_BITS[mode] ?? 0), 0)

export function voiceSettingsNote(input: VoiceSettingsInput) {
  const voice = (VOICE_CODES as readonly string[]).indexOf(input.voice)
  return {
    event: 'voice.settings' as const,
    voice: voice < 0 ? 9 : voice,
    lang: input.locale === 'en' ? 1 : 0,
    laps: mask(input.laps), refs: mask(input.references), pressure: mask(input.pressure), target: mask(input.target),
    spotter: input.spotter ? 1 : 0,
  }
}
