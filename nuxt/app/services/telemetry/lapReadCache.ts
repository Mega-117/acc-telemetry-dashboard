// PIP-728 (owner 21/12: the page ready within 300 ms): opening a session read every lap file again through the desktop
// program - the session's laps and the own laps used for the ideal and history references - about 0.35 s of waiting
// on each open. A read is kept until the lap list says the file changed: the logger repairs a short lap in place, same
// name and new content, while the app is open (noteLapFiles, review Fable 21/12 evening). So a read is
// kept: the newest SLOTS laps (about 120 KB each). A failed read is not kept. Account change or sign-out forgets them
// all (useOwnerCacheLifecycle, review 21/12): the same file name under another account is never served from here.
// Review 21/12 (Astra + Opus, A4): the memory is per owner - the account the app's caches belong to (cachePolicy, set
// when the dashboard is prepared, cleared at sign-out): a read that arrives after sign-out, or under another account,
// never serves the other's lap. No owner known: read through the program, nothing kept.
// (its own small type: importing lapSources here would make the two modules depend on each other)
import { getCacheOwnerUid } from '~/services/cache/cachePolicy'
type LapReader = { readLapTrace?: (id: string) => Promise<unknown> }

const SLOTS = 80
// one memory per program bridge: the same id read through another bridge is another file
let byBridge = new WeakMap<object, Map<string, Promise<unknown>>>()
// what the last list said of each file (id -> version), per program bridge
let versions = new WeakMap<object, Map<string, string>>()

/** Every list of laps passes here: a file whose content changed since the last list is read again. */
export function noteLapFiles(bridge: object, items: readonly { id: string, version?: string }[] | null | undefined): void {
  let known = versions.get(bridge)
  if (!known) { known = new Map(); versions.set(bridge, known) }
  const owner = getCacheOwnerUid()
  for (const { id, version } of items ?? []) {
    if (!version) continue // an older Suite does not tell it
    if (known.get(id) !== version) byBridge.get(bridge)?.delete(`${owner}\n${id}`)
    known.set(id, version)
  }
}

export function readLapTraceCached(bridge: LapReader, id: string): Promise<unknown> {
  const owner = getCacheOwnerUid()
  if (!owner) { try { return Promise.resolve(bridge.readLapTrace!(id)) } catch (error) { return Promise.reject(error) } }
  let reads = byBridge.get(bridge)
  if (!reads) { reads = new Map(); byBridge.set(bridge, reads) }
  const key = `${owner}\n${id}`
  const kept = reads.get(key)
  if (kept) { reads.delete(key); reads.set(key, kept); return kept } // newest use goes to the end
  // called at once (no extra tick): a caller that checks for a newer request right after keeps the same order
  let request: Promise<unknown>
  try { request = Promise.resolve(bridge.readLapTrace!(id)) } catch (error) { return Promise.reject(error) }
  request.catch(() => { if (reads!.get(key) === request) reads!.delete(key) })
  reads.set(key, request)
  while (reads.size > SLOTS) reads.delete(reads.keys().next().value!)
  return request
}

/** Account change, sign-out and tests: forget every read (a read still on its way lands in the old memory). */
export function clearLapReadCache(): void { byBridge = new WeakMap(); versions = new WeakMap() }
