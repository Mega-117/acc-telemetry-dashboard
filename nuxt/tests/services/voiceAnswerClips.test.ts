import { existsSync, readdirSync } from 'node:fs'
import { expect, it } from 'vitest'
import { answerVocabulary } from '~/services/spotter/answerPieces'
import { playableVoiceAnswer, voiceAnswerParts } from '~/services/spotter/voiceAnswerClips'
import { SPOTTER_VOICES, spotterIsEnglish } from '~/services/spotter/spotterRadioVoice'

it.each(SPOTTER_VOICES)('every sentence Sara can answer with is one clip on disk for %s', voice => {
  for (const text of answerVocabulary(spotterIsEnglish(voice) ? 'en' : 'it')) {
    const parts = voiceAnswerParts(text, voice)
    expect(parts.length, text).toBe(1)
    expect(existsSync('public' + parts[0]!.path), parts[0]!.path).toBe(true)
  }
})

it('no clip without its sentence is shipped', () => {
  const wanted = new Set(SPOTTER_VOICES.flatMap(voice => answerVocabulary(spotterIsEnglish(voice) ? 'en' : 'it').map(text => voiceAnswerParts(text, voice)[0]!.path.split('/').pop())))
  expect(readdirSync('public/voice/answers').filter(name => !wanted.has(name))).toEqual([])
})

it('a sentence that has no clip is never read in part: the fallback clip in the right voice', () => {
  for (const voice of SPOTTER_VOICES) {
    expect(voiceAnswerParts('Dieci litri messi. E poi 2.', voice)).toEqual([])
    const answer = playableVoiceAnswer('2001', voice)
    expect(answer.missing).toBe(true)
    expect(answer.parts.map(p => p.path)).toEqual([(spotterIsEnglish(voice) ? '/voice/answers/i-don-t-know-yet-' : '/voice/answers/ancora-non-lo-so-') + voice + '.ogg'])
  }
})
