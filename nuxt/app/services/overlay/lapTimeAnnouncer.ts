// Annuncio tempi giro (PIP-155):
// - frase intera pre-generata, zero TTS live mentre si guida;
// - fuori dal range pre-generato il tempo non viene annunciato: nessun
//   ripiego sui vecchi mattoncini PIP-101.
// - PIP-667: le voci inglesi leggono il tempo in forma radio ("one forty-five, point seven").
import { VOICE_IDS, voiceLanguage, type VoiceId } from '~/config/voiceCatalog'

export const TIME_BRICK_DIR = '/voice/qualifying'
export const LAP_TIME_AUDIO_DIR = '/voice/qualifying'
export const LAP_TIME_AUDIO_MIN_TENTHS = 800 // 1:20.0
export const LAP_TIME_AUDIO_MAX_TENTHS = 1509 // 2:30.9
export const LAP_TIME_AUDIO_DEFAULT_SPEED = 1.2
export const LAP_TIME_AUDIO_VOICES = VOICE_IDS

export type LapTimeAudioVoice = VoiceId

export interface LapTimeVoiceEntry {
  key: string
  tenths: number
  text: string
  path: string
  filename: string
  voice: LapTimeAudioVoice
  speed: number
}

const UNITS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove']
const TEENS = [
  'dieci',
  'undici',
  'dodici',
  'tredici',
  'quattordici',
  'quindici',
  'sedici',
  'diciassette',
  'diciotto',
  'diciannove',
]
const TENS: Record<number, string> = {
  2: 'venti',
  3: 'trenta',
  4: 'quaranta',
  5: 'cinquanta',
}

export function isLapTimeAudioVoice(voice: string): voice is LapTimeAudioVoice {
  return (LAP_TIME_AUDIO_VOICES as readonly string[]).includes(voice)
}

export function timeBrickPath(brickId: string, voice: string): string {
  return `${TIME_BRICK_DIR}/time-${brickId}-${voice}.wav`
}

export function lapTimeTenthsFromMs(timeMs: number | null): number | null {
  if (!timeMs || timeMs <= 0 || !Number.isFinite(timeMs)) return null
  return Math.floor(timeMs / 100)
}

export function isLapTimeVoiceTenthsInRange(tenths: number): boolean {
  return Number.isInteger(tenths)
    && tenths >= LAP_TIME_AUDIO_MIN_TENTHS
    && tenths <= LAP_TIME_AUDIO_MAX_TENTHS
}

export function lapTimeVoiceKey(tenths: number): string {
  return `lap-time-${tenths.toString().padStart(4, '0')}`
}

export function lapTimeVoiceFilename(tenths: number, voice: LapTimeAudioVoice): string {
  return `${lapTimeVoiceKey(tenths)}-${voice}.wav`
}

export function lapTimeVoicePath(tenths: number, voice: LapTimeAudioVoice): string {
  return `${LAP_TIME_AUDIO_DIR}/${lapTimeVoiceFilename(tenths, voice)}`
}

export function italianNumber0To59(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 59) throw new Error(`Numero fuori range: ${n}`)
  if (n < 10) return UNITS[n]!
  if (n < 20) return TEENS[n - 10]!
  const tensWord = TENS[Math.floor(n / 10)]
  if (!tensWord) throw new Error(`Decina non supportata: ${n}`)
  const unit = n % 10
  if (unit === 0) return tensWord
  if (unit === 1 || unit === 8) return `${tensWord.slice(0, -1)}${UNITS[unit]}`
  return `${tensWord}${UNITS[unit]}`
}

const EN_UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const EN_TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const EN_TENS: Record<number, string> = { 2: 'twenty', 3: 'thirty', 4: 'forty', 5: 'fifty' }

export function englishNumber0To59(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 59) throw new Error(`Number out of range: ${n}`)
  if (n < 10) return EN_UNITS[n]!
  if (n < 20) return EN_TEENS[n - 10]!
  const unit = n % 10
  return unit === 0 ? EN_TENS[Math.floor(n / 10)]! : `${EN_TENS[Math.floor(n / 10)]}-${EN_UNITS[unit]}`
}

/** Radio form, user decision 31/10: "one forty-five, point seven"; seconds under ten: "two oh-four, point three". */
function englishLapTimeText(minutes: number, seconds: number, tenth: number): string {
  const secondText = seconds < 10 ? `oh-${seconds === 0 ? 'oh' : EN_UNITS[seconds]}` : englishNumber0To59(seconds)
  return `${englishNumber0To59(minutes)} ${secondText}, point ${EN_UNITS[tenth]}.`
}

export function lapTimeVoiceText(tenths: number, language: 'it' | 'en' = 'it'): string {
  if (!isLapTimeVoiceTenthsInRange(tenths)) {
    throw new Error(`Tempo fuori range audio: ${tenths}`)
  }
  const totalSeconds = Math.floor(tenths / 10)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  const tenth = tenths % 10
  if (language === 'en') return englishLapTimeText(minutes, seconds, tenth)
  const minuteText = italianNumber0To59(minutes)
  const secondText = seconds < 10
    ? `zero ${italianNumber0To59(seconds)}`
    : italianNumber0To59(seconds)
  return `${minuteText}, ${secondText}, punto ${italianNumber0To59(tenth)}.`
}

export function buildLapTimeVoiceEntry(
  tenths: number,
  voice: LapTimeAudioVoice,
  speed = LAP_TIME_AUDIO_DEFAULT_SPEED,
): LapTimeVoiceEntry {
  return {
    key: lapTimeVoiceKey(tenths),
    tenths,
    text: lapTimeVoiceText(tenths, voiceLanguage(voice)),
    path: lapTimeVoicePath(tenths, voice),
    filename: lapTimeVoiceFilename(tenths, voice),
    voice,
    speed,
  }
}

export function buildLapTimeVoiceCatalog(
  voice: LapTimeAudioVoice,
  fromTenths = LAP_TIME_AUDIO_MIN_TENTHS,
  toTenths = LAP_TIME_AUDIO_MAX_TENTHS,
): LapTimeVoiceEntry[] {
  const start = Math.max(LAP_TIME_AUDIO_MIN_TENTHS, Math.floor(fromTenths))
  const end = Math.min(LAP_TIME_AUDIO_MAX_TENTHS, Math.floor(toTenths))
  if (start > end) return []
  const entries: LapTimeVoiceEntry[] = []
  for (let tenths = start; tenths <= end; tenths += 1) {
    entries.push(buildLapTimeVoiceEntry(tenths, voice))
  }
  return entries
}

export function resolveLapTimeVoiceEntry(
  timeMs: number | null,
  valid: boolean,
  voice: LapTimeAudioVoice,
): LapTimeVoiceEntry | null {
  if (!valid) {
    return {
      key: 'lap-invalid',
      tenths: 0,
      text: voiceLanguage(voice) === 'en' ? 'That lap is invalid.' : 'Giro invalidato.',
      path: timeBrickPath('invalid', voice),
      filename: `time-invalid-${voice}.wav`,
      voice,
      speed: LAP_TIME_AUDIO_DEFAULT_SPEED,
    }
  }
  const tenths = lapTimeTenthsFromMs(timeMs)
  if (tenths === null || !isLapTimeVoiceTenthsInRange(tenths)) return null
  return buildLapTimeVoiceEntry(tenths, voice)
}

/**
 * Percorsi audio da accodare al traguardo (PIP-413).
 * Il tempo si sente solo se esiste il WAV intero del range; fuori range resta
 * soltanto l'eventuale "giro non valido". Nessun ripiego sui mattoncini:
 * concatenati suonano come una lettura live di qualita' inferiore.
 */
export function lapTimeAnnouncementPaths(
  timeMs: number | null,
  valid: boolean,
  voice: LapTimeAudioVoice,
): string[] {
  const paths = valid ? [] : [timeBrickPath('invalid', voice)]
  const entry = resolveLapTimeVoiceEntry(timeMs, true, voice)
  if (entry) paths.push(entry.path)
  return paths
}

// ---------------------------------------------------------------- composed lap times (user 28/11)
// Any lap time is spoken from pieces cut from carrier phrases (nuxt/scripts/generate_time_parts.py):
// minutes, seconds, "punto", the tenth — "uno, ventitré, punto quattro" / "one twenty-three, point four".
// Under a minute there is no minutes piece; from 60 minutes nothing is said (not a lap).
// Owner 05/12 (listening test, version B): a lap from 1:00.0 to 3:59.9 is said in two pieces - "uno, ventotto,"
// (minutes and seconds, one clip: value = minutes x 60 + seconds) and "punto quattro." - fewer joins than the four
// pieces, which stay for any other time.
export interface LapTimePart { kind: 'min' | 'sec' | 'point' | 'tenth' | 'minsec' | 'pt'; value: number }
export const LAP_TIME_TWO_PIECE_MINUTES = [1, 3] as const

export const LAP_TIME_PART_MAX_MINUTES = 59

/** The pieces of a lap time, from the truncated tenth (as the full clips did); null = not announced. */
export function lapTimeParts(timeMs: number | null): LapTimePart[] | null {
  const tenths = lapTimeTenthsFromMs(timeMs)
  if (tenths === null) return null
  const minutes = Math.floor(tenths / 600)
  if (minutes > LAP_TIME_PART_MAX_MINUTES) return null
  const seconds = Math.floor(tenths / 10) % 60
  if (minutes >= LAP_TIME_TWO_PIECE_MINUTES[0] && minutes <= LAP_TIME_TWO_PIECE_MINUTES[1]) {
    return [{ kind: 'minsec', value: minutes * 60 + seconds }, { kind: 'pt', value: tenths % 10 }]
  }
  const parts: LapTimePart[] = []
  if (minutes > 0) parts.push({ kind: 'min', value: minutes })
  parts.push({ kind: 'sec', value: seconds }, { kind: 'point', value: 0 }, { kind: 'tenth', value: tenths % 10 })
  return parts
}

/** The tenths the pieces really say (read back from the pieces: the diary checks it against the lap). */
export function tenthsFromParts(parts: readonly LapTimePart[]): number {
  const value = (kind: LapTimePart['kind']) => parts.find(part => part.kind === kind)?.value ?? 0
  return (value('min') * 60 + value('sec') + value('minsec')) * 10 + value('tenth') + value('pt')
}

export function lapTimePartPath(part: LapTimePart, voice: string): string {
  const id = part.kind === 'point' ? 'point'
    : part.kind === 'minsec' ? `ms-${Math.floor(part.value / 60)}-${String(part.value % 60).padStart(2, '0')}`
    : `${part.kind}-${part.value}`
  return `${TIME_BRICK_DIR}/time-${id}-${voice}.wav`
}

/** The diary's name for a composed time: same form as the old full clips, read by the watchdog. */
export function composedLapTimeName(parts: readonly LapTimePart[], voice: string): string {
  return `lap-time-${String(tenthsFromParts(parts)).padStart(4, '0')}-${voice}.composed`
}

// Prova 01/12: the joined pieces are heard as three clips (seconds, "punto", tenth). The whole sentence comes
// from Kokoro when already on disk; a fresh one takes ~2 s, too late at the line, so after each lap the times
// around it are prepared for the next laps (LAP_TIME_PREFETCH_TENTHS either side).
export const LAP_TIME_PREFETCH_TENTHS = 3

/** The time as one sentence, the same words as the pieces; null when the pieces would not say it either. */
export function lapTimeSentenceText(tenths: number, valid: boolean, language: 'it' | 'en' = 'it'): string | null {
  if (!Number.isInteger(tenths) || tenths <= 0) return null
  const minutes = Math.floor(tenths / 600)
  if (minutes > LAP_TIME_PART_MAX_MINUTES) return null
  const seconds = Math.floor(tenths / 10) % 60
  const tenth = tenths % 10
  let time: string
  if (language === 'en') {
    const secondText = minutes > 0 && seconds < 10 ? `oh-${seconds === 0 ? 'oh' : englishNumber0To59(seconds)}` : englishNumber0To59(seconds)
    time = `${minutes > 0 ? `${englishNumber0To59(minutes)} ` : ''}${secondText}, point ${englishNumber0To59(tenth)}.`
  } else {
    const secondText = minutes > 0 && seconds < 10 ? `zero ${italianNumber0To59(seconds)}` : italianNumber0To59(seconds)
    time = `${minutes > 0 ? `${italianNumber0To59(minutes)}, ` : ''}${secondText}, punto ${italianNumber0To59(tenth)}.`
  }
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
  // A capital after the full stop: Kokoro reads a new sentence (same as spotterWholeSentence.ts).
  return valid ? capital(time) : `${language === 'en' ? 'Invalid lap.' : 'Giro non valido.'} ${capital(time)}`
}

/** The times to prepare after a lap: the nearest first, never the lap itself (already asked at the line). */
export function lapTimePrefetchTenths(tenths: number, span = LAP_TIME_PREFETCH_TENTHS): number[] {
  const out: number[] = []
  for (let step = 1; step <= span; step++) {
    for (const t of [tenths - step, tenths + step]) if (t > 0 && Math.floor(t / 600) <= LAP_TIME_PART_MAX_MINUTES) out.push(t)
  }
  return out
}

/** Files to join into one clip at the line: "giro non valido" first when the lap is invalid. */
export function composedLapTimePaths(timeMs: number | null, valid: boolean, voice: string): string[] {
  const parts = lapTimeParts(timeMs)
  const paths = valid ? [] : [timeBrickPath('invalid', voice)]
  if (parts) paths.push(...parts.map(part => lapTimePartPath(part, voice)))
  return paths
}

/**
 * Non usato per gli annunci al traguardo: vedi lapTimeAnnouncementPaths.
 * Scompone un tempo giro nei mattoncini da riprodurre in sequenza.
 * Ritorna gli id dei mattoncini (senza voce/estensione).
 * - tempo nullo/non valido come numero: annuncia solo l'eventuale "giro non valido".
 * - sotto il minuto: niente mattoncino dei minuti.
 */
export function lapTimeToBricks(timeMs: number | null, valid: boolean): string[] {
  const bricks: string[] = []
  if (!valid) bricks.push('invalid')
  if (!timeMs || timeMs <= 0 || !Number.isFinite(timeMs)) return bricks

  const totalSecs = timeMs / 1000
  let minutes = Math.floor(totalSecs / 60)
  let secs = Math.floor(totalSecs % 60)
  let tenths = Math.round((totalSecs - Math.floor(totalSecs)) * 10)
  // Il decimo arrotondato puo' traboccare (es. 49.96s -> 49 e "10 decimi").
  if (tenths >= 10) {
    tenths = 0
    secs += 1
    if (secs >= 60) { secs = 0; minutes += 1 }
  }

  if (minutes > 0) bricks.push(`num-${Math.min(minutes, 59)}`)
  bricks.push(`num-${secs}`)
  bricks.push('e')
  bricks.push(`num-${tenths}`)
  return bricks
}
