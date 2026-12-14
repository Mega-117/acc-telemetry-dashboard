// PIP-801 (owner 14/12): the spotter's answer to a question the driver asked by voice (push-to-talk).
// Pure: the question (logger_core/voice_commands/intents.py ids) + what the audio window knows (fast state, standings)
// -> one short sentence, or a "non lo so" when the data is not there (never an invented number).
// Decided 14/12: "quello davanti/dietro" = in the standings; "quanto gira" = recent pace (here the last valid lap,
// the only lap time the standings carry); "devo spingere?" = "spingi" or "gestisci" with the reason.

export type AnswerLang = 'it' | 'en'

export interface RivalView { position: number, laps: number, spline: number, lastLapMs: number | null, inPit: boolean }

export interface AnswerData {
  me: RivalView | null
  cars: RivalView[]                    // every other car of the session
  myLapMs: number | null               // my reference lap (last valid, else best)
  lapsLeft: number | null
  timeLeftMs: number | null
  fuelLapsLeft: number | null
  tyres: Array<{ pressurePsi?: number | null, coreTempC?: number | null, pressureLossPsi?: number | null,
    brakeTempC?: number | null, padLifePct?: number | null }>
  penalty: number                      // ACC's penalty type (0 = none)
  missingStops: number | null          // mandatory stops still owed (255 / null = none in this race)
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

/** Seconds along the track from `from` to `to` (positive = `to` is ahead), at my pace. */
function trackGapMs(from: RivalView, to: RivalView, lapMs: number): number {
  return ((to.laps + to.spline) - (from.laps + from.spline)) * lapMs
}

function neighbour(data: AnswerData, offset: -1 | 1): RivalView | null {
  if (!data.me) return null
  return data.cars.find(c => c.position === data.me!.position + offset) ?? null
}

function gapTo(data: AnswerData, rival: RivalView | null): number | null {
  if (!data.me || !rival || !data.myLapMs) return null
  return Math.abs(trackGapMs(data.me, rival, data.myLapMs))
}

/** Seconds a lap the rival gains on me (+) or loses (-), from the last laps; null without both. */
function closing(data: AnswerData, rival: RivalView | null): number | null {
  if (!rival?.lastLapMs || !data.me?.lastLapMs) return null
  return data.me.lastLapMs - rival.lastLapMs
}

export function answerQuestion(intent: string | null, data: AnswerData, lang: AnswerLang): string {
  const ahead = neighbour(data, -1), behind = neighbour(data, 1)
  switch (intent) {
    case null:
      return say(lang, 'Non ho capito, ripeti.', "Didn't catch that, say again.")
    case 'brakes_status': {
      const temps = data.tyres.map(t => t.brakeTempC).filter((v): v is number => typeof v === 'number')
      const pads = data.tyres.map(t => t.padLifePct).filter((v): v is number => typeof v === 'number')
      if (!temps.length) return unknown(lang)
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
      const ga = gapTo(data, ahead), gb = gapTo(data, behind)
      return say(lang, `Sei P${data.me.position}.${ga !== null ? ` Davanti a ${secondsWords(ga, lang)}.` : ''}${gb !== null ? ` Dietro a ${secondsWords(gb, lang)}.` : ''}`,
        `You're P${data.me.position}.${ga !== null ? ` Ahead ${secondsWords(ga, lang)}.` : ''}${gb !== null ? ` Behind ${secondsWords(gb, lang)}.` : ''}`)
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
      const need = data.lapsLeft ?? (data.timeLeftMs && data.myLapMs ? Math.ceil(data.timeLeftMs / data.myLapMs) : null)
      const laps = Math.floor(data.fuelLapsLeft)
      if (need === null) return say(lang, `Benzina per ${laps} giri.`, `Fuel for ${laps} laps.`)
      const margin = Math.floor(data.fuelLapsLeft - need)
      return margin >= 0 ? say(lang, `Arrivi, ${margin} giri di margine.`, `You make it, ${margin} laps spare.`)
        : say(lang, `Non arrivi: mancano ${-margin} giri di benzina.`, `Short by ${-margin} laps of fuel.`)
    }
    case 'gap_ahead': case 'gap_behind': {
      if (!data.me) return unknown(lang)              // (never 'sei primo' without knowing where I am)
      const rival = intent === 'gap_ahead' ? ahead : behind
      const gap = gapTo(data, rival)
      if (!rival) return say(lang, intent === 'gap_ahead' ? 'Sei primo.' : 'Nessuno dietro.', intent === 'gap_ahead' ? "You're leading." : 'Nobody behind.')
      if (gap === null) return unknown(lang)
      return say(lang, `${intent === 'gap_ahead' ? 'Davanti' : 'Dietro'}, P${rival.position}, a ${secondsWords(gap, lang)}.`,
        `${intent === 'gap_ahead' ? 'Ahead' : 'Behind'}, P${rival.position}, ${secondsWords(gap, lang)}.`)
    }
    case 'pace_ahead': case 'pace_behind': {
      if (!data.me) return unknown(lang)              // (never 'sei primo' without knowing where I am)
      const rival = intent === 'pace_ahead' ? ahead : behind
      if (!rival) return say(lang, intent === 'pace_ahead' ? 'Sei primo.' : 'Nessuno dietro.', intent === 'pace_ahead' ? "You're leading." : 'Nobody behind.')
      if (!rival.lastLapMs) return unknown(lang)
      return say(lang, `P${rival.position} gira in ${lapWords(rival.lastLapMs, lang)}.`, `P${rival.position} is doing ${lapWords(rival.lastLapMs, lang)}.`)
    }
    case 'catching_ahead': case 'catching_behind': {
      const rival = intent === 'catching_ahead' ? ahead : behind
      const c = closing(data, rival)
      if (!rival || c === null) return unknown(lang)
      const perLap = intent === 'catching_ahead' ? -c : c          // + = the gap is closing
      if (Math.abs(perLap) < 100) return say(lang, 'Stesso passo.', 'Same pace.')
      const words = secondsWords(Math.abs(perLap), lang)
      return perLap > 0 ? say(lang, `Sì, ${words} al giro.`, `Yes, ${words} a lap.`) : say(lang, `No, perdi ${words} al giro.`, `No, losing ${words} a lap.`)
    }
    case 'push': {
      const laps = data.lapsLeft ?? (data.timeLeftMs && data.myLapMs ? Math.ceil(data.timeLeftMs / data.myLapMs) : null)
      if (data.fuelLapsLeft !== null && laps !== null && data.fuelLapsLeft < laps) {
        return say(lang, 'Gestisci: sei al limite con la benzina.', "Manage: you're tight on fuel.")
      }
      const cb = closing(data, behind), gb = gapTo(data, behind)
      if (cb !== null && gb !== null && cb > 100 && laps !== null && gb / cb <= laps) {
        return say(lang, `Spingi: quello dietro ti prende in ${Math.ceil(gb / cb)} giri.`, `Push: the car behind catches you in ${Math.ceil(gb / cb)} laps.`)
      }
      const ca = closing(data, ahead), ga = gapTo(data, ahead)
      if (ca !== null && ga !== null && -ca > 100 && laps !== null && ga / -ca <= laps) {
        return say(lang, `Spingi: lo prendi in ${Math.ceil(ga / -ca)} giri.`, `Push: you catch him in ${Math.ceil(ga / -ca)} laps.`)
      }
      if (ca === null && cb === null) return unknown(lang)
      return say(lang, 'Gestisci: con questo passo non cambia niente davanti né dietro.', 'Manage: at this pace nothing changes ahead or behind.')
    }
    case 'backmarkers_ahead': case 'being_lapped': case 'ahead_on_track': {
      if (!data.me || !data.myLapMs) return unknown(lang)
      const me = data.me, lap = data.myLapMs
      const onTrack = data.cars.filter(c => !c.inPit).map(c => ({ c, ms: (((c.spline - me.spline) % 1 + 1) % 1) * lap }))
      if (intent === 'backmarkers_ahead') {
        const lapped = onTrack.filter(({ c, ms }) => c.laps + c.spline < me.laps + me.spline - 0.5 && ms < 15000).sort((a, b) => a.ms - b.ms)
        return lapped.length ? say(lang, `Sì, ${lapped.length === 1 ? 'uno' : lapped.length} a ${secondsWords(lapped[0]!.ms, lang)}.`, `Yes, ${lapped.length} at ${secondsWords(lapped[0]!.ms, lang)}.`)
          : say(lang, 'Nessun doppiato vicino.', 'No backmarkers close.')
      }
      if (intent === 'being_lapped') {
        const lappers = onTrack.map(({ c, ms }) => ({ c, ms: lap - ms })).filter(({ c, ms }) => c.laps + c.spline > me.laps + me.spline + 0.5 && ms < 10000)
        return lappers.length ? say(lang, `Sì, a ${secondsWords(lappers[0]!.ms, lang)} dietro.`, `Yes, ${secondsWords(lappers[0]!.ms, lang)} behind.`)
          : say(lang, 'No, nessuno ti sta doppiando.', 'No, nobody is lapping you.')
      }
      const first = onTrack.filter(({ ms }) => ms > 0).sort((a, b) => a.ms - b.ms)[0]
      if (!first) return unknown(lang)
      const same = Math.abs((first.c.laps + first.c.spline) - (me.laps + me.spline)) < 0.5
      return say(lang, `Davanti in pista P${first.c.position}, ${same ? 'per la posizione' : 'non per la posizione'}.`,
        `Ahead on track P${first.c.position}, ${same ? 'for position' : 'not for position'}.`)
    }
    case 'penalty_status': {
      if (!data.penalty) return say(lang, 'Nessuna penalità.', 'No penalty.')
      const words = PENALTY_WORDS[data.penalty]
      return words ? say(lang, `Sì, ${words.it}.`, `Yes, ${words.en}.`) : say(lang, 'Sì, hai una penalità.', 'Yes, you have a penalty.')
    }
    case 'stops_left': {
      if (data.missingStops === null || data.missingStops === 255) return say(lang, 'Nessuna sosta obbligatoria.', 'No mandatory stops.')
      if (data.missingStops === 0) return say(lang, 'Soste obbligatorie fatte.', 'Mandatory stops done.')
      return say(lang, data.missingStops === 1 ? 'Ne manca una.' : `Ne mancano ${data.missingStops}.`, data.missingStops === 1 ? 'One to go.' : `${data.missingStops} to go.`)
    }
    default:
      return say(lang, 'Non ho capito, ripeti.', "Didn't catch that, say again.")
  }
}
