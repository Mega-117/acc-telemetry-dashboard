// PIP-728 (owner 21/12: the page ready within 300 ms): opening a session waited ~0.6 s for the shared library every
// time - the list for the track and car (~250 ms online), then the suggested lap (~150-300 ms). Kept here, with the
// rules of the review of 21/12 (Astra + Opus, rules checked by Sol):
// - the list: reused only while it is fresh (LIST_FRESH_MS); an older one is never shown - the next open waits for
//   the server, as before the cache, so a lap withdrawn or replaced by its driver is gone within that time. A failed
//   read keeps nothing and never falls back to an old list. At most LIST_SLOTS lists, the least used go first.
// - the laps: a library lap never changes (its id is its content), so it is fetched once - but reused only while a
//   fresh list still offers it, and dropped as soon as a fresh list of its track and car no longer has it.
// - account change or sign-out (useOwnerCacheLifecycle): everything is forgotten, and an answer asked by the previous
//   account never fills the memory again (generation).
// Two asks at the same time share one request.
import { fetchLibraryLap, listLibrary, type LapsArchiveDeps, type LibraryEntry } from './lapsArchiveClient'

type Where = { game: string, track: string, car: string, variant: string | null }
const LIST_FRESH_MS = 10 * 60_000
const LIST_SLOTS = 32
const LAP_SLOTS = 24

const lists = new Map<string, { at: number, entries: LibraryEntry[] }>()
const listsInFlight = new Map<string, Promise<LibraryEntry[]>>()
const laps = new Map<string, Promise<Awaited<ReturnType<typeof fetchLibraryLap>>>>()
let generation = 0

const fresh = (kept: { at: number }, now: () => number) => now() - kept.at <= LIST_FRESH_MS
const idOf = (entry: LibraryEntry) => entry.libId

function keep(key: string, entries: LibraryEntry[], now: () => number) {
  const previous = lists.get(key)
  // a lap the server no longer offers for this track and car (withdrawn, replaced) leaves the memory now
  if (previous) {
    const offered = new Set(entries.map(idOf))
    for (const entry of previous.entries) { const id = idOf(entry); if (id && !offered.has(id)) laps.delete(id) }
  }
  lists.delete(key)
  lists.set(key, { at: now(), entries })
  while (lists.size > LIST_SLOTS) lists.delete(lists.keys().next().value!)
}

function fetchList(key: string, where: Where, deps: LapsArchiveDeps, now: () => number): Promise<LibraryEntry[]> {
  const running = listsInFlight.get(key)
  if (running) return running
  const asked = generation
  const request = listLibrary(where, deps)
    .then((entries) => { if (asked === generation) keep(key, entries, now); return entries })
    .finally(() => { if (listsInFlight.get(key) === request) listsInFlight.delete(key) })
  listsInFlight.set(key, request)
  return request
}

export function cachedListLibrary(where: Where, deps: LapsArchiveDeps, now: () => number = Date.now): Promise<LibraryEntry[]> {
  const key = JSON.stringify([where.game, where.track, where.car, where.variant ?? ''])
  const kept = lists.get(key)
  if (kept && fresh(kept, now)) { lists.delete(key); lists.set(key, kept); return Promise.resolve(kept.entries) }
  return fetchList(key, where, deps, now)
}

/** True while a fresh list still offers this lap. */
function offered(libId: string, now: () => number): boolean {
  for (const kept of lists.values()) if (fresh(kept, now) && kept.entries.some(e => idOf(e) === libId)) return true
  return false
}

export function cachedFetchLibraryLap(libId: string, deps: LapsArchiveDeps, now: () => number = Date.now): ReturnType<typeof fetchLibraryLap> {
  const kept = laps.get(libId)
  if (kept && offered(libId, now)) { laps.delete(libId); laps.set(libId, kept); return kept } // newest use goes to the end
  const request = fetchLibraryLap(libId, deps)
  request.catch(() => { if (laps.get(libId) === request) laps.delete(libId) })
  laps.set(libId, request)
  while (laps.size > LAP_SLOTS) laps.delete(laps.keys().next().value!)
  return request
}

/** Account change, sign-out and tests: forget everything; answers still on their way are not kept. */
export function clearLibraryCache(): void { generation += 1; lists.clear(); listsInFlight.clear(); laps.clear() }
