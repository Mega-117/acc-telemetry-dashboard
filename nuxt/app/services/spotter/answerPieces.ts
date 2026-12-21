// PIP-813 (owner 21/12, docs/wiki/decisions/2026-12-21-comandi-vocali-ridotti.md): every sentence Sara answers a voice
// order with - whole sentences, numbers in words. answerVocabulary() lists them all for the clip generator
// (scripts/spotter/generate_voice_answers.py reads app/config/voiceAnswerClips.json).
import { numberWords, type SpokenLang } from './spokenPieces'

export const FIXED = {
  it: {
    unknown: 'Ancora non lo so.',                     // only when a clip cannot be played (voiceAnswerSpeaker)
    repeat: 'Non ho capito, ripeti.', loading: "Un attimo, sto preparando l'ascolto.",
    offline: 'I comandi vocali non sono disponibili su questo PC.', mic: 'Microfono non disponibile.',
    failed: "C'è stato un problema, la modifica non è stata apportata.",
    noTyres: 'Gomme tolte.', tyres: 'Gomme nuove impostate.', wet: 'Gomme da bagnato impostate.', dry: 'Gomme da asciutto impostate.',
    repair: 'Riparazioni messe.', noRepair: 'Riparazioni tolte.', oneLitre: 'Un litro messo.',
    stopSet: 'Ricevuto, sosta impostata.', stopDeclined: 'Va bene, niente sosta.',
    pressureFixed: 'Pressioni corrette.', pressureEstimated: 'Pressioni stimate e impostate.',
    pressureAsk: 'Correzione pressioni pronta, la applico?', pressureDeclined: 'Va bene, lascio le pressioni.',
    fuelSession: 'Benzina per tutta la sessione impostata.', fuelCapped: 'Metto il pieno: non basta per tutta la sessione.',
    fuelFull: 'Pieno impostato.', oneMinute: 'Benzina per un minuto impostata.',
    pitwallOpen: 'Pit Wall aperto.', pitwallClosed: 'Pit Wall chiuso.', pitwallOpening: 'Sto aprendo il Pit Wall.',
  },
  en: {
    unknown: "I don't know yet.",
    repeat: "Didn't catch that, say again.", loading: 'One moment, listening is starting.',
    offline: 'Voice commands are not available on this PC.', mic: 'Microphone not available.',
    failed: 'There was a problem, the change was not made.',
    noTyres: 'Tyres off.', tyres: 'New tyres set.', wet: 'Wet tyres set.', dry: 'Dry tyres set.',
    repair: 'Repairs on.', noRepair: 'Repairs off.', oneLitre: 'One litre set.',
    stopSet: 'Copy, stop set.', stopDeclined: 'Okay, no stop then.',
    pressureFixed: 'Pressures corrected.', pressureEstimated: 'Pressures estimated and set.',
    pressureAsk: 'Pressure correction ready, shall I apply it?', pressureDeclined: 'Okay, pressures stay as they are.',
    fuelSession: 'Fuel for the whole session set.', fuelCapped: "Full tank: it won't last the whole session.",
    fuelFull: 'Full tank set.', oneMinute: 'Fuel for one minute set.',
    pitwallOpen: 'Pit Wall open.', pitwallClosed: 'Pit Wall closed.', pitwallOpening: "I'm opening the Pit Wall.",
  },
} as const

export const MAX_LITRES = 120
export const MAX_MINUTES = 180

/** "Benzina per venti minuti impostata." */
export function fuelMinutesSentence(m: number, lang: SpokenLang): string {
  if (m === 1) return FIXED[lang].oneMinute
  return lang === 'it' ? `Benzina per ${numberWords(m, 'it')} minuti impostata.` : `Fuel for ${numberWords(m, 'en')} minutes set.`
}

/** "Dieci litri messi." */
export function litresSentence(l: number, lang: SpokenLang): string {
  if (l === 1) return FIXED[lang].oneLitre
  const words = numberWords(l, lang)
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} ${lang === 'it' ? 'litri messi.' : 'litres set.'}`
}

/** Every sentence, for the clip generator. */
export function answerVocabulary(lang: SpokenLang): string[] {
  const out = new Set<string>(Object.values(FIXED[lang]))
  for (let m = 1; m <= MAX_MINUTES; m++) out.add(fuelMinutesSentence(m, lang))
  for (let l = 1; l <= MAX_LITRES; l++) out.add(litresSentence(l, lang))
  return [...out]
}
