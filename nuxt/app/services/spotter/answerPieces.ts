// PIP-813 (owner 21/12, docs/wiki/decisions/2026-12-21-comandi-vocali-ridotti.md): every sentence Sara answers a voice
// order with - whole sentences, numbers in words. answerVocabulary() lists them all for the clip generator
// (scripts/spotter/generate_voice_answers.py reads app/config/voiceAnswerClips.json).
import { numberWords, type SpokenLang } from './spokenPieces'

export const FIXED = {
  it: {
    unknown: 'Ancora non lo so.',                     // only when a clip cannot be played (voiceAnswerSpeaker)
    repeat: 'Non ho capito, ripeti.', loading: "Un attimo, sto preparando l'ascolto.",
    offline: 'I comandi vocali non sono disponibili su questo PC.', mic: 'Microfono non disponibile.',
    // PIP-816 (owner 22/12): understood and started, then the outcome; what cannot be done says its true reason
    accepted: 'Ricevuto, applico.', failed: 'Non sono riuscita ad applicarla, riprova.',
    mandatory: 'Non posso toglierle, il cambio gomme è obbligatorio.', dryTrack: 'La pista è asciutta, servono gomme da asciutto.',
    inPits: 'Sei già ai box, non posso cambiarla.', fuelEnough: 'La benzina basta fino alla fine.',
    questionOpen: 'Ti applico la sosta, sì o no?',
    noTyres: 'Gomme tolte.', tyres: 'Gomme nuove impostate.', wet: 'Gomme da bagnato impostate.', dry: 'Gomme da asciutto impostate.',
    repair: 'Riparazioni messe.', noRepair: 'Riparazioni tolte.', oneLitre: 'Un litro messo.', noFuel: 'Benzina tolta.',
    stopSet: 'Ricevuto, sosta impostata.', stopDeclined: 'Va bene, niente sosta.',
    pressureFixed: 'Correzione pressioni applicata.', pressureNotReady: 'La correzione non è ancora pronta.', pressureEstimated: 'Pressioni stimate e impostate.',
    pressureAsk: 'La correzione pressioni è pronta. Vuoi che la applichi, sì o no?', pressureDeclined: 'Va bene, lascio le pressioni.',
    fuelSession: 'Benzina per tutta la sessione impostata.', fuelCapped: 'Metto il pieno: non basta per tutta la sessione.',
    fuelFull: 'Pieno impostato.', oneMinute: 'Benzina per un minuto impostata.',
    pitwallOpen: 'Pit Wall aperto.', pitwallClosed: 'Pit Wall chiuso.', pitwallOpening: 'Sto aprendo il Pit Wall.',
  },
  en: {
    unknown: "I don't know yet.",
    repeat: "Didn't catch that, say again.", loading: 'One moment, listening is starting.',
    offline: 'Voice commands are not available on this PC.', mic: 'Microphone not available.',
    accepted: 'Copy, on it.', failed: "I couldn't apply it, try again.",
    mandatory: "Can't do that, tyres are mandatory.", dryTrack: 'The track is dry, you need dry tyres.',
    inPits: "You're already in the pits, I can't change it.", fuelEnough: 'Fuel is good to the end.',
    questionOpen: 'Shall I apply the stop, yes or no?',
    noTyres: 'Tyres off.', tyres: 'New tyres set.', wet: 'Wet tyres set.', dry: 'Dry tyres set.',
    repair: 'Repairs on.', noRepair: 'Repairs off.', oneLitre: 'One litre set.', noFuel: 'Fuel off.',
    stopSet: 'Copy, stop set.', stopDeclined: 'Okay, no stop then.',
    pressureFixed: 'Pressure correction applied.', pressureNotReady: "The correction isn't ready yet.", pressureEstimated: 'Pressures estimated and set.',
    pressureAsk: 'The pressure correction is ready. Shall I apply it, yes or no?', pressureDeclined: 'Okay, pressures stay as they are.',
    fuelSession: 'Fuel for the whole session set.', fuelCapped: "Full tank: it won't last the whole session.",
    fuelFull: 'Full tank set.', oneMinute: 'Fuel for one minute set.',
    pitwallOpen: 'Pit Wall open.', pitwallClosed: 'Pit Wall closed.', pitwallOpening: "I'm opening the Pit Wall.",
  },
} as const

export const MAX_LITRES = 140          // the most the pit menu takes (desktop-app/runtime/mfdV4/limits.json transportMax)
export const TANKS = { min: 60, max: 140 } as const      // the tanks of the cars, for the sentence that states one
export const MAX_MINUTES = 180

/** "Benzina per venti minuti impostata." */
export function fuelMinutesSentence(m: number, lang: SpokenLang): string {
  if (m === 1) return FIXED[lang].oneMinute
  return lang === 'it' ? `Benzina per ${numberWords(m, 'it')} minuti impostata.` : `Fuel for ${numberWords(m, 'en')} minutes set.`
}

/** "Dieci litri messi."; zero is "Benzina tolta." */
export function litresSentence(l: number, lang: SpokenLang): string {
  if (l === 0) return FIXED[lang].noFuel
  if (l === 1) return FIXED[lang].oneLitre
  const words = numberWords(l, lang)
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} ${lang === 'it' ? 'litri messi.' : 'litres set.'}`
}

/** "Sono troppi litri, il massimo è centoventi." */
export function tankSentence(max: number, lang: SpokenLang): string {
  return lang === 'it' ? `Sono troppi litri, il massimo è ${numberWords(max, 'it')}.` : `That's too many litres, the maximum is ${numberWords(max, 'en')}.`
}

/** Every sentence, for the clip generator. */
export function answerVocabulary(lang: SpokenLang): string[] {
  const out = new Set<string>(Object.values(FIXED[lang]))
  for (let m = 1; m <= MAX_MINUTES; m++) out.add(fuelMinutesSentence(m, lang))
  for (let l = 1; l <= MAX_LITRES; l++) out.add(litresSentence(l, lang))
  for (let l = TANKS.min; l <= TANKS.max; l++) out.add(tankSentence(l, lang))
  return [...out]
}
