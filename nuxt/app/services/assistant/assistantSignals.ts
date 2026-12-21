// PIP-806 (owner 20/12, docs/wiki/research/2026-12-20-eventi-tre-analisi.md): Racer Core tells the assistants' relay
// "I just saved these races of this pilot". Never blocking, never able to make a save fail: the data are saved by
// Firestore exactly as before, and the relay (Cloudflare) re-reads them itself as the pilot.
//
// Reliability (Codex 20/12): the intention is written BEFORE the commit (synchronous localStorage: it is on disk
// before the save starts), the signal is sent AFTER a successful commit; an intention left by a crash is sent at the
// next start-up (the relay re-reads the race, so an unsure one costs one read and never a wrong alert).
// A new kind of event later = one more `kind` here and one call in the data layer that writes it.

export type AssistantSignalKind = 'calendar'
type Stored = { v: 1, opId: string, kind: AssistantSignalKind, pilotUid: string, raceIds: string[], by: string,
  state: 'prepared' | 'ready', at: number }
type SignalUser = { uid: string, getIdToken: (forceRefresh?: boolean) => Promise<string> }

export const DEFAULT_RELAY_ORIGIN = 'https://racercore-mcp.enricosaian.workers.dev'
const PREFIX = 'rc-assistant-signal:'
const MAX_KEPT = 200
const MAX_AGE_MS = 7 * 86_400_000
const UNSURE_AFTER_MS = 30_000          // a "prepared" intention older than this belongs to a save whose end we never saw

let user: SignalUser | null = null
let flushing: Promise<void> | null = null
// the start-up check with the relay is done for this account (only after it really went through, review 21/12)
let syncDoneFor: string | null = null
let originOverride: string | null = null

const storage = (): Storage | null => { try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null } }
const randomId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`)

function relayOrigin(): string {
  if (originOverride) return originOverride
  try {
    const configured = String(useRuntimeConfig().public.assistantRelayUrl || '').replace(/\/$/, '')
    return configured || DEFAULT_RELAY_ORIGIN
  } catch { return DEFAULT_RELAY_ORIGIN }
}

function write(entry: Stored) { try { storage()?.setItem(PREFIX + entry.opId, JSON.stringify(entry)) } catch { /* full or blocked: best effort */ } }
function remove(opId: string) { try { storage()?.removeItem(PREFIX + opId) } catch { /* best effort */ } }
function all(): Stored[] {
  const s = storage()
  if (!s) return []
  const out: Stored[] = []
  for (let i = 0; i < s.length; i += 1) {
    const key = s.key(i)
    if (!key?.startsWith(PREFIX)) continue
    try {
      const value = JSON.parse(s.getItem(key) || 'null')
      if (value?.v === 1 && typeof value.opId === 'string') out.push(value)
    } catch { /* a broken entry is ignored */ }
  }
  return out.sort((a, b) => a.at - b.at)
}

export interface SignalHandle { committed: () => void, failed: () => void }
const NOOP: SignalHandle = { committed: () => {}, failed: () => {} }

/** Before the save: the intention (synchronous). `by` = who is saving (the pilot, or his coach). */
export function prepareAssistantSignal(kind: AssistantSignalKind, pilotUid: string, raceIds: string[], by: string | null): SignalHandle {
  try {
    if (!pilotUid || !by || !raceIds.length) return NOOP
    const entry: Stored = { v: 1, opId: randomId(), kind, pilotUid, raceIds: raceIds.slice(0, 20), by, state: 'prepared', at: Date.now() }
    const kept = all()
    for (const old of kept.slice(0, Math.max(0, kept.length - MAX_KEPT + 1))) remove(old.opId)   // bounded queue
    write(entry)
    return {
      committed: () => { write({ ...entry, state: 'ready' }); void flushAssistantSignals() },
      failed: () => remove(entry.opId),
    }
  } catch { return NOOP }
}

async function send(current: SignalUser, body: Record<string, unknown>): Promise<'ok' | 'retry' | 'drop'> {
  for (const force of [false, true]) {
    let token: string
    try { token = await current.getIdToken(force) } catch { return 'retry' }
    let response: Response
    try {
      // no keepalive: with an Authorization header it needs a CORS preflight, which keepalive requests may not get
      response = await fetch(`${relayOrigin()}/signal`, { method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    } catch { return 'retry' }
    if (response.ok) return 'ok'
    if (response.status === 401 && !force) continue          // token just expired: once more with a fresh one
    return response.status >= 500 || response.status === 429 ? 'retry' : 'drop'
  }
  return 'drop'
}

let again = false
let retryTimer: ReturnType<typeof setTimeout> | null = null
let retryStep = 0
const RETRY_STEPS_MS = [30_000, 60_000, 120_000, 300_000]

/** What is left for the current user that must still be tried (ready, or an unsure intention). */
function leftFor(uid: string): Stored[] { return all().filter(e => e.by === uid) }
const syncLeft = (uid: string) => syncDoneFor !== uid

/** Another try later while something is left (Codex + Opus 20/12: relay down for ten minutes, then nobody saves again;
 *  an unsure intention younger than 30 s at start-up). Backoff 30 s -> 5 min; reset after a success. */
let retryFor: string | null = null
function scheduleRetry(uid: string) {
  // a timer of another account (switched meanwhile) is replaced (Codex 20/12)
  if (retryTimer && retryFor !== uid) { clearTimeout(retryTimer); retryTimer = null }
  if (retryTimer || typeof setTimeout === 'undefined' || (!leftFor(uid).length && !syncLeft(uid))) return
  retryFor = uid
  const wait = RETRY_STEPS_MS[Math.min(retryStep, RETRY_STEPS_MS.length - 1)]!
  retryStep += 1
  retryTimer = setTimeout(() => { retryTimer = null; if (user?.uid === uid) void flushAssistantSignals() }, wait)
}

/** Send what is ready (and what a crash left unsure) for the signed-in user; failures stay for the next time. A save
 *  that arrives while a send is in flight gets its own pass right after (Codex + Opus 20/12). */
export function flushAssistantSignals(): Promise<void> {
  if (flushing) { again = true; return flushing }
  flushing = (async () => {
    do {
      again = false
      const current = user
      if (!current) return
      const now = Date.now()
      let failed = false
      for (const entry of all()) {
        if (now - entry.at > MAX_AGE_MS) { remove(entry.opId); continue }
        if (entry.by !== current.uid) continue                // another account's queue waits for that account
        if (entry.state === 'prepared' && now - entry.at < UNSURE_AFTER_MS) continue
        const result = await send(current, { v: 1, kind: entry.kind, pilotUid: entry.pilotUid, raceIds: entry.raceIds, opId: entry.opId })
        if (result === 'retry') { failed = true; break }      // offline or relay down: keep everything for later
        remove(entry.opId)
      }
      // once per start and account: ask the relay to check nothing was missed; done only when it went through, so a
      // relay down at start-up is asked again at the next chance (timer, back online, window shown) (review 21/12)
      if (!failed && syncLeft(current.uid) && user?.uid === current.uid) {
        const result = await send(current, { v: 1, kind: 'calendar', pilotUid: current.uid, raceIds: [], sync: true })
        if (result === 'retry') failed = true
        else syncDoneFor = current.uid
      }
      if (!failed) retryStep = 0
      if (failed) again = false                                // a failing relay is retried by the timer, never in a loop
      // the account changed during this pass: the new one gets its own pass now, even when the old one failed (review 21/12)
      if (user && user.uid !== current.uid) { again = true; retryStep = 0; continue }   // its own backoff (Opus 21/12)
      scheduleRetry(current.uid)
    } while (again)
  })().catch(() => {}).finally(() => { flushing = null })
  return flushing
}

let listening = false
/** Back online, or the window shown again: try what is left at once. */
function listenForChances() {
  if (listening || typeof window === 'undefined') return
  listening = true
  const chance = () => { if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }; void flushAssistantSignals() }
  window.addEventListener('online', chance)
  document.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'visible') chance() })
}

/** Signed-in user changed (plugin): flush his queue and, once per start, ask the relay to check nothing was missed. */
export function bindAssistantSignalUser(next: SignalUser | null) {
  user = next
  if (!next) return
  listenForChances()
  // the pass also does the start-up check with the relay (once per start and account)
  void flushAssistantSignals()
}

/** Tests only. */
export function resetAssistantSignalsForTests(origin: string | null = null) {
  user = null; flushing = null; syncDoneFor = null; originOverride = origin; again = false; retryStep = 0
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null }
}
