// Prova 01/12: the lap times around the last one, prepared one at a time for the next laps (a valid lap is
// the common case). A newer lap stops the older preparation; a busy service is left alone.
// Moved out of pages/spotter-audio-runtime.vue (02/12: the page was over the size limit of the lint).
import { lapTimePrefetchTenths, lapTimeSentenceText } from '~/services/overlay/lapTimeAnnouncer'
import type { SynthesizeSentence } from '~/services/spotter/spotterWholeSentence'

export const LAP_TIME_SENTENCE_SPEED = 1.15

export function createLapTimePrefetcher(canRun: () => boolean) {
  let generation = 0
  return async function prefetch(tenths: number, voice: string, language: 'it' | 'en', synthesize: SynthesizeSentence) {
    const mine = ++generation
    for (const near of lapTimePrefetchTenths(tenths)) {
      if (mine !== generation || !canRun()) return
      const text = lapTimeSentenceText(near, true, language)
      if (!text) continue
      const answer = await synthesize({ text, voice, speed: LAP_TIME_SENTENCE_SPEED }).catch(() => null)
      if (answer?.error === 'busy') return
    }
  }
}

/** A playable URL for a joined clip, released after five minutes (the queue plays it well before). */
export function temporaryAudioUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob)
  setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
  return url
}
