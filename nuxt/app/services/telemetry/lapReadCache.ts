// PIP-728 (owner 21/12: the page ready within 300 ms): opening a session read every lap file again through the desktop
// program - the session's laps and the own laps used for the ideal and history references - about 0.35 s of waiting
// on each open. A lap file on the PC never changes once written (its name carries session, lap and time), so a read is
// kept for the app's life: the newest SLOTS laps (about 120 KB each). A failed read is not kept.
// (its own small type: importing lapSources here would make the two modules depend on each other)
type LapReader = { readLapTrace?: (id: string) => Promise<unknown> }

const SLOTS = 80
// one memory per program bridge: the same id read through another bridge is another file
let byBridge = new WeakMap<object, Map<string, Promise<unknown>>>()

export function readLapTraceCached(bridge: LapReader, id: string): Promise<unknown> {
  let reads = byBridge.get(bridge)
  if (!reads) { reads = new Map(); byBridge.set(bridge, reads) }
  const kept = reads.get(id)
  if (kept) { reads.delete(id); reads.set(id, kept); return kept } // newest use goes to the end
  // called at once (no extra tick): a caller that checks for a newer request right after keeps the same order
  let request: Promise<unknown>
  try { request = Promise.resolve(bridge.readLapTrace!(id)) } catch (error) { return Promise.reject(error) }
  request.catch(() => reads!.delete(id))
  reads.set(id, request)
  while (reads.size > SLOTS) reads.delete(reads.keys().next().value!)
  return request
}

/** Tests: forget every read. */
export function clearLapReadCache(): void { byBridge = new WeakMap() }
