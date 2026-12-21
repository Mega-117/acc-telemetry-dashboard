// PIP-807 (owner 16/12): every piece an answer is made of. A piece is a whole stretch of speech (at least three words),
// numbers inside it in words; an answer joins pieces only where speech pauses. answerVocabulary() enumerates every
// piece for the clip generator (scripts/spotter/generate_voice_answers.py reads app/config/voiceAnswerClips.json).
import {
  allGapWords, allPaceWords, gapWords, lapsWords, MAX_POSITION, numberWords, ordinalWords, paceWords, type SpokenLang,
} from './spokenPieces'

const it = (lang: SpokenLang) => lang === 'it'
/** "il quinto" / "l'ottavo". */
const theOrdinal = (n: number) => { const w = ordinalWords(n, 'it'); return /^[aeiou]/.test(w) ? `l'${w}` : `il ${w}` }

export const FIXED = {
  it: {
    unknown: 'Ancora non lo so.', repeat: 'Non ho capito, ripeti.', loading: "Un attimo, sto preparando l'ascolto.",
    offline: 'I comandi vocali non sono disponibili su questo PC.', mic: 'Microfono non disponibile.',
    nobodyBehind: 'e nessuno dietro.', leading: 'Sei in testa, nessuno davanti.', noneBehind: 'Nessuno dietro di te.',
    attachedAhead: 'Sei attaccato a quello davanti.', attachedBehind: 'Hai quello dietro attaccato.',
    paceIntro: "Nell'ultimo giro è andato", paceSame: "Nell'ultimo giro ha girato come te.",
    catchYesAhead: 'Sì, gli prendi', catchNoAhead: 'No, ti prende lui', catchYesBehind: 'Sì, ti prende',
    catchNoBehind: 'No, gli prendi tu', samePace: 'No, avete lo stesso passo.',
    pushBehind: 'Spingi, quello dietro ti prende', pushAhead: 'Spingi, lo prendi',
    manageShort: 'Gestisci, con questa benzina non arrivi.', manageTight: 'Gestisci, sei al limite con la benzina.',
    manageNothing: 'Gestisci, con questo passo non cambia niente.',
    arrive: 'Arrivi in fondo,', justEnough: 'Arrivi in fondo, giusto giusto.', short: 'Non arrivi in fondo,',
    noPenalty: 'Nessuna penalità.', somePenalty: 'Sì, hai una penalità.',
    noStops: 'Nessuna sosta obbligatoria.', stopsDone: 'Soste obbligatorie fatte.', oneStop: 'Ti manca una sosta obbligatoria.',
    // SARA-RISPOSTA-02 (owner 16/12 night): "come sta la macchina?"
    carOk: 'La macchina è a posto, nessun danno.', carBody: 'Hai danni alla carrozzeria.',
    carSusp: 'Hai danni alle sospensioni.', carBoth: 'Hai danni alla carrozzeria e alle sospensioni.',
    manyStops: 'Ti mancano ancora più soste obbligatorie.', notRace: 'Non sei in gara.',
    forPosition: 'ed è per la posizione.', notForPosition: 'ma non è per la posizione.',
    notLapped: 'No, nessuno ti sta doppiando.', noBackmarkers: 'Nessun doppiato vicino.',
    overHour: "Manca più di un'ora,", oneMinute: 'Manca un minuto,', oneLapLeft: 'Manca un giro.',
    // PIP-807 (owner 16/12): Box by voice
    boxNoStop: "Non c'è nessuna sosta pronta.", boxAlreadySet: 'La sosta è già impostata.',
    boxTyresMandatory: 'Le gomme sono obbligatorie, restano.', boxNothingToRepair: "Non c'è niente da riparare.",
    boxNoQuestion: "Non c'è nessuna domanda aperta.", boxStale: 'La sosta è cambiata, riprova.',
    boxBusy: 'Sto già impostando la sosta.', boxNotRace: 'Solo in gara, non adesso.', boxFailed: 'Non sono riuscita a farlo.',
    boxDeclined: 'Va bene, niente sosta.', boxStopNow: 'Ricevuto, ti propongo la sosta.',
    boxNotNeeded: 'Non serve una sosta: niente di obbligatorio da fare, e la benzina basta fino in fondo.', boxNone: 'Nessuna sosta in programma.',
    boxPlanSet: 'La sosta è impostata:', boxPlanNext: 'Alla prossima sosta:', boxNoFuel: 'senza mettere benzina,',
    boxLotsOfFuel: 'più di cento litri di benzina,', boxOneLitre: 'un litro di benzina,',
    boxTyresRepair: 'gomme nuove e riparazione.', boxTyres: 'e le gomme nuove.', boxRepair: 'e la riparazione.',
    boxNoTyres: 'senza cambiare gomme.', boxReadyNow: 'La sosta è già pronta.', boxInOneMinute: 'Ti fermi tra un minuto.',
    boxOverHour: "Ti fermi tra più di un'ora.",
    // PIP-807 phase 2
    radioCheck: 'Ti sento forte e chiaro.', weatherSame: 'e non cambia niente.', fuelUnderLap: 'Hai benzina per meno di un giro.',
    // owner 21/12 (decisions/2026-12-21-sara-esito-comandi-ctrlk.md): the outcome of a Ctrl+K voice order
    ckPressureDone: 'Pressioni corrette.', ckPressureNotReady: 'La correzione non è ancora pronta.',
    ckEstimateDone: 'Pressioni stimate e impostate.', ckFuelSession: 'Benzina per tutta la sessione impostata.',
    ckFuelCapped: 'Metto il pieno: non basta per tutta la sessione.', ckFuelFull: 'Pieno impostato.',
    ckPitwallOpen: 'Pit Wall aperto.', ckPitwallClosed: 'Pit Wall chiuso.', ckPitwallOpening: 'Sto aprendo il Pit Wall.',
    ckPitwallAlreadyOpen: 'Il Pit Wall è già aperto.', ckPitwallAlreadyClosed: 'Il Pit Wall è già chiuso.',
    ckOnlyStopped: 'Posso farlo solo da fermo, ai box o in griglia.', ckPaused: 'Dalla pausa in pista non posso: torna ai box.',
    ckNoData: 'Non ricevo i dati del gioco.', ckSetupUnreadable: 'Non riesco a leggere il setup.',
    ckBusy: "Sto già facendo un'altra automazione.", ckSessionOnly: 'Benzina per la sessione solo in qualifica o in gara.',
    ckNotGt3: 'La stima delle pressioni è solo per le GT tre.', ckEstimateUnavailable: 'La stima delle pressioni non è disponibile.',
    ckPitwallUnavailable: 'Il Pit Wall non è disponibile adesso.', ckNoMinutes: 'Dimmi per quanti minuti.',
    ckTankUnknown: 'Non conosco la capienza del serbatoio.', ckFuelUnavailable: 'Non riesco a calcolare la benzina.',
    ckOneMinute: 'Benzina per un minuto impostata.',
    ckPressureAsk: 'Correzione pressioni pronta, la applico?', ckPressureDeclined: 'Va bene, lascio le pressioni.',
    ckPressureChanged: 'La correzione è cambiata, riprova.',
  },
  en: {
    unknown: "I don't know yet.", repeat: "Didn't catch that, say again.", loading: 'One moment, listening is starting.',
    offline: 'Voice commands are not available on this PC.', mic: 'Microphone not available.',
    nobodyBehind: 'and nobody behind.', leading: "You're leading, nobody ahead.", noneBehind: 'Nobody behind you.',
    attachedAhead: "You're right on the car ahead.", attachedBehind: 'The car behind is right on you.',
    paceIntro: 'Last lap he was', paceSame: 'Last lap he matched your pace.',
    catchYesAhead: 'Yes, you gain', catchNoAhead: 'No, he gains', catchYesBehind: 'Yes, he gains',
    catchNoBehind: 'No, you gain', samePace: 'No, same pace as you.',
    pushBehind: 'Push, the car behind catches you', pushAhead: 'Push, you catch him',
    manageShort: "Manage, you won't make it on this fuel.", manageTight: "Manage, you're tight on fuel.",
    manageNothing: 'Manage, at this pace nothing changes.',
    arrive: 'You make the finish,', justEnough: 'You make the finish, just about.', short: "You won't make the finish,",
    noPenalty: 'No penalty.', somePenalty: 'Yes, you have a penalty.',
    noStops: 'No mandatory stops.', stopsDone: 'Mandatory stops done.', oneStop: 'One mandatory stop to go.',
    carOk: 'The car is fine, no damage.', carBody: 'You have bodywork damage.',
    carSusp: 'You have suspension damage.', carBoth: 'You have bodywork and suspension damage.',
    manyStops: 'Several mandatory stops to go.', notRace: 'Not a race.',
    forPosition: 'and it is for position.', notForPosition: 'but not for position.',
    notLapped: 'No, nobody is lapping you.', noBackmarkers: 'No backmarkers close.',
    overHour: 'More than an hour left,', oneMinute: 'One minute left,', oneLapLeft: 'One lap to go.',
    boxNoStop: "There's no stop ready yet.", boxAlreadySet: 'The stop is already set.',
    boxTyresMandatory: 'The tyres are mandatory, they stay.', boxNothingToRepair: "There's nothing to repair.",
    boxNoQuestion: "There's no open question.", boxStale: 'The stop changed, try again.',
    boxBusy: "I'm already setting the stop.", boxNotRace: 'Only in the race, not now.', boxFailed: "I couldn't do that.",
    boxDeclined: 'Okay, no stop then.', boxStopNow: "Copy, I'll propose the stop.",
    boxNotNeeded: 'No stop needed: nothing mandatory left, and the fuel lasts to the end.', boxNone: 'No stop planned.',
    boxPlanSet: 'The stop is set:', boxPlanNext: 'At the next stop:', boxNoFuel: 'no fuel added,',
    boxLotsOfFuel: 'over a hundred litres of fuel,', boxOneLitre: 'one litre of fuel,',
    boxTyresRepair: 'new tyres and repairs.', boxTyres: 'and new tyres.', boxRepair: 'and the repairs.',
    boxNoTyres: 'no tyre change.', boxReadyNow: 'The stop is ready now.', boxInOneMinute: 'You stop in one minute.',
    boxOverHour: 'You stop in over an hour.',
    radioCheck: 'Loud and clear.', weatherSame: 'and no change coming.', fuelUnderLap: 'You have fuel for less than a lap.',
    ckPressureDone: 'Pressures corrected.', ckPressureNotReady: 'The correction is not ready yet.',
    ckEstimateDone: 'Pressures estimated and set.', ckFuelSession: 'Fuel for the whole session set.',
    ckFuelCapped: "Full tank: it won't last the whole session.", ckFuelFull: 'Full tank set.',
    ckPitwallOpen: 'Pit Wall open.', ckPitwallClosed: 'Pit Wall closed.', ckPitwallOpening: "I'm opening the Pit Wall.",
    ckPitwallAlreadyOpen: 'The Pit Wall is already open.', ckPitwallAlreadyClosed: 'The Pit Wall is already closed.',
    ckOnlyStopped: 'Only when stopped, in the pits or on the grid.', ckPaused: "Not from the pause on track: go back to the pits.",
    ckNoData: "I'm not getting the game's data.", ckSetupUnreadable: "I can't read the setup.",
    ckBusy: "I'm already running another automation.", ckSessionOnly: 'Session fuel only in qualifying or the race.',
    ckNotGt3: 'The pressure estimate is only for GT three cars.', ckEstimateUnavailable: 'The pressure estimate is not available.',
    ckPitwallUnavailable: 'The Pit Wall is not available now.', ckNoMinutes: 'Tell me how many minutes.',
    ckTankUnknown: "I don't know the tank size.", ckFuelUnavailable: "I can't work out the fuel.",
    ckOneMinute: 'Fuel for one minute set.',
    ckPressureAsk: 'Pressure correction ready, shall I apply it?', ckPressureDeclined: 'Okay, pressures stay as they are.',
    ckPressureChanged: 'The correction changed, try again.',
  },
} as const

export const PENALTY_PIECES: Record<number, { it: string, en: string }> = {
  1: { it: 'Sì, hai un drive-through.', en: 'Yes, you have a drive-through.' },
  2: { it: 'Sì, hai uno stop and go di dieci secondi.', en: 'Yes, a ten second stop and go.' },
  3: { it: 'Sì, hai uno stop and go di venti secondi.', en: 'Yes, a twenty second stop and go.' },
  4: { it: 'Sì, hai uno stop and go di trenta secondi.', en: 'Yes, a thirty second stop and go.' },
  14: { it: 'Sì, tempo aggiunto a fine gara.', en: 'Yes, time added at the end.' },
}
for (const [alias, to] of [[7, 1], [19, 1], [8, 2], [9, 3], [10, 4]] as const) PENALTY_PIECES[alias] = PENALTY_PIECES[to]!

/** Pieces with a value inside. gap null = "attaccato" (under 0.3 s). */
export const piece = {
  youAre: (pos: number, lang: SpokenLang) => it(lang) ? `Adesso sei ${ordinalWords(pos, 'it')},` : `You're running ${ordinalWords(pos, 'en')},`,
  aheadGap: (gap: string | null, lang: SpokenLang) => it(lang)
    ? (gap === null ? 'attaccato a quello davanti,' : `a ${gap} da quello davanti,`)
    : (gap === null ? 'right on the car ahead,' : `${gap} off the car ahead,`),
  behindGap: (gap: string | null, lang: SpokenLang) => it(lang)
    ? (gap === null ? 'e con quello dietro attaccato.' : `e a ${gap} da quello dietro.`)
    : (gap === null ? 'and the car behind right on you.' : `and ${gap} clear of the car behind.`),
  gapAhead: (gap: string, lang: SpokenLang) => it(lang) ? `Quello davanti è a ${gap}.` : `The car ahead is ${gap} away.`,
  gapBehind: (gap: string, lang: SpokenLang) => it(lang) ? `Quello dietro è a ${gap}.` : `The car behind is ${gap} back.`,
  faster: (pace: string, lang: SpokenLang) => it(lang) ? `${pace} più forte di te.` : `${pace} quicker than you.`,
  slower: (pace: string, lang: SpokenLang) => it(lang) ? `${pace} più piano di te.` : `${pace} slower than you.`,
  perLap: (pace: string, lang: SpokenLang) => it(lang) ? `${pace} al giro.` : `${pace} a lap.`,
  inLaps: (n: number, lang: SpokenLang) => it(lang) ? `in ${lapsWords(n, 'it')}.` : `in ${lapsWords(n, 'en')}.`,
  fuelFor: (n: number, lang: SpokenLang) => it(lang) ? `Hai benzina per ${lapsWords(n, 'it', 30)}.` : `You have fuel for ${lapsWords(n, 'en', 30)}.`,
  margin: (n: number, lang: SpokenLang) => it(lang) ? `con ${lapsWords(n, 'it')} di margine.` : `with ${lapsWords(n, 'en')} to spare.`,
  shortBy: (n: number, lang: SpokenLang) => it(lang)
    ? (n === 1 ? 'ti manca un giro di benzina.' : `ti mancano ${lapsWords(n, 'it')} di benzina.`)
    : `you're ${lapsWords(n, 'en')} short.`,
  lapsLeft: (n: number, lang: SpokenLang) => it(lang) ? `Mancano ${lapsWords(n, 'it', 60)}.` : `${lapsWords(n, 'en', 60)} to go.`.replace(/^./, c => c.toUpperCase()),
  minutesLeft: (m: number, lang: SpokenLang) => it(lang) ? `Mancano ${numberWords(m, 'it')} minuti,` : `${numberWords(m, 'en')} minutes left,`.replace(/^./, c => c.toUpperCase()),
  aboutLaps: (n: number, lang: SpokenLang) => it(lang) ? `circa ${lapsWords(n, 'it', 60)}.` : `about ${lapsWords(n, 'en', 60)}.`,
  stops: (n: number, lang: SpokenLang) => it(lang) ? `Ti mancano ${numberWords(n, 'it')} soste obbligatorie.` : `${numberWords(n, 'en')} mandatory stops to go.`.replace(/^./, c => c.toUpperCase()),
  trackAheadRace: (pos: number, lang: SpokenLang) => it(lang) ? `Davanti in pista c'è ${theOrdinal(pos)},` : `On track ahead is the car in ${ordinalWords(pos, 'en')},`,
  trackAheadPractice: (pos: number, lang: SpokenLang) => it(lang) ? `In pista davanti hai ${theOrdinal(pos)}.` : `On track ahead you have the car in ${ordinalWords(pos, 'en')}.`,
  lappedBy: (pos: number, lang: SpokenLang) => it(lang) ? `Sì, ti sta doppiando ${theOrdinal(pos)},` : `Yes, the car in ${ordinalWords(pos, 'en')} is lapping you,`,
  lapperAt: (gap: string | null, lang: SpokenLang) => it(lang)
    ? (gap === null ? 'ed è attaccato.' : `ed è a ${gap}.`) : (gap === null ? 'right behind you.' : `${gap} back.`),
  backmarkers: (n: number, lang: SpokenLang) => it(lang)
    ? (n === 1 ? 'Sì, hai un doppiato davanti,' : n > 10 ? 'Sì, hai più di dieci doppiati davanti,' : `Sì, hai ${numberWords(n, 'it')} doppiati davanti,`)
    : (n === 1 ? 'Yes, one backmarker ahead,' : n > 10 ? 'Yes, more than ten backmarkers ahead,' : `Yes, ${numberWords(n, 'en')} backmarkers ahead,`),
  firstAt: (gap: string | null, lang: SpokenLang) => it(lang)
    ? (gap === null ? 'il primo è attaccato.' : `il primo è a ${gap}.`) : (gap === null ? 'the first right ahead.' : `the first ${gap} ahead.`),
}

/** PIP-807: the litres of a stop, whole litres in words. */
export function fuelAddPiece(litres: number, lang: SpokenLang): string {
  const l = Math.round(litres)
  if (l <= 0) return FIXED[lang].boxNoFuel
  if (l === 1) return FIXED[lang].boxOneLitre
  if (l > 100) return FIXED[lang].boxLotsOfFuel
  if (l === 100) return it(lang) ? 'cento litri di benzina,' : 'a hundred litres of fuel,'
  return it(lang) ? `${numberWords(l, 'it')} litri di benzina,` : `${numberWords(l, 'en')} litres of fuel,`
}

/** The end of "what's in the stop": tyres and repair. */
export function stopPartsPiece(tyres: boolean, repair: boolean, lang: SpokenLang): string {
  const F = FIXED[lang]
  return tyres && repair ? F.boxTyresRepair : tyres ? F.boxTyres : repair ? F.boxRepair : F.boxNoTyres
}

/** "Ti fermi tra dodici minuti." - like the time left: one by one to 20, then by five. */
export function stopInPiece(m: number, lang: SpokenLang): string {
  if (m <= 1) return FIXED[lang].boxInOneMinute
  if (m > 60) return FIXED[lang].boxOverHour
  const n = m <= 20 ? m : Math.round(m / 5) * 5
  return it(lang) ? `Ti fermi tra ${numberWords(n, 'it')} minuti.` : `You stop in ${numberWords(n, 'en')} minutes.`
}

// PIP-807 phase 2: the weather now (ACC rain levels 0-5) and the next change, like the radio forecast
const RAIN_NOW = {
  it: ['Adesso non piove,', 'Adesso sta piovigginando,', "Adesso c'è pioggia leggera,", "Adesso c'è pioggia media,",
    "Adesso c'è pioggia forte,", "Adesso c'è un temporale,"],
  en: ["It's dry right now,", "It's drizzling right now,", 'Light rain right now,', 'Medium rain right now,',
    'Heavy rain right now,', 'A storm right now,'],
} as const
const RAIN_UP = {
  it: ['', "un po' di pioviggine", 'pioggia leggera', 'pioggia media', 'pioggia forte', 'un temporale'],
  en: ['', 'some drizzle', 'light rain', 'medium rain', 'heavy rain', 'a storm'],
} as const
const RAIN_DOWN = {
  it: ['smette di piovere', 'cala a pioviggine', 'cala a pioggia leggera', 'cala a pioggia media', 'cala a pioggia forte', ''],
  en: ['the rain stops', 'it eases to drizzle', 'it eases to light rain', 'it eases to medium rain', 'it eases to heavy rain', ''],
} as const

export function rainNowPiece(level: number, lang: SpokenLang): string { return RAIN_NOW[lang][level]! }

export function rainChangePiece(now: number, next: number, minutes: 10 | 30, lang: SpokenLang): string {
  const when = it(lang) ? (minutes === 10 ? 'fra dieci minuti' : "fra mezz'ora") : (minutes === 10 ? 'in ten minutes' : 'in half an hour')
  if (next > now) return it(lang) ? `${when} arriva ${RAIN_UP.it[next]}.` : `${when}, ${RAIN_UP.en[next]} coming.`
  return it(lang) ? `${when} ${RAIN_DOWN.it[next]}.` : `${when}, ${RAIN_DOWN.en[next]}.`
}

/** Minutes as said: one by one to 20, then by five; over an hour one piece. */
/** Owner 21/12: "Benzina per venti minuti impostata." - one whole sentence per value (1..180), its own clip. */
export function ckFuelMinutesPiece(m: number, lang: SpokenLang): string {
  if (m === 1) return FIXED[lang].ckOneMinute
  return it(lang) ? `Benzina per ${minutesWords(m, 'it')} minuti impostata.` : `Fuel for ${minutesWords(m, 'en')} minutes set.`
}
/** 2..180 in words: "centottanta", "centotto" (cento drops its o before an o), "a hundred and twenty". */
function minutesWords(m: number, lang: SpokenLang): string {
  if (m < 100) return numberWords(m, lang)
  const rest = m - 100
  if (lang === 'en') return rest ? `a hundred and ${numberWords(rest, 'en')}` : 'a hundred'
  if (!rest) return 'cento'
  const tail = numberWords(rest, 'it')
  return tail.startsWith('o') ? `cent${tail}` : `cento${tail}`              // centotto, centottanta (as intents.py)
}

export function minutesPiece(m: number, lang: SpokenLang): string {
  if (m <= 1) return FIXED[lang].oneMinute
  if (m > 60) return FIXED[lang].overHour
  return piece.minutesLeft(m <= 20 ? m : Math.round(m / 5) * 5, lang)
}

export function lapsLeftPiece(n: number, lang: SpokenLang): string {
  return n === 1 ? FIXED[lang].oneLapLeft : piece.lapsLeft(n, lang)
}

export function stopsPiece(n: number, lang: SpokenLang): string {
  return n === 1 ? FIXED[lang].oneStop : n > 5 ? FIXED[lang].manyStops : piece.stops(n, lang)
}

/** Every piece, for the clip generator. */
export function answerVocabulary(lang: SpokenLang): string[] {
  const out = new Set<string>(Object.values(FIXED[lang]))
  for (const p of Object.values(PENALTY_PIECES)) out.add(p[lang])
  const gaps: Array<string | null> = [null, ...allGapWords(lang), ...[1, 2, 3].map(n => lapsWords(n, lang, 2))]
  const paces = allPaceWords(lang)
  for (let pos = 1; pos <= MAX_POSITION; pos++) {
    out.add(piece.youAre(pos, lang)); out.add(piece.trackAheadRace(pos, lang)); out.add(piece.trackAheadPractice(pos, lang))
    out.add(piece.lappedBy(pos, lang))
  }
  for (const gap of gaps) {
    out.add(piece.aheadGap(gap, lang)); out.add(piece.behindGap(gap, lang)); out.add(piece.lapperAt(gap, lang)); out.add(piece.firstAt(gap, lang))
    if (gap !== null) { out.add(piece.gapAhead(gap, lang)); out.add(piece.gapBehind(gap, lang)) }
  }
  for (const pace of paces) { out.add(piece.faster(pace, lang)); out.add(piece.slower(pace, lang)); out.add(piece.perLap(pace, lang)) }
  for (let n = 1; n <= 11; n++) { out.add(piece.inLaps(n, lang)); out.add(piece.margin(n, lang)); out.add(piece.shortBy(n, lang)); out.add(piece.backmarkers(n, lang)) }
  for (let n = 1; n <= 31; n++) out.add(piece.fuelFor(n, lang))
  for (let n = 1; n <= 61; n++) { out.add(lapsLeftPiece(n, lang)); out.add(piece.aboutLaps(n, lang)) }
  for (let m = 1; m <= 61; m++) out.add(minutesPiece(m, lang))
  for (let n = 1; n <= 6; n++) out.add(stopsPiece(n, lang))
  for (let l = 0; l <= 101; l++) out.add(fuelAddPiece(l, lang))
  for (let m = 1; m <= 61; m++) out.add(stopInPiece(m, lang))
  for (let m = 1; m <= 180; m++) out.add(ckFuelMinutesPiece(m, lang))
  for (let now = 0; now <= 5; now++) {
    out.add(rainNowPiece(now, lang))
    for (let next = 0; next <= 5; next++) if (next !== now) for (const m of [10, 30] as const) out.add(rainChangePiece(now, next, m, lang))
  }
  return [...out]
}

export { gapWords, paceWords }
