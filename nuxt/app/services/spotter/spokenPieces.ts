// The numbers of Sara's spoken outcomes, in words: 1..199 (litres 1-120, minutes 1-180; PIP-807, PIP-813).
export type SpokenLang = 'it' | 'en'

const IT_UNITS = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove']
const IT_TEENS = ['dieci', 'undici', 'dodici', 'tredici', 'quattordici', 'quindici', 'sedici', 'diciassette', 'diciotto', 'diciannove']
const IT_TENS = ['', '', 'venti', 'trenta', 'quaranta', 'cinquanta', 'sessanta', 'settanta', 'ottanta', 'novanta']
const EN_UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const EN_TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

export function numberWords(n: number, lang: SpokenLang): string {
  if (n >= 100) {
    const rest = n - 100
    if (lang === 'en') return rest ? `a hundred and ${numberWords(rest, 'en')}` : 'a hundred'
    if (!rest) return 'cento'
    const tail = numberWords(rest, 'it')
    return tail.startsWith('o') ? `cent${tail}` : `cento${tail}`            // centotto, centottanta (as intents.py)
  }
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
