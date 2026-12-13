import type { SessionDocument } from '~/types/telemetry'
import type { OverviewProjection } from '~/types/overviewProjections'
import { normalizedSessionKind, sessionGame } from '../telemetry/gameIdentity'
import { buildActivityProjectionFromEntries, getTelemetryActivityDateKey } from '../telemetry/activityProjectionService'
import { historyBest, historyTrackId } from './vehicleHistory'
import { summaryTiming } from '../telemetry/fuelHistorySummary'
import { simulatorById } from '~/simulators/registry'
import { formatLapTime, formatDate } from '~/utils/telemetryFormat'

/** Shared presentation of every game but ACC (ACC keeps its own projection).
 * PIP-797 (owner 13/12): the same left column for all: best lap, qualifying and race of the last session, each with
 * its track+car record; the 7 days count sessions (practice, qualifying, race), not hours. */
export function buildCommonOverviewProjection(input: SessionDocument[], gameId: string, now = new Date()): OverviewProjection {
  const sessions = [...new Map(input.filter(s => sessionGame(s) === gameId).map(s => [s.sessionId, s])).values()]
  const last = sessions.filter(s => Number.isFinite(Date.parse(s.meta.date_start)))
    .sort((a, b) => Date.parse(b.meta.date_start) - Date.parse(a.meta.date_start))[0]
  const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  const comparable = last ? sessions.filter(s => s.meta.track === last.meta.track
    && (s.meta.trackVariant ?? '') === (last.meta.trackVariant ?? '') && s.meta.car === last.meta.car) : []
  const kindIds: Record<string, number> = { practice: 0, qualify: 1, race: 2 }
  const activity = buildActivityProjectionFromEntries({ now, sessionTypes: { PRACTICE: 0, QUALIFY: 1, RACE: 2 },
    entries: sessions.map(s => ({ dateStart: s.meta.date_start,
      sessionType: kindIds[normalizedSessionKind(gameId, s.meta.sessionKind, s.meta.session_type)] ?? -1,
      totalTimeMs: positive(s.summary.totalTime) ? s.summary.totalTime : 0 })) })
  const bestOf = (list: SessionDocument[], pick: (s: SessionDocument) => number | null | undefined) =>
    list.map(pick).filter(positive).reduce<number | null>((a, b) => a === null || b < a ? b : a, null)
  // As in the session list: a best lap only with valid laps, unless the game records no validity (its module says so).
  const withoutValid = simulatorById(gameId)?.presentation.bestWithoutValidLaps ?? false
  const lap = (s: SessionDocument) => (withoutValid || (s.summary?.lapsValid ?? 0) > 0 ? s.summary?.bestLap : null)
  const qualy = (s: SessionDocument) => summaryTiming(s.summary, gameId).qualyMs
  const race = (s: SessionDocument) => summaryTiming(s.summary, gameId).raceMs
  const activitySessions7d = activity.data.map(day => ({ ...day, practice: 0, qualify: 0, race: 0, other: 0 }))
  for (const s of sessions) {
    const day = activitySessions7d.find(d => d.date === getTelemetryActivityDateKey(s.meta.date_start))
    if (!day) continue
    const kind = normalizedSessionKind(gameId, s.meta.sessionKind, s.meta.session_type)
    if (kind === 'practice' || kind === 'qualify' || kind === 'race') day[kind]++
    else day.other++
  }
  const otherActivity = { minutes: 0, sessions: 0 }
  const activity7d = activity.data.map(day => ({ ...day, other: 0 }))
  for (const s of sessions) {
    if (normalizedSessionKind(gameId, s.meta.sessionKind, s.meta.session_type) in kindIds) continue
    const day = activity7d.find(d => d.date === getTelemetryActivityDateKey(s.meta.date_start))
    if (!day) continue
    const minutes = Math.round((positive(s.summary.totalTime) ? s.summary.totalTime : 0) / 60000)
    day.other += minutes
    otherActivity.minutes += minutes
    otherActivity.sessions++
  }
  return {
    lastCar: { rawName: last?.meta.car ?? null, displayName: last?.meta.car || 'Nessuna auto',
      // Cached projection: stored in Italian (PanoramicaPage localizes it at display time).
      lastUsedDate: last ? formatDate(getTelemetryActivityDateKey(last.meta.date_start)!, 'it') : 'Nessuna sessione registrata' },
    lastTrack: last ? { id: historyTrackId(last.meta.track, last.meta.trackVariant), name: [last.meta.track, last.meta.trackVariant].filter(Boolean).join(' · '), image: '',
      lastSession: last.meta.date_start, bestQualy: '', bestRace: '', bestAvgRace: '', bestQualyGrip: null, bestRaceGrip: null, bestAvgRaceGrip: null } : null,
    previousTrack: null,
    lastSession: last ? { id: last.sessionId, car: last.meta.car, track: last.meta.track, date: last.meta.date_start,
      bestQualy: '', bestRace: '', bestAvgRace: '' } : null,
    // ACC offline also comes here (useTelemetryGateway): its columns stay exactly as before (Astra 13/12).
    // An empty field (no data from that game) shows as the dash time.
    performanceColumns: gameId === 'acc' ? accColumns(comparable, last) : [
      { label: 'Giro migliore', best: formatLapTime(bestOf(comparable, lap)), session: last ? formatLapTime(bestOf([last], lap)) : '' },
      { label: 'Qualifica', best: formatLapTime(bestOf(comparable, qualy)), session: last ? formatLapTime(bestOf([last], qualy)) : '' },
      { label: 'Gara', best: formatLapTime(bestOf(comparable, race)), session: last ? formatLapTime(bestOf([last], race)) : '' },
    ],
    activity7d, activitySessions7d, activityTotals: activity.totals, otherActivity,
  }
}

/** ACC's own columns, as they always were: historical and last-session best by its fuel rules. */
function accColumns(comparable: SessionDocument[], last: SessionDocument | undefined) {
  const historical = historyBest(comparable)
  const latest = last ? historyBest([last]) : {}
  return [
    { label: 'Qualifica', best: formatLapTime(historical.bestQualy), session: formatLapTime(latest.bestQualy) },
    { label: 'Gara', best: formatLapTime(historical.bestRace), session: formatLapTime(latest.bestRace) },
    { label: 'Media gara', best: formatLapTime(historical.bestAvgRace), session: formatLapTime(latest.bestAvgRace) },
  ]
}
