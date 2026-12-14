// PIP-801 (owner 14/12): the spotter's answer to a question the driver asked by voice (push-to-talk).
// Pure: the question (logger_core/voice_commands/intents.py ids) + what the audio window knows (fast state, standings)
// -> one short sentence, or a "non lo so" when the data is not there (never an invented number).
// Decided 14/12: "quello davanti/dietro" = in the standings; "quanto gira" = recent pace (here the last valid lap,
// the only lap time the standings carry); "devo spingere?" = "spingi" or "gestisci" with the reason.

export type AnswerLang = 'it' | 'en'

export interface RivalView {
  position: number, laps: number, spline: number, lastLapMs: number | null, inPit: boolean
  /** Physical gap from my car as the standings publish it (race_state relative gaps): + ahead, - behind, ms. */
  gapMs?: number | null
  /** Whole laps between us when we are not on the same lap (sign as gapMs). */
  gapLaps?: number | null
  /** The gap is the logger's distance estimate, not a measured crossing. */
  gapEstimated?: boolean
  /** No news from this car for more than 5 s: its place on track is old (Sol 14/12). */
  stale?: boolean
  /** How old this car's place is, ms (the logger's stamp against now). */
  ageMs?: number | null
}

export interface AnswerData {
  me: RivalView | null
  cars: RivalView[]                    // every other car of the session
  /** Cars in the standings, me included, even those without a position yet (Sol 14/12: "nobody behind" only when I am last of them). */
  carCount?: number | null
  /** A race (laps ahead / behind mean doubling); false in practice and qualifying, null when not known (Astra 14/12). */
  isRace?: boolean | null
  /** The leader crossed the line after the clock's zero: the others end at their next crossing (logger, Sol 14/12). */
  leaderFinished?: boolean | null
  myLapMs: number | null               // my reference lap (last valid, else best)
  /** Where my car is in the lap, 0..1 (the fast state's, else the standings'). */
  lapFraction?: number | null
  lapsLeft: number | null
  timeLeftMs: number | null
  fuelLapsLeft: number | null
  tyres: Array<{ pressurePsi?: number | null, coreTempC?: number | null, pressureLossPsi?: number | null,
    brakeTempC?: number | null, padLifePct?: number | null }>
  penalty: number | null               // ACC's penalty type (0 = none, null = not known)
  missingStops: number | null          // mandatory stops still owed (255 = none in this race, null = not known)
}

const WHEELS = { it: ['anteriore sinistra', 'anteriore destra', 'posteriore sinistra', 'posteriore destra'],
  en: ['front left', 'front right', 'rear left', 'rear right'] } as const
const PENALTY_WORDS: Record<number, { it: string, en: string }> = {
  1: { it: 'drive-through', en: 'a drive-through' }, 7: { it: 'drive-through', en: 'a drive-through' },
  19: { it: 'drive-through', en: 'a drive-through' },
  2: { it: 'stop and go di dieci secondi', en: 'a ten second stop and go' }, 8: { it: 'stop and go di dieci secondi', en: 'a ten second stop and go' },
  3: { it: 'stop and go di venti secondi', en: 'a twenty second stop and go' }, 9: { it: 'stop and go di venti secondi', en: 'a twenty second stop and go' },
  4: { it: 'stop and go di trenta secondi', en: 'a thirty second stop and go' }, 10: { it: 'stop and go di trenta secondi', en: 'a thirty second stop and go' },
  14: { it: 'tempo aggiunto a fine gara', en: 'time added at the end' },
}

const say = (lang: AnswerLang, it: string, en: string) => lang === 'it' ? it : en
const unknown = (lang: AnswerLang) => say(lang, 'Non ho ancora il dato.', "I don't have that yet.")

/** "1:48.3" read as "uno quarantotto e tre" / "one forty-eight point three" by the voice. */
export function lapWords(ms: number, lang: AnswerLang): string {
  const tenths = Math.round(ms / 100)
  const m = Math.floor(tenths / 600), s = Math.floor((tenths % 600) / 10), t = tenths % 10
  const ss = String(s).padStart(2, '0')
  return m > 0 ? say(lang, `${m} ${ss} e ${t}`, `${m} ${ss} point ${t}`) : say(lang, `${s} e ${t}`, `${s} point ${t}`)
}

function secondsWords(ms: number, lang: AnswerLang): string {
  const tenths = Math.round(Math.abs(ms) / 100)
  const s = Math.floor(tenths / 10), t = tenths % 10
  return say(lang, `${s} e ${t}`, `${s} point ${t}`)
}

/** The standings neighbour; null when I am first/last - undefined when it should be there but is not known. */
function neighbour(data: AnswerData, offset: -1 | 1): RivalView | null | undefined {
  if (!data.me) return undefined
  const wanted = data.me.position + offset
  const found = data.cars.find(c => c.position === wanted)
  if (found) {
    // Astra 14/12: the gap is physical - a rival almost a lap ahead in the race can be just behind on the track. A sign
    // that does not match the standings is not this race gap: kept as not known.
    const wrongSide = typeof found.gapMs === 'number' && (offset === -1 ? found.gapMs < 0 : found.gapMs > 0)
    return wrongSide ? { ...found, gapMs: null } : found
  }
  if (offset === -1 && data.me.position === 1) return null
  if (offset === 1 && typeof data.carCount === 'number' && data.me.position >= data.carCount) return null
  return undefined                                 // (Sol 14/12: P5 with P4 missing is not "sei primo")
}

/** The measured gap to a rival, as words; null when not published (never estimated from the map here). */
function gapWords(rival: RivalView, lang: AnswerLang): string | null {
  if (typeof rival.gapLaps === 'number' && rival.gapLaps !== 0) {
    const n = Math.abs(rival.gapLaps)
    return n === 1 ? say(lang, 'un giro', 'one lap') : say(lang, `${n} giri`, `${n} laps`)
  }
  if (typeof rival.gapMs !== 'number') return null
  return `${rival.gapEstimated ? say(lang, 'circa ', 'about ') : ''}${secondsWords(rival.gapMs, lang)}`
}

/** Seconds a lap the rival is faster than me (+) or slower (-), from both last valid laps; null without them. */
function rivalFaster(data: AnswerData, rival: RivalView | null | undefined): number | null {
  if (!rival?.lastLapMs || !data.me?.lastLapMs) return null
  return data.me.lastLapMs - rival.lastLapMs
}

/** Laps still to drive: the lap counter, or the clock at my pace in a timed race; null when neither is known. */
const LINE_ZONE = 0.05
/** Laps still to drive. A timed race counts from where the car is, like "Benzina sessione"
 *  (logger_core/tyre_engineer/strategy.py laps_left): the lap in progress to the line, then whole laps until the one
 *  that starts with the clock above zero (Sol 14/12: Spa half way round, 9:05 left, 2:18 laps = 4.5, not 4). */
function lapsFrom(rest: number, left: number, pace: number): number {
  return left <= rest * pace ? rest : rest + Math.ceil((left - rest * pace) / pace)
}

/** The latest moment the leader can finish (his first crossing at or after the clock's zero), his next crossing being
 *  anywhere in [earliestMs, latestMs]. Exact over the whole interval (Sol 14/12: three samples missed the worst case):
 *  a crossing just before the zero means one more lap for him - the finish then is one lap after the zero. */
function latestLeaderFinish(earliestMs: number, latestMs: number, left: number, lapMs: number): number {
  const finishAt = (t: number) => {
    let x = t
    while (x < 0) x += lapMs
    return x >= left ? x : x + Math.ceil((left - x) / lapMs) * lapMs
  }
  let worst = finishAt(latestMs)
  // some crossing in the interval may fall just short of the zero: its finish is a lap later, ~ left + lapMs
  for (let k = -1; k <= Math.ceil((left - earliestMs) / lapMs) + 1; k++) {
    if (earliestMs + k * lapMs < left && left <= latestMs + k * lapMs) worst = Math.max(worst, left + lapMs)
  }
  return worst
}

/** The earliest moment the leader can finish: a crossing right at the zero ends it at once (Sol 14/12). */
function earliestLeaderFinish(earliestMs: number, latestMs: number, left: number, lapMs: number): number {
  // (Astra 14/12: past the zero a crossing already behind us - his place older than his gap to the line - may have been
  // the finish, its packet not here yet: the earliest finish is now)
  if (left <= 0 && earliestMs <= 0) return 0
  const finishAt = (t: number) => {
    let x = t
    while (x < 0) x += lapMs
    return x >= left ? x : x + Math.ceil((left - x) / lapMs) * lapMs
  }
  let best = finishAt(earliestMs)
  for (let k = -1; k <= Math.ceil((left - earliestMs) / lapMs) + 1; k++) {
    if (earliestMs + k * lapMs < left && left <= latestMs + k * lapMs) best = Math.min(best, left)
  }
  return best
}

/** Laps until my first crossing after the leader's finish: a timed race ends for me there, not at my own clock. */
function lapsAfterFinish(rest: number, pace: number, finishMs: number): number {
  const first = rest * pace
  return rest + (first > finishMs ? 0 : Math.floor((finishMs - first) / pace) + 1)
}

/** The laps still to drive, as a range when it cannot be known exactly (Sol 14/12):
 *  - near the line (last few % of the lap) ACC may already count the lap done, or not: the rest of this lap, or a whole one;
 *  - in a timed race a car that is not the leader ends at its first crossing after the leader's finish: one more lap
 *    possible (counted from the leader's place and pace when known, else one more lap);
 *  Fuel and push are judged on this range: "arrivi" / "no threat" only when it holds for the most laps. */
function lapsRange(data: AnswerData): { low: number, high: number } | null {
  if (data.lapsLeft !== null && data.lapsLeft > 0) return { low: data.lapsLeft, high: data.lapsLeft }
  if (data.timeLeftMs === null || !data.myLapMs) return null
  // (Sol 14/12: at zero the lap in progress is still to drive - like strategy.py, the clock clamps at 0)
  const pace = data.myLapMs, left = Math.max(0, data.timeLeftMs)
  const f = data.lapFraction ?? data.me?.spline
  if (typeof f !== 'number' || !(f >= 0 && f < 1)) {
    if (left <= 0) return null
    const n = Math.ceil(left / pace)
    return { low: n, high: data.me?.position === 1 || data.isRace === false ? n : Infinity }   // where I am in the lap not known either
  }
  const rests = 1 - f < LINE_ZONE ? [1 - f, 1] : [1 - f]   // strategy.py's line zone: either, never chosen blindly
  const own = rests.map(r => lapsFrom(r, left, pace))
  let worst = own
  let fewest = own
  // (Sol 14/12: only a race ends with the leader - practice and qualifying end at the clock for everyone)
  if (data.isRace !== false && data.me?.position !== 1 && data.leaderFinished !== true) {
    const lead = data.cars.find(c => c.position === 1)
    // (Astra 14/12: only with the leader's own valid lap - my pace for his could move his crossing past the zero)
    // His place is moved on by its age, and +-1 s of doubt either way: a crossing that close to the zero or to mine
    // counts the extra lap (Astra 14/12: a 4 s old place said "arrivi" one second short).
    if (lead && !lead.inPit && !lead.stale && lead.lastLapMs) {
      const toLine = (1 - lead.spline) * lead.lastLapMs - (lead.ageMs ?? 0)
      const doubt = 1000
      const finish = latestLeaderFinish(toLine - doubt, toLine + doubt, left, lead.lastLapMs)
      worst = rests.map(r => lapsAfterFinish(r, pace, finish))
      // (Sol 14/12: the leader known moves the fewest laps too - his earliest finish, not my own clock)
      const soonest = earliestLeaderFinish(toLine - doubt, toLine + doubt, left, lead.lastLapMs)
      fewest = rests.map(r => lapsAfterFinish(r, pace, soonest))
    } else {
      // (Astra, Sol 14/12: the leader not known - his finish can be up to one of HIS laps after the zero, and his lap is
      // not known: no bound holds. Never "arrivi" then; "non arrivi" only when even the fewest laps are not covered)
      worst = [Infinity]
    }
  }
  return { low: Math.min(...fewest), high: Math.max(...own, ...fewest, ...worst) }   // (Astra 14/12: never inverted)
}

export function answerQuestion(intent: string | null, data: AnswerData, lang: AnswerLang): string {
  const ahead = neighbour(data, -1), behind = neighbour(data, 1)
  switch (intent) {
    case null:
      return say(lang, 'Non ho capito, ripeti.', "Didn't catch that, say again.")
    case 'brakes_status': {
      const temps = data.tyres.map(t => t.brakeTempC).filter((v): v is number => typeof v === 'number')
      const pads = data.tyres.map(t => t.padLifePct).filter((v): v is number => typeof v === 'number')
      if (temps.length < 4) return unknown(lang)
      const front = Math.round(Math.max(...temps.slice(0, 2))), rear = Math.round(Math.max(...temps.slice(2)))
      const pad = pads.length ? Math.round(Math.min(...pads)) : null
      return say(lang, `Freni: anteriori ${front} gradi, posteriori ${rear}.${pad !== null ? ` Pastiglie al ${pad} per cento.` : ''}`,
        `Brakes: fronts ${front} degrees, rears ${rear}.${pad !== null ? ` Pads at ${pad} percent.` : ''}`)
    }
    case 'tyres_status':
    case 'tyre_pressures': {
      const p = data.tyres.map(t => t.pressurePsi)
      if (p.length < 4 || p.some(v => typeof v !== 'number')) return unknown(lang)
      const lost = data.tyres.map((t, i) => [i, t.pressureLossPsi ?? 0] as const).filter(([, v]) => v >= 0.1)
      const base = say(lang, `Pressioni: ${p.map(v => (v as number).toFixed(1).replace('.', ' e ')).join(', ')}.`,
        `Pressures: ${p.map(v => (v as number).toFixed(1)).join(', ')}.`)
      const loss = lost.length ? ' ' + lost.map(([i, v]) => say(lang, `Persi ${v.toFixed(1).replace('.', ' e ')} sulla ${WHEELS.it[i]}.`,
        `Lost ${v.toFixed(1)} on the ${WHEELS.en[i]}.`)).join(' ') : ''
      if (intent === 'tyre_pressures') return base + loss
      const temps = data.tyres.map(t => t.coreTempC).filter((v): v is number => typeof v === 'number')
      const temp = temps.length ? say(lang, ` Temperature tra ${Math.round(Math.min(...temps))} e ${Math.round(Math.max(...temps))} gradi.`,
        ` Temperatures ${Math.round(Math.min(...temps))} to ${Math.round(Math.max(...temps))} degrees.`) : ''
      return base + temp + loss
    }
    case 'race_status': {
      if (!data.me) return unknown(lang)
      const ga = ahead ? gapWords(ahead, lang) : null, gb = behind ? gapWords(behind, lang) : null
      return say(lang, `Sei P${data.me.position}.${ga ? ` Davanti a ${ga}.` : ''}${gb ? ` Dietro a ${gb}.` : ''}`,
        `You're P${data.me.position}.${ga ? ` Ahead ${ga}.` : ''}${gb ? ` Behind ${gb}.` : ''}`)
    }
    case 'time_left': {
      if (data.lapsLeft !== null && data.lapsLeft > 0) return say(lang, `Mancano ${data.lapsLeft} giri.`, `${data.lapsLeft} laps to go.`)
      if (data.timeLeftMs !== null && data.timeLeftMs > 0) {
        const min = Math.ceil(data.timeLeftMs / 60000)
        const laps = data.myLapMs ? Math.ceil(data.timeLeftMs / data.myLapMs) : null
        return say(lang, `Mancano ${min} minuti${laps ? `, circa ${laps} giri` : ''}.`, `${min} minutes left${laps ? `, about ${laps} laps` : ''}.`)
      }
      return unknown(lang)
    }
    case 'fuel_status': {
      if (data.fuelLapsLeft === null) return unknown(lang)
      const range = lapsRange(data)                        // (Sol 14/12: a lap counter at 0 in a timed race is not "nothing to go")
      const laps = Math.floor(data.fuelLapsLeft)
      if (range === null) return say(lang, `Benzina per ${laps} giri.`, `Fuel for ${laps} laps.`)
      // "arrivi" only if the fuel covers the most laps, "non arrivi" only if it misses the fewest; between: not known
      if (data.fuelLapsLeft >= range.high) {
        const margin = Math.floor(data.fuelLapsLeft - range.high)
        return say(lang, `Arrivi, ${margin === 1 ? 'un giro' : `${margin} giri`} di margine.`, `You make it, ${margin} ${margin === 1 ? 'lap' : 'laps'} spare.`)
      }
      if (data.fuelLapsLeft >= range.low) return unknown(lang)
      const short = Math.ceil(range.low - data.fuelLapsLeft)
      return say(lang, `Non arrivi: ${short === 1 ? 'manca un giro' : `mancano ${short} giri`} di benzina.`, `Short by ${short} ${short === 1 ? 'lap' : 'laps'} of fuel.`)
    }
    case 'gap_ahead': case 'gap_behind': {
      const isAhead = intent === 'gap_ahead'
      const rival = isAhead ? ahead : behind
      if (rival === undefined) return unknown(lang)
      if (rival === null) return say(lang, isAhead ? 'Sei primo.' : 'Nessuno dietro.', isAhead ? "You're leading." : 'Nobody behind.')
      const gap = gapWords(rival, lang)
      if (!gap) return unknown(lang)
      return say(lang, `${isAhead ? 'Davanti' : 'Dietro'}, P${rival.position}, a ${gap}.`, `${isAhead ? 'Ahead' : 'Behind'}, P${rival.position}, ${gap}.`)
    }
    case 'pace_ahead': case 'pace_behind': {
      const isAhead = intent === 'pace_ahead'
      const rival = isAhead ? ahead : behind
      if (rival === undefined) return unknown(lang)
      if (rival === null) return say(lang, isAhead ? 'Sei primo.' : 'Nessuno dietro.', isAhead ? "You're leading." : 'Nobody behind.')
      if (!rival.lastLapMs) return unknown(lang)
      return say(lang, `P${rival.position}, ultimo giro ${lapWords(rival.lastLapMs, lang)}.`, `P${rival.position}, last lap ${lapWords(rival.lastLapMs, lang)}.`)
    }
    case 'catching_ahead': case 'catching_behind': {
      const isAhead = intent === 'catching_ahead'
      const rival = isAhead ? ahead : behind
      const faster = rivalFaster(data, rival)
      if (!rival || faster === null) return unknown(lang)
      if (Math.abs(faster) < 100) return say(lang, 'Stesso passo, nell\'ultimo giro.', 'Same pace, last lap.')
      const words = secondsWords(faster, lang)
      if (isAhead) {                                       // am I catching the car ahead? yes if it is slower than me
        return faster < 0 ? say(lang, `Sì, ${words} al giro nell'ultimo giro.`, `Yes, ${words} a lap last lap.`)
          : say(lang, `No, è più veloce di ${words}.`, `No, he's ${words} faster.`)
      }
      return faster > 0 ? say(lang, `Sì, ${words} al giro nell'ultimo giro.`, `Yes, ${words} a lap last lap.`)
        : say(lang, `No, è più lento di ${words}.`, `No, he's ${words} slower.`)    // (Sol 14/12: the subject was wrong)
    }
    case 'push': {
      const range = lapsRange(data)                       // (Astra, Sol 14/12: the same laps as "quanta benzina")
      if (data.fuelLapsLeft !== null && range !== null && data.fuelLapsLeft < range.high) {
        // short for the fewest laps, or for a known most: tight; only an unbounded most (leader not known): not known
        if (data.fuelLapsLeft >= range.low && !Number.isFinite(range.high)) return unknown(lang)
        // (Sol 14/12: the same verdict as "quanta benzina" - short even for the fewest laps is "non arrivi")
        if (data.fuelLapsLeft < range.low) return say(lang, 'Gestisci: con questa benzina non arrivi.', "Manage: you won't make it on this fuel.")
        return say(lang, 'Gestisci: sei al limite con la benzina.', "Manage: you're tight on fuel.")
      }
      // projections only on measured gaps and both last valid laps (never on the map's estimate)
      const measured = (r: RivalView | null | undefined) => !!r && typeof r.gapMs === 'number' && !r.gapEstimated && !r.gapLaps
      const fb = rivalFaster(data, behind), fa = rivalFaster(data, ahead)
      // a threat behind counted over the most laps, a catch ahead promised only within the fewest
      const caughtIn = (fb !== null && fb > 100 && measured(behind)) ? Math.abs(behind!.gapMs!) / fb : null
      if (range !== null && caughtIn !== null && caughtIn > range.low && !Number.isFinite(range.high)) return unknown(lang)
      if (range !== null && caughtIn !== null && caughtIn <= range.high) {
        const n = Math.ceil(caughtIn)
        return say(lang, `Spingi: quello dietro ti prende in ${n === 1 ? 'un giro' : `${n} giri`}.`, `Push: the car behind catches you in ${n} ${n === 1 ? 'lap' : 'laps'}.`)
      }
      if (range !== null && measured(ahead) && fa !== null && -fa > 100 && Math.abs(ahead!.gapMs!) / -fa <= range.low) {
        const n = Math.ceil(Math.abs(ahead!.gapMs!) / -fa)
        return say(lang, `Spingi: lo prendi in ${n === 1 ? 'un giro' : `${n} giri`}.`, `Push: you catch him in ${n} ${n === 1 ? 'lap' : 'laps'}.`)
      }
      // (Sol 14/12: "nothing changes" only on a usable gap - lap times alone say nothing about who is close)
      // (Astra 14/12: both sides known - no car there, or a measured gap and pace; an unknown threat is never "nothing changes")
      const known = (r: RivalView | null | undefined, f: number | null) => r === null || (measured(r) && f !== null)
      if (range === null || !known(ahead, fa) || !known(behind, fb)) return unknown(lang)
      // a catch ahead possible only in the extra laps: not known, never "nothing changes"
      if (ahead && fa !== null && -fa > 100 && Math.abs(ahead.gapMs!) / -fa <= range.high) return unknown(lang)
      return say(lang, 'Gestisci: con questo passo non cambia niente davanti né dietro.', 'Manage: at this pace nothing changes ahead or behind.')
    }
    case 'backmarkers_ahead': case 'being_lapped': case 'ahead_on_track': {
      if (!data.me) return unknown(lang)
      const me = data.me
      const behindLap = (c: RivalView) => c.laps + c.spline < me.laps + me.spline - 0.5
      const aheadLap = (c: RivalView) => c.laps + c.spline > me.laps + me.spline + 0.5
      // Who is where: every car ordered by ONE measure, its track position at my pace (+ ahead / - behind) - never a
      // timing-line gap compared with a track estimate (Sol 14/12). The seconds said: the published gap when it is a
      // same-lap time gap, else the track estimate as "circa". A car whose gap is unavailable (stale, Astra 14/12) and
      // that the track puts in or near range makes the answer unknown - never "nobody", a wrong count or a wrong nearest.
      const lapMs = data.myLapMs
      if (!lapMs) return unknown(lang)
      // (Astra 14/12: outside a race more laps done is not a lap ahead - like the logger, no doubling then)
      if (intent !== 'ahead_on_track' && data.isRace !== true) {
        return data.isRace === false ? say(lang, 'Non sei in gara.', 'Not a race.') : unknown(lang)
      }
      const pos = (c: RivalView): number => {
        const ahead = (((c.spline - me.spline) % 1) + 1) % 1 * lapMs
        return ahead <= lapMs / 2 ? ahead : ahead - lapMs
      }
      const known = (c: RivalView) => (typeof c.gapLaps === 'number' && c.gapLaps !== 0) || typeof c.gapMs === 'number'
      const [lo, hi] = intent === 'being_lapped' ? [-10000, 0] : intent === 'backmarkers_ahead' ? [0, 15000] : [0, lapMs / 2]
      const wanted = (c: RivalView) => intent === 'being_lapped' ? aheadLap(c) : intent === 'backmarkers_ahead' ? behindLap(c) : true
      const candidates = data.cars.filter(c => !c.inPit && wanted(c)).map(c => ({ c, ms: pos(c) }))
      const close = candidates.filter(x => known(x.c) && x.ms > lo && x.ms < hi).sort((a, b) => Math.abs(a.ms) - Math.abs(b.ms))
      const unsure = candidates.some(x => !known(x.c) && x.ms > lo - 2000 && x.ms < hi + 2000
        && (!close.length || intent === 'backmarkers_ahead' || Math.abs(x.ms) <= Math.abs(close[0]!.ms) + 3000))
      if (unsure) return unknown(lang)
      if (intent === 'ahead_on_track') {
        const first = close[0]
        if (!first) return unknown(lang)
        if (data.isRace !== true) return say(lang, `Davanti in pista P${first.c.position}.`, `Ahead on track P${first.c.position}.`)
        const same = !behindLap(first.c) && !aheadLap(first.c)
        return say(lang, `Davanti in pista P${first.c.position}, ${same ? 'per la posizione' : 'non per la posizione'}.`,
          `Ahead on track P${first.c.position}, ${same ? 'for position' : 'not for position'}.`)
      }
      if (!close.length) {
        return intent === 'being_lapped' ? say(lang, 'No, nessuno ti sta doppiando.', 'No, nobody is lapping you.') : say(lang, 'Nessun doppiato vicino.', 'No backmarkers close.')
      }
      const near = close[0]!
      const timeGap = typeof near.c.gapMs === 'number' && !near.c.gapLaps
      const words = `${timeGap && !near.c.gapEstimated ? '' : say(lang, 'circa ', 'about ')}${secondsWords(Math.abs(timeGap ? near.c.gapMs! : near.ms), lang)}`
      if (intent === 'being_lapped') return say(lang, `Sì, P${near.c.position} a ${words} dietro.`, `Yes, P${near.c.position}, ${words} behind.`)
      return say(lang, `Sì, ${close.length === 1 ? 'uno' : close.length}, il primo a ${words}.`, `Yes, ${close.length}, the first ${words} ahead.`)
    }
    case 'penalty_status': {
      if (data.penalty === null) return unknown(lang)
      if (!data.penalty) return say(lang, 'Nessuna penalità.', 'No penalty.')
      const words = PENALTY_WORDS[data.penalty]
      return words ? say(lang, `Sì, ${words.it}.`, `Yes, ${words.en}.`) : say(lang, 'Sì, hai una penalità.', 'Yes, you have a penalty.')
    }
    case 'stops_left': {
      if (data.missingStops === null) return unknown(lang)
      if (data.missingStops === 255) return say(lang, 'Nessuna sosta obbligatoria.', 'No mandatory stops.')
      if (data.missingStops === 0) return say(lang, 'Soste obbligatorie fatte.', 'Mandatory stops done.')
      return say(lang, data.missingStops === 1 ? 'Ne manca una.' : `Ne mancano ${data.missingStops}.`, data.missingStops === 1 ? 'One to go.' : `${data.missingStops} to go.`)
    }
    default:
      return say(lang, 'Non ho capito, ripeti.', "Didn't catch that, say again.")
  }
}
