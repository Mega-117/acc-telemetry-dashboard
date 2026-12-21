// PIP-728 (owner 21/12: the page ready within 300 ms): opening a session waited ~0.6 s for the shared library every
// time - the list for the track and car (~250 ms online), then the suggested lap (~150-300 ms). Kept here for the
// app's life:
// - the list: shown at once when asked again within LIST_FRESH_MS, and refreshed in the background for next time
//   (an upload by another driver shows up on the following open, never later than that);
// - the laps: a library lap never changes (its id is its content), so it is fetched once; the newest LAP_SLOTS kept.
// A failed request is not kept: the next open asks again. Two asks at the same time share one request.
import { fetchLibraryLap, listLibrary, type LapsArchiveDeps, type LibraryEntry } from './lapsArchiveClient'

type Where = { game: string, track: string, car: string, variant: string | null }
const LIST_FRESH_MS = 10 * 60_000
const LAP_SLOTS = 24

const lists = new Map<string, { at: number, entries: LibraryEntry[] }>()
const listsInFlight = new Map<string, Promise<LibraryEntry[]>>()
const laps = new Map<string, Promise<Awaited<ReturnType<typeof fetchLibraryLap>>>>()

function fetchList(key: string, where: Where, deps: LapsArchiveDeps, now: () => number): Promise<LibraryEntry[]> {
  const running = listsInFlight.get(key)
  if (running) return running
  const request = listLibrary(where, deps)
    .then((entries) => { lists.set(key, { at: now(), entries }); return entries })
    .finally(() => listsInFlight.delete(key))
  listsInFlight.set(key, request)
  return request
}

export function cachedListLibrary(where: Where, deps: LapsArchiveDeps, now: () => number = Date.now): Promise<LibraryEntry[]> {
  const key = JSON.stringify([where.game, where.track, where.car, where.variant ?? ''])
  const kept = lists.get(key)
  if (!kept) return fetchList(key, where, deps, now)
  // kept: answer now; a stale list is refreshed behind, for the next open
  if (now() - kept.at > LIST_FRESH_MS) void fetchList(key, where, deps, now).catch(() => {})
  return Promise.resolve(kept.entries)
}

export function cachedFetchLibraryLap(libId: string, deps: LapsArchiveDeps): ReturnType<typeof fetchLibraryLap> {
  const kept = laps.get(libId)
  if (kept) { laps.delete(libId); laps.set(libId, kept); return kept } // newest use goes to the end
  const request = fetchLibraryLap(libId, deps)
  request.catch(() => laps.delete(libId))
  laps.set(libId, request)
  while (laps.size > LAP_SLOTS) laps.delete(laps.keys().next().value!)
  return request
}

/** Tests and sign-out: forget everything. */
export function clearLibraryCache(): void { lists.clear(); listsInFlight.clear(); laps.clear() }
