import vocabulary from '~/config/voiceAnswerClips.json'
import { spotterIsEnglish, spotterVoiceFor } from './spotterRadioVoice'
import { FIXED } from './answerPieces'

interface AnswerPiece { path: string, endsClause: boolean }

// Only the closed vocabulary of whole pieces (answerPieces.ts) is playable. Never read a partial answer.
function words(text: string): string[] {
  return text.toLowerCase().replace(/(\d)\.(?=\d)/g, '$1 point ')
    .replace(/p(?=\d)/g, 'p ').replace(/[.,:]/g, ' ').trim().split(/\s+/)
}

const dictionary = (clips: Record<string, string>) => Object.entries(clips)
  .map(([id, text]) => ({ id, tokens: words(text), endsClause: /[.,]$/.test(text) }))
  .sort((a, b) => b.tokens.length - a.tokens.length)
const tables = { it: dictionary(vocabulary.it), en: dictionary(vocabulary.en) }

export function voiceAnswerParts(text: string, selected: string): AnswerPiece[] {
  const voice = spotterVoiceFor(selected)
  const table = spotterIsEnglish(voice) ? tables.en : tables.it
  const tokens = words(text)
  const parts: AnswerPiece[] = []
  const add = (id: string, endsClause: boolean) => parts.push({ path: '/voice/answers/' + id + '-' + voice + '.ogg', endsClause })
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i]!
    // PIP-807 (owner 16/12): numbers are inside the pieces, in words - a digit is never played on its own
    if (/\d/.test(token)) return []
    const match = table.find(entry => entry.tokens.every((word, j) => word === tokens[i + j]))
    if (!match) return []
    add(match.id, match.endsClause)
    i += match.tokens.length
  }
  return parts
}

const UNKNOWN_ID = {
  it: Object.entries(vocabulary.it).find(([, text]) => text === FIXED.it.unknown)?.[0] ?? 'unknown',
  en: Object.entries(vocabulary.en).find(([, text]) => text === FIXED.en.unknown)?.[0] ?? 'unknown',
}

export function unknownVoiceAnswerPath(selected: string): string {
  const voice = spotterVoiceFor(selected)
  return '/voice/answers/' + UNKNOWN_ID[spotterIsEnglish(voice) ? 'en' : 'it'] + '-' + voice + '.ogg'
}

/** SARA-RISPOSTA-01: the words of the fallback clip ("ancora non lo so"), for the diary. */
export function unknownVoiceAnswerText(selected: string): string {
  return FIXED[spotterIsEnglish(spotterVoiceFor(selected)) ? 'en' : 'it'].unknown
}

/** Keep an unrepresentable result audible without ever saying a partial number. */
export function playableVoiceAnswer(text: string, selected: string) {
  const parts = voiceAnswerParts(text, selected)
  if (parts.length) return { parts, missing: false }
  return { parts: [{ path: unknownVoiceAnswerPath(selected), endsClause: true }], missing: true }
}
