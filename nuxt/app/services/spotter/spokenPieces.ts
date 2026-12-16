// PIP-807 (owner 16/12): the spotter's answers are said in whole pieces of at least three words, numbers in words,
// joined only where speech pauses (a comma). One source for both sides: the answers are built from these pieces, and
// answerVocabulary() lists every piece the clips must exist for (nuxt/app/config/voiceAnswerClips.json is generated
// from it, tests/services/spokenPieces.test.ts checks they match). Rule in docs/wiki/systems/Overlay Voice System.md.

export type SpokenLang = 'it' | 'en'

const IT_UNITS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove']
const IT_TEENS = ['dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove']
const IT_TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta']
const EN_UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const EN_TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

/** 0..99 in words. */
export function numberWords(n: number, lang: SpokenLang): string {
  if (lang === 'en') {
    if (n < 10) return EN_UNITS[n]!
    if (n < 20) return EN_TEENS[n - 10]!
    const unit = n % 10
    return EN_TENS[Math.floor(n / 10)]! + (unit ? '-' + EN_UNITS[unit] : '')
  }
  if (n < 10) return IT_UNITS[n]!
  if (n < 20) return IT_TEENS[n - 10]!
  const tens = IT_TENS[Math.floor(n / 10)]!, unit = n % 10
  if (!unit) return tens
  if (unit === 1 || unit === 8) return tens.slice(0, -1) + IT_UNITS[unit]
  return tens + (unit === 3 ? 'tré' : IT_UNITS[unit])
}

const IT_ORD = ['', 'primo', 'secondo', 'terzo', 'quarto', 'quinto', 'sesto', 'settimo', 'ottavo', 'nono', 'decimo']
const EN_ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth',
  'eleventh', 'twelfth', 'thirteenth']
export const MAX_POSITION = 60

/** "quinto", "ventitreesimo" / "fifth", "twenty-third". */
export function ordinalWords(n: number, lang: SpokenLang): string {
  if (lang === 'en') {
    if (n < EN_ORD.length) return EN_ORD[n]!
    const unit = n % 10, tens = Math.floor(n / 10)
    if (n < 20) return numberWords(n, 'en') + 'th'
    if (!unit) return EN_TENS[tens]!.slice(0, -1) + 'ieth'
    return EN_TENS[tens] + '-' + EN_ORD[unit]
  }
  if (n <= 10) return IT_ORD[n]!
  const word = numberWords(n, 'it').replace('tré', 'tre')
  if (word.endsWith('tre') || word.endsWith('sei')) return word + 'esimo'
  return word.slice(0, -1) + 'esimo'
}

/** A gap as it is said on the radio: 46 values instead of 99+ (Fable 16/12). null = "attaccato" (under 0.3 s). */
export function gapWords(ms: number, lang: SpokenLang): string | null {
  const t = Math.round(Math.abs(ms) / 100)               // tenths
  if (t < 3) return null
  if (t < 10) return t === 5 ? (lang === 'it' ? 'mezzo secondo' : 'half a second') : tenthsWords(t, lang)
  if (t < 30) {
    const s = Math.floor(t / 10), d = t % 10
    if (lang === 'en') return d ? `${numberWords(s, 'en')} point ${numberWords(d, 'en')} seconds` : (s === 1 ? 'one second' : `${numberWords(s, 'en')} seconds`)
    const head = s === 1 ? 'un secondo' : `${numberWords(s, 'it')} secondi`
    return d ? `${head} e ${numberWords(d, 'it')}` : head
  }
  if (t < 100) {
    const halves = Math.round(t / 5), s = Math.floor(halves / 2), half = halves % 2 === 1
    if (s >= 10) return lang === 'it' ? 'più di dieci secondi' : 'more than ten seconds'
    return lang === 'it' ? `${numberWords(s, 'it')} secondi${half ? ' e mezzo' : ''}` : `${numberWords(s, 'en')}${half ? ' and a half' : ''} seconds`
  }
  return lang === 'it' ? 'più di dieci secondi' : 'more than ten seconds'
}

function tenthsWords(t: number, lang: SpokenLang): string {
  if (lang === 'en') return t === 1 ? 'one tenth' : `${numberWords(t, 'en')} tenths`
  return t === 1 ? 'un decimo' : `${numberWords(t, 'it')} decimi`
}

/** A difference of pace a lap: "tre decimi", "mezzo secondo", "più di un secondo" (11 values). */
export function paceWords(ms: number, lang: SpokenLang): string {
  const t = Math.max(1, Math.round(Math.abs(ms) / 100))
  if (t >= 10) return lang === 'it' ? 'più di un secondo' : 'more than a second'
  return t === 5 ? (lang === 'it' ? 'mezzo secondo' : 'half a second') : tenthsWords(t, lang)
}

export function lapsWords(n: number, lang: SpokenLang, max = 10): string {
  if (n > max) return lang === 'it' ? `più di ${numberWords(max, 'it')} giri` : `more than ${numberWords(max, 'en')} laps`
  if (n === 1) return lang === 'it' ? 'un giro' : 'one lap'
  return lang === 'it' ? `${numberWords(n, 'it')} giri` : `${numberWords(n, 'en')} laps`
}

/** Every gap value said (for the vocabulary). */
export function allGapWords(lang: SpokenLang): string[] {
  const out = new Set<string>()
  for (let ms = 300; ms <= 12000; ms += 50) { const w = gapWords(ms, lang); if (w) out.add(w) }
  return [...out]
}
export function allPaceWords(lang: SpokenLang): string[] {
  const out = new Set<string>()
  for (let ms = 100; ms <= 2000; ms += 50) out.add(paceWords(ms, lang))
  return [...out]
}
