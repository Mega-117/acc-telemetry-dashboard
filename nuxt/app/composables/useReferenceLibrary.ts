import { sameKindFirst, traceClass, type LapClass, type LapKind, type Relaxed } from '~/services/telemetry/lapChoice'
import { readLapTraceCached } from '~/services/telemetry/lapReadCache'
import { coachSessionLabel, parseCoachIndex, pickCoachLaps, type CoachIndex } from '~/services/telemetry/coachLaps'

async function readJson(url: string): Promise<unknown> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status}`)
  return response.json()
}
import { ref, type Ref } from 'vue'
import { listFastestLaps, listOwnLaps, type LapDescriptor, type LapOrigin, type LapSource, type LocalLapBridge } from '~/services/telemetry/lapSources'
import { normalizeLapTrace, type LapTraceView } from '~/services/telemetry/lapTraceChart'
import { channelAt, sectorBounds } from '~/services/telemetry/lapAnalysis'
import { MAX_JOIN_KMH, segmentBounds, stitchIdealLap } from '~/services/telemetry/idealLap'
import { formatLapTime } from '~/utils/telemetryFormat'
import type { LapsArchiveDeps, LibraryEntry } from '~/services/telemetry/lapsArchiveClient'
import { cachedFetchLibraryLap, cachedListLibrary } from '~/services/telemetry/libraryCache'
import { pickReferences, type ReferenceConditions } from '~/services/telemetry/referencePick'
import { loadPublicNickname } from '~/repositories/publicProfileRepository'
import { noteFeatureUse } from '~/services/usage/featureUseNote'
import { useI18n } from '~/i18n'
import { traceCoversLap } from '~/services/telemetry/traceCoverage'
import { readLimited, ARCHIVE_READS_AT_ONCE } from '~/services/telemetry/readLimited'

/** One lap of the Telemetria menus. Only "local"/"pilot" laps of the shown session can be "Tu". */
export interface Entry {
  id: string, lapNumber: number, lapTimeMs: number, valid: boolean, complete: boolean, origin: LapOrigin, sessionToken: string, label?: string, note?: string
  /** PIP-695: who drove it (another driver's nickname) and when, for the lap cards. */
  driver?: string | null, ownerUid?: string | null, recordedAt?: string | null, validUnknown?: boolean
  /** The ideal lap: stitched from this session only, or also from your faster laps here. */
  idealScope?: 'session' | 'history'
  /** dev.10: a coach lap's replay session (practice / qualifying) and whether it is another car of the class. */
  coachSession?: string | null
  coachOtherCar?: boolean
  /** dev.11: the coach lap's fuel is known (Track Titan); the reason then does not say "fuel unknown". */
  coachFuelKnown?: boolean
}

/** The site's base path for a file of `public/` (GitHub Pages prefix, `racercore://app` in the program). */
function publicPath(path: string): string {
  let base = '/'
  try { base = useRuntimeConfig().app.baseURL || '/' } catch { /* tests and non-Nuxt callers */ }
  return `${base.endsWith('/') ? base : `${base}/`}${path.replace(/^\//, '')}`
}
type Loaded = { trace: LapTraceView, entry: Entry }

/** Note on a reference driven with another car, in the interface language. */
export const carMismatchNote = () => useI18n().t('telemetry.carMismatch')
const lapWord = (lap: number) => useI18n().t('sessionDetail.chart.lap', { lap })
const IDEAL_ID = 'ideal'
const day = (token: string) => `${token.slice(6, 8)}/${token.slice(4, 6)}`
const seconds = (s: number) => `${s <= 0 ? '−' : '+'}${Math.abs(s).toFixed(1).replace('.', useI18n().locale.value === 'it' ? ',' : '.')} s`

/**
 * PIP-623/646: the references beyond the shown session. The coach's own laps (coach view); your
 * fastest laps on this track from every session, with this car and with any car (a note warns
 * when the car differs); the Giro ideale, your best sectors stitched together.
 */
export function useReferenceLibrary(o: {
  entries: Ref<Entry[]>
  traces: Ref<Record<string, LapTraceView>>
  sessionToken: () => string | null
  /** Official sector times (ms) of a lap of the shown session. */
  sectorTimesOf: (e: Entry) => (number | null)[] | null | undefined
  /** The selected reference: when the ideal lap goes away it falls back on the session's best lap. */
  refId?: Ref<string>
}) {
  // PIP-695: the library list itself (best lap per driver here) for "Altri piloti", and which laps were proposed.
  const libraryList = ref<LibraryEntry[]>([])
  const libraryState = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const suggestedId = ref<string | null>(null), fastestId = ref<string | null>(null)
  /** dev.10: how far the suggested lap had to move from your class (null = your own class). */
  const suggestedRelaxed = ref<Relaxed | null>(null)
  /** dev.10: the coach laps offered for this lap, best match first. */
  const coachIds = ref<string[]>([])
  /** 01/11: the ideal lap was built but is your best lap itself (already the fastest in every sector). */
  const idealSameAsBest = ref(false)
  function add(loaded: Loaded[]) {
    o.traces.value = { ...o.traces.value, ...Object.fromEntries(loaded.map(r => [r.entry.id, r.trace])) }
    o.entries.value = [...o.entries.value.filter(e => !loaded.some(r => r.entry.id === e.id)), ...loaded.map(r => r.entry)]
  }
  async function read(bridge: LocalLapBridge, list: LapDescriptor[], make: (d: LapDescriptor, t: LapTraceView) => Entry | null) {
    const read = await Promise.all(list.map(async (d): Promise<Loaded | null> => {
      try {
        const trace = normalizeLapTrace(await readLapTraceCached(bridge, d.id.replace(/^(own|best):/, '')))
        const entry = trace?.complete ? make(d, trace) : null
        return trace && entry ? { trace, entry } : null
      } catch { return null }
    }))
    return read.filter((r): r is Loaded => r !== null)
  }

  /** Coach view: the coach's own laps on the same track and car. */
  async function loadOwnLaps(isCurrent: () => boolean, bridge: LocalLapBridge, track: string, car: string, game: string) {
    try {
      const own = await read(bridge, (await listOwnLaps(bridge, track, car, game)).slice(0, 10), (d, t) => ({ id: d.id, lapNumber: d.lapNumber, lapTimeMs: d.lapTimeMs,
        valid: t.valid === true, complete: true, origin: 'own', sessionToken: d.sessionToken, label: `${useI18n().t('telemetry.labels.mine')} · ${lapWord(d.lapNumber)} · ${formatLapTime(d.lapTimeMs)}` }))
      if (isCurrent()) add(own.sort((a, b) => a.entry.lapTimeMs - b.entry.lapTimeMs))
    } catch { /* the coach's own laps are an extra: the pilot's laps stay usable */ }
  }

  // The ideal lap also draws on your faster laps of other sessions beyond the three in the menu (review: a
  // sector winner can sit in a lap that is not among the quickest whole laps).
  let historyTraces: LapTraceView[] = []

  /** Your fastest laps on this track from the other sessions: this car (3 in the menu, 8 for the ideal lap), then the quickest of another car. */
  async function loadBestLaps(isCurrent: () => boolean, bridge: LocalLapBridge, track: string, car: string, game: string) {
    try {
      const exceptSessionToken = o.sessionToken()
      const [sameCar, anyCar] = await Promise.all([listFastestLaps(bridge, { track, car, game, exceptSessionToken, limit: 8 }),
        listFastestLaps(bridge, { track, car, game, exceptSessionToken, otherCars: true, limit: 1 })])
      const mine = await read(bridge, sameCar, (d) => ({ id: d.id, lapNumber: d.lapNumber, lapTimeMs: d.lapTimeMs, valid: true, complete: true,
        origin: 'best', sessionToken: d.sessionToken, label: `${useI18n().t('telemetry.labels.lapOf', { lap: d.lapNumber, day: day(d.sessionToken) })} · ${formatLapTime(d.lapTimeMs)}` }))
      const otherCar = await read(bridge, anyCar, (d, t) => t.car === car ? null : ({ id: d.id, lapNumber: d.lapNumber, lapTimeMs: d.lapTimeMs,
        valid: true, complete: true, origin: 'best', sessionToken: d.sessionToken, label: `${t.car} · ${day(d.sessionToken)} · ${formatLapTime(d.lapTimeMs)}`, note: carMismatchNote() }))
      if (!isCurrent()) return
      historyTraces = mine.map(r => r.trace)
      // 01/11: six, not three: a race lap of yours must be there to pick even behind faster qualifying laps.
      add([...mine.slice(0, 6), ...otherCar])
    } catch { /* the best laps are an extra */ }
    if (isCurrent()) refreshIdeal()
  }

  /** The Giro ideale: your best sectors (this session and your faster laps here with this car), stitched. */
  function refreshIdeal() {
    // PIP-751 (Codex 08/11): only traces that cover their lap: a short one would stitch sectors from the wrong
    // places of the lap and give its time as the baseline.
    const covers = (e: Entry) => !!o.traces.value[e.id] && traceCoversLap(o.traces.value[e.id]!).covers
    const pool = o.entries.value.filter(e => e.valid && e.complete && (e.origin === 'local' || e.origin === 'pilot') && covers(e))
    const best = [...pool].sort((a, b) => a.lapTimeMs - b.lapTimeMs)[0]
    const bestTrace = best && o.traces.value[best.id]
    // dev.10 (user 05/11): one segment per corner (TrackTitan's theoretical lap), the sectors as fallback.
    const bounds = bestTrace ? segmentBounds(bestTrace, sectorBounds(bestTrace, o.sectorTimesOf(best)?.map(t => t ?? 0))) : null
    const laps = bestTrace ? [bestTrace, ...pool.filter(e => e !== best).map(e => o.traces.value[e.id]).filter((t): t is LapTraceView => !!t), ...historyTraces.filter(t => traceCoversLap(t).covers)] : []
    const ideal = bounds ? stitchIdealLap(laps, bounds, MAX_JOIN_KMH) : null
    // Like for like (review): the potential is measured on the traces, start to finish, as the ideal lap is;
    // the official times of a lap and its trace can differ by a few hundredths at the line.
    const measured = laps.map(t => (channelAt(t, 'time_s', 1) ?? Infinity) - (channelAt(t, 'time_s', 0) ?? 0))
    const potentialS = ideal ? ideal.trace.lapTimeS - Math.min(...measured) : 0
    const fastestMs = Math.min(...pool.map(e => e.lapTimeMs), ...o.entries.value.filter(e => e.origin === 'best' && !e.note && covers(e)).map(e => e.lapTimeMs))
    const wasIdeal = o.refId?.value === IDEAL_ID
    o.entries.value = o.entries.value.filter(e => e.id !== IDEAL_ID)
    // Worth showing only when it beats your best lap; when it is the best lap itself, the dialog says so.
    idealSameAsBest.value = !!ideal && potentialS > -0.001
    if (!ideal || potentialS > -0.001) {
      o.traces.value = Object.fromEntries(Object.entries(o.traces.value).filter(([id]) => id !== IDEAL_ID))
      if (wasIdeal && o.refId && best) o.refId.value = best.id
      return
    }
    const ms = Math.round(fastestMs + potentialS * 1000)
    // dev.10 spy: segments, joins skipped and the gain on your best (KO over 3%: badly stitched).
    if (Number.isFinite(fastestMs) && fastestMs > 0) noteFeatureUse({ event: 'laps.ideal_built', segments: bounds!.length - 1, joinsSkipped: ideal.joinsSkipped,
      gainTenthsPct: Math.max(0, Math.round(-potentialS * 1000 / fastestMs * 1000)) })
    add([{ trace: { ...ideal.trace, lapTimeS: ms / 1000 }, entry: { id: IDEAL_ID, lapNumber: 0, lapTimeMs: ms, valid: true, complete: true, origin: 'ideal', sessionToken: '', idealScope: historyTraces.length ? 'history' : 'session',
      label: useI18n().t('telemetry.labels.ideal', { time: formatLapTime(ms), gap: seconds(potentialS) }) } }])
  }

  /**
   * PIP-650: other drivers' laps here (same track and car), from the shared library: the suggested one,
   * a step above your best in the closest conditions, and the fastest. Shown with the driver's nickname.
   */
  async function loadOtherDrivers(isCurrent: () => boolean, deps: LapsArchiveDeps & { loadNickname?: (uid: string) => Promise<string | null> },
    where: { game: string, track: string, car: string, variant: string | null }, ctx: { myUid: string | null, myBestMs: number | null, mine: ReferenceConditions, cls?: LapClass | null }): Promise<string | null> {
    libraryState.value = 'loading'
    try {
      const list = await cachedListLibrary(where, deps)
      if (isCurrent()) { libraryList.value = list; libraryState.value = 'ready' }
      const { suggested, fastest, relaxed } = pickReferences(list, ctx)
      const nickname = deps.loadNickname ?? loadPublicNickname
      const picked = [[suggested, useI18n().t('telemetry.labels.suggested')], [fastest, useI18n().t('telemetry.labels.fastest')]] as const
      const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()
      const loaded = await Promise.all(picked.map(async ([e, tag]): Promise<Loaded | null> => {
        if (!e) return null
        try {
          const [{ trace: raw }, nick] = await Promise.all([cachedFetchLibraryLap(e.libId, deps), nickname(e.uid).catch(() => null)])
          const trace = normalizeLapTrace(raw)
          // Review: the library holds what uploaders declared; the lap itself must agree before it becomes a
          // reference: same track, car and layout, complete and valid, the declared time, a believable speed.
          // PIP-751: and a trace that covers its own lap time (one saved short is never suggested).
          const believable = !!trace && trace.complete && trace.valid === true && traceCoversLap(trace).covers && same(trace.track, where.track) && same(trace.car, where.car)
            && same(trace.variant, where.variant) && Math.abs(trace.lapTimeS * 1000 - e.lapTimeMs) <= 100
            && trace.lengthM / trace.lapTimeS * 3.6 <= 330
          return believable ? { trace: trace!, entry: { id: `library:${e.libId}`, lapNumber: 0, lapTimeMs: e.lapTimeMs, valid: true, complete: true, origin: 'library', sessionToken: '',
            driver: nick || null, ownerUid: e.uid, recordedAt: e.recordedAt,
            label: `${nick || useI18n().t('sessions.picker.driver')} · ${formatLapTime(e.lapTimeMs)} · ${tag}` } } : null
        } catch { return null }
      }))
      if (!isCurrent()) return null
      const ok = loaded.filter((r): r is Loaded => r !== null)
      add(ok)
      // R2 check (fix_signals): laps offered by the library, loaded or discarded. Nothing when there were none.
      // The suggested lap can also be the fastest: count distinct laps.
      const offered = new Set(picked.flatMap(([e]) => (e ? [e.libId] : []))).size
      const usable = new Set(ok.map(r => r.entry.id)).size
      if (offered) noteFeatureUse({ event: 'laps.library_loaded', laps: usable, rejected: offered - usable })
      // The suggested lap's id, so the page can propose it as the reference (user decision: automatic).
      suggestedId.value = suggested && ok.some(r => r.entry.id === `library:${suggested.libId}`) ? `library:${suggested.libId}` : null
      suggestedRelaxed.value = suggestedId.value ? relaxed : null
      fastestId.value = fastest && ok.some(r => r.entry.id === `library:${fastest.libId}`) ? `library:${fastest.libId}` : null
      return suggestedId.value
    } catch {
      if (isCurrent()) libraryState.value = 'error'
      return null /* other drivers' laps are an extra */
    }
  }

  /**
   * PIP-652: the session picked in "Confronta" (yours or by link): its whole valid laps become references,
   * labelled with the driver; returns the id of its best lap, to propose it as the reference.
   */
  async function loadCompareSession(isCurrent: () => boolean, source: LapSource, target: { sessionToken: string, label: string, ownerUid?: string },
    youKind: () => LapKind | null = () => null): Promise<string | null> {
    try {
      const list = await source.list(target.sessionToken)
      // A few laps at a time (QA 10/11), and one retry: a lap that does not arrive
      // once (a busy network) is not silently missing from the comparison.
      const readOne = async (d: LapDescriptor): Promise<Loaded | null> => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const trace = normalizeLapTrace(await source.read(d))
            return trace?.complete && (d.valid ?? trace.valid) === true ? { trace, entry: { id: `compare:${d.id}`, lapNumber: d.lapNumber, lapTimeMs: d.lapTimeMs, valid: true, complete: true,
              origin: 'compare', sessionToken: d.sessionToken, ownerUid: target.ownerUid ?? null, label: `${target.label} · ${lapWord(d.lapNumber)} · ${formatLapTime(d.lapTimeMs)}` } } : null
          } catch { if (!isCurrent()) return null }
        }
        return null
      }
      const read = await readLimited(list, ARCHIVE_READS_AT_ONCE, readOne, isCurrent)
      if (!read) return null
      o.entries.value = o.entries.value.filter(e => e.origin !== 'compare')
      const ok = read.filter((r): r is Loaded => r !== null).sort((a, b) => a.entry.lapTimeMs - b.entry.lapTimeMs)
      add(ok)
      // 01/11: the proposed lap is the best of the same kind as "Tu" (race with race), else the best one.
      // The kind of "Tu" now, after the download: Tu may have changed meanwhile.
      return sameKindFirst(ok, r => traceClass(r.trace).kind, youKind())[0]?.entry.id ?? null
    } catch { return null }
  }
  function clearCompareSession() { o.entries.value = o.entries.value.filter(e => e.origin !== 'compare') }

  /** PIP-695: one lap read on demand (a lap of another session or driver picked in "Cambia"). */
  function addLoaded(entry: Entry, trace: LapTraceView) { add([{ entry, trace }]) }

  /**
   * dev.10 (user 05/11): the coach laps shipped with the program for this track: the same car first,
   * else the same class (with a note), the session kind and weather closest to your lap.
   */
  let coachIndex: Promise<CoachIndex | null> | null = null
  async function loadCoachLaps(isCurrent: () => boolean, where: { track: string, car: string }, mine: LapClass | null, read: (url: string) => Promise<unknown> = readJson) {
    try {
      coachIndex ??= read(publicPath('/coach-laps/index.json')).then(parseCoachIndex).catch(() => null)
      const index = await coachIndex
      const picks = pickCoachLaps(index, where, mine)
      const loaded = await Promise.all(picks.map(async ({ lap, otherCar }): Promise<Loaded | null> => {
        try {
          const trace = normalizeLapTrace(await read(publicPath(`/coach-laps/${lap.id}.json`)))
          if (!trace || !trace.complete || !index) return null
          return { trace: { ...trace, coach: index.coach }, entry: { id: `coach:${lap.id}`, lapNumber: 0, lapTimeMs: lap.lapTimeMs, valid: true, complete: true, origin: 'coach',
            // dev.11: what the lap was by its fuel (Track Titan), not the replay's "practice".
            sessionToken: '', driver: index.coach, recordedAt: null, coachSession: coachSessionLabel(lap), coachOtherCar: otherCar, coachFuelKnown: lap.stintFuelL != null || lap.fuelL != null, note: otherCar ? carMismatchNote() : undefined,
            label: `${useI18n().t('telemetry.labels.coach', { coach: index.coach })} · ${formatLapTime(lap.lapTimeMs)}` } }
        } catch { return null }
      }))
      if (!isCurrent()) return
      const ok = loaded.filter((r): r is Loaded => r !== null)
      add(ok)
      coachIds.value = ok.map(r => r.entry.id)
      // dev.10 spy: coach laps offered and failed (Codex 05/11: an index or a lap that does not load is a KO,
      // never silence); nothing when the track simply has none.
      const failed = (index ? 0 : 1) + picks.length - ok.length
      if (ok.length || failed) noteFeatureUse({ event: 'laps.coach_loaded', laps: ok.length, otherCar: ok.some(r => r.entry.coachOtherCar) ? 1 : 0, failed })
    } catch { /* the coach laps are an extra */ }
  }
  function resetLibrary() { libraryList.value = []; libraryState.value = 'idle'; suggestedId.value = null; fastestId.value = null; idealSameAsBest.value = false
    suggestedRelaxed.value = null; coachIds.value = []
    // Codex 05/11: the laps of the previous track must never feed the ideal lap of the next one.
    historyTraces = [] }

  return { loadOwnLaps, loadBestLaps, refreshIdeal, loadOtherDrivers, loadCompareSession, clearCompareSession, addLoaded, resetLibrary, loadCoachLaps,
    libraryList, libraryState, suggestedId, fastestId, idealSameAsBest, suggestedRelaxed, coachIds }
}
