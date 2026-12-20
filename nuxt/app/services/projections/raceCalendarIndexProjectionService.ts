// PIP-441: sommario del calendario gare in un solo documento.
//
// `users/{uid}/raceCalendar/{eventId}` resta la fonte di verita' per le modifiche.
// `users/{uid}/raceCalendarIndex/v1` contiene fino a 25 eventi ordinati per data,
// cosi' Panoramica e profilo leggono un documento invece di una query. Logica pura:
// chi scrive lo mette nello stesso batch della mutazione.

export const RACE_CALENDAR_INDEX_SCHEMA_VERSION = 1
export const RACE_CALENDAR_INDEX_DOC_ID = 'v1'
export const RACE_CALENDAR_INDEX_MAX_EVENTS = 25

export function raceCalendarIndexPath(uid: string): string {
  return `users/${uid}/raceCalendarIndex/${RACE_CALENDAR_INDEX_DOC_ID}`
}

export interface RaceCalendarIndexEvent {
  id: string
  gameId?: string
  title: string
  startsAt: string
  trackName: string
  carName: string
  simGridUrl: string
  raceUrl: string
  createdBy: string
  createdByRole: string
  createdAt: string
  updatedAt: string
  /** PIP-806: 2 = kept by the "upcoming first" selection (a summary of the old "first 25 ever" kind has no `ix`). */
  ix?: number
}

export interface RaceCalendarIndexDocument {
  version: number
  updatedAt: string
  events: RaceCalendarIndexEvent[]
  /** `true` quando esistono piu' eventi di quelli conservati nel sommario. */
  truncated: boolean
}

/** Stessa normalizzazione del lettore della collection: campi assenti o null diventano ''. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- documento Firestore
export function normalizeRaceCalendarIndexEvent(id: string, data: any): RaceCalendarIndexEvent {
  const source = data || {}
  return {
    id,
    gameId: typeof source.gameId === 'string' && source.gameId ? source.gameId : 'acc',
    title: source.title || '',
    startsAt: source.startsAt || '',
    trackName: source.trackName || '',
    carName: source.carName || '',
    simGridUrl: source.simGridUrl || '',
    raceUrl: source.raceUrl || '',
    createdBy: source.createdBy || '',
    createdByRole: source.createdByRole || '',
    createdAt: source.createdAt || '',
    updatedAt: source.updatedAt || ''
  }
}

export function sortRaceCalendarEvents<T extends { startsAt: string; id: string }>(events: T[]): T[] {
  // Stesso ordine della query `orderBy('startsAt', 'asc')`; l'id rompe i pareggi in modo stabile.
  return [...events].sort((a, b) => (a.startsAt || '').localeCompare(b.startsAt || '') || a.id.localeCompare(b.id))
}

const DAY_MS = 86_400_000

/** PIP-806: races starting from this instant on are "upcoming" for the summary (one day of margin: start times are
 *  local strings, and a race of today stays in). Comparable with `startsAt` ("YYYY-MM-DDTHH:mm"). */
export function raceCalendarIndexCutoff(updatedAt: string): string {
  const ms = Date.parse(updatedAt)
  return Number.isFinite(ms) ? new Date(ms - DAY_MS).toISOString().slice(0, 16) : ''
}

/**
 * Sommario da una lista di eventi. PIP-806 (Opus + Codex 20/12, decisione del pilota): le gare future PRIMA, poi le
 * passate piu' recenti nei posti rimasti - non piu' le prime 25 di sempre (con lo storico la Panoramica leggeva la
 * collezione a pagine). La lista passata deve contenere TUTTE le future se contiene una passata (lettura "future
 * prima" o un sommario che gia' lo garantiva). `knownComplete = false`: esistono altre gare oltre a queste.
 */
export function buildRaceCalendarIndexDocument(
  events: Array<{ id: string } & Partial<RaceCalendarIndexEvent>>,
  options: { updatedAt?: string; knownComplete?: boolean } = {}
): RaceCalendarIndexDocument {
  const { updatedAt = new Date().toISOString(), knownComplete = true } = options
  const normalized = sortRaceCalendarEvents(events.map((event) => normalizeRaceCalendarIndexEvent(event.id, event)))
  const cutoff = raceCalendarIndexCutoff(updatedAt)
  const upcoming = normalized.filter((event) => (event.startsAt || '') >= cutoff)
  const past = normalized.filter((event) => (event.startsAt || '') < cutoff)
  const keptUpcoming = upcoming.slice(0, RACE_CALENDAR_INDEX_MAX_EVENTS)
  const room = RACE_CALENDAR_INDEX_MAX_EVENTS - keptUpcoming.length
  const keptPast = room > 0 ? past.slice(Math.max(0, past.length - room)) : []
  const kept = sortRaceCalendarEvents([...keptPast, ...keptUpcoming]).map((event) => ({ ...event, ix: 2 }))
  return {
    version: RACE_CALENDAR_INDEX_SCHEMA_VERSION,
    updatedAt,
    events: kept,
    truncated: !knownComplete || normalized.length > kept.length
  }
}

/** PIP-806: does the summary hold every upcoming race? Yes when it is whole, or when it is of the "upcoming first" kind
 *  and still kept a past race (then every upcoming one fitted). An old "first 25 ever" summary never proves it. */
export function hasAllUpcomingRaces(indexDoc: RaceCalendarIndexDocument): boolean {
  if (!indexDoc.truncated) return true
  const cutoff = raceCalendarIndexCutoff(indexDoc.updatedAt)
  return indexDoc.events.length > 0 && indexDoc.events.every((event) => event.ix === 2)
    && indexDoc.events.some((event) => (event.startsAt || '') < cutoff)
}

export type RaceCalendarIndexMutation =
  | { type: 'create'; event: { id: string } & Partial<RaceCalendarIndexEvent> }
  | { type: 'update'; eventId: string; patch: Partial<RaceCalendarIndexEvent> }
  | { type: 'delete'; eventId: string }

/**
 * Applica una mutazione a un sommario completo (non troncato) e ne restituisce uno nuovo.
 * Ritorna `null` se il sommario non basta a ricostruire il risultato (troncato, o
 * evento da aggiornare non presente): il chiamante deve ripartire dalla collection.
 */
export function applyRaceCalendarIndexMutation(
  indexDoc: RaceCalendarIndexDocument | null | undefined,
  mutation: RaceCalendarIndexMutation,
  updatedAt: string = new Date().toISOString()
): RaceCalendarIndexDocument | null {
  // PIP-806: a cut summary can still be updated in place when it holds every upcoming race (its pool is complete for
  // what matters); otherwise the caller rebuilds from the collection.
  if (!isRaceCalendarIndexUsable(indexDoc) || (indexDoc.truncated && !hasAllUpcomingRaces(indexDoc))) return null
  const current = indexDoc.events
  const options = { updatedAt, knownComplete: !indexDoc.truncated }
  if (mutation.type === 'create') {
    return buildRaceCalendarIndexDocument([...current.filter((event) => event.id !== mutation.event.id), mutation.event], options)
  }
  if (mutation.type === 'update') {
    const existing = current.find((event) => event.id === mutation.eventId)
    if (!existing) return null
    const patched = { ...existing, ...mutation.patch, id: existing.id }
    return buildRaceCalendarIndexDocument(current.map((event) => (event.id === mutation.eventId ? patched : event)), options)
  }
  return buildRaceCalendarIndexDocument(current.filter((event) => event.id !== mutation.eventId), options)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- documento Firestore
export function isRaceCalendarIndexUsable(indexDoc: any): indexDoc is RaceCalendarIndexDocument {
  return !!indexDoc
    && Number(indexDoc.version || 0) === RACE_CALENDAR_INDEX_SCHEMA_VERSION
    && Array.isArray(indexDoc.events)
    && typeof indexDoc.truncated === 'boolean'
}

/** Il sommario basta per `maxItems` voci se non e' troncato o se ne conserva almeno `maxItems`. */
export function canServeRaceCalendarFromIndex(indexDoc: RaceCalendarIndexDocument, maxItems: number): boolean {
  return !indexDoc.truncated || indexDoc.events.length >= maxItems
}
