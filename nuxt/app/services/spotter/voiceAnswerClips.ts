import vocabulary from '~/config/voiceAnswerClips.json'
import { spotterIsEnglish, spotterVoiceFor } from './spotterRadioVoice'

interface AnswerPiece { path: string, endsClause: boolean }

// Token boundaries keep P12, lap 1 05 and pressure 26.5 distinct. Only the closed
// vocabulary emitted by voiceAnswers is playable. Never read a partial number.
function words(text: string): string[] {
  return text.toLowerCase().replace(/(\d)\.(?=\d)/g, '$1 point ')
    .replace(/p(?=\d)/g, 'p ').replace(/[.,:]/g, ' ').trim().split(/\s+/)
}

const dictionary = (clips: Record<string, string>) => Object.entries(clips)
  .map(([id, text]) => ({ id, tokens: words(text), endsClause: /[.,]$/.test(text) }))
  .sort((a, b) => b.tokens.length - a.tokens.length)
const tables = { it: dictionary(vocabulary.it), en: dictionary(vocabulary.en) }

function numberIds(raw: string): string[] {
  if (raw.length > 4) return []
  if (raw.startsWith('0') && raw.length > 1) return [...raw].map(c => 'n' + c)
  const n = Number(raw)
  if (n < 100) return ['n' + n]
  if (n >= 2000) return []
  const rest = n % 100
  return rest ? ['n' + (n - rest), 'n' + rest] : ['n' + n]
}

export function voiceAnswerParts(text: string, selected: string): AnswerPiece[] {
  const voice = spotterVoiceFor(selected)
  const table = spotterIsEnglish(voice) ? tables.en : tables.it
  const tokens = words(text)
  const parts: AnswerPiece[] = []
  const add = (id: string, endsClause: boolean) => parts.push({ path: '/voice/answers/' + id + '-' + voice + '.ogg', endsClause })
  for (let i = 0; i < tokens.length;) {
    const token = tokens[i]!
    if (/^\d+$/.test(token)) {
      const ids = numberIds(token)
      if (!ids.length) return []
      ids.forEach(id => add(id, false))
      i++
      continue
    }
    const match = table.find(entry => entry.tokens.every((word, j) => word === tokens[i + j]))
    if (!match) return []
    add(match.id, match.endsClause)
    i += match.tokens.length
  }
  return parts
}

export function unknownVoiceAnswerPath(selected: string): string {
  return '/voice/answers/unknown-' + spotterVoiceFor(selected) + '.ogg'
}

/** Keep an unrepresentable result audible without ever saying a partial number. */
export function playableVoiceAnswer(text: string, selected: string) {
  const parts = voiceAnswerParts(text, selected)
  if (parts.length) return { parts, missing: false }
  return { parts: [{ path: unknownVoiceAnswerPath(selected), endsClause: true }], missing: true }
}
