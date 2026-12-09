// Spy for "saved on the PC but never reached Firebase" (dev.14 plan, point 2): one diary line per sync
// cycle with counts only. A session that fails one cycle can still go up at the next; one that fails
// two cycles in a row while the PC is online is stuck: that is the KO read from R2 (`use.sync.sessions`).

export type SyncOutcomeResult = { status: 'created' | 'updated' | 'unchanged' | 'skipped' | 'error', fileName?: string }

export type SyncOutcomeCounts = {
  uploaded: number
  unchanged: number
  skipped: number
  errors: number
  /** Sessions that failed this cycle and the one before, with the PC online. */
  stuck: number
  offline: number
}

export const STUCK_AFTER_CYCLES = 2

export function syncOutcomeCounts(results: SyncOutcomeResult[], streaks: Map<string, number>, offline: boolean): SyncOutcomeCounts {
  const counts: SyncOutcomeCounts = { uploaded: 0, unchanged: 0, skipped: 0, errors: 0, stuck: 0, offline: offline ? 1 : 0 }
  // An offline cycle breaks every run of online failures, also when it has no per-file result (Codex 06/11).
  if (offline) streaks.clear()
  for (const result of results) {
    const name = result.fileName || ''
    if (result.status === 'error') {
      counts.errors++
      if (!name) continue
      // Offline the failure is expected: it is never stuck, and it breaks a run of online failures
      // (Codex 06/11: online, online, offline used to say stuck while offline).
      if (offline) { streaks.delete(name); continue }
      const streak = (streaks.get(name) || 0) + 1
      streaks.set(name, streak)
      if (streak >= STUCK_AFTER_CYCLES) counts.stuck++
      continue
    }
    if (name) streaks.delete(name)
    if (result.status === 'created' || result.status === 'updated') counts.uploaded++
    else if (result.status === 'unchanged') counts.unchanged++
    else counts.skipped++
  }
  return counts
}

/**
 * PIP-790: why a sync cycle failed, as a number from a closed list (the diary keeps numbers only).
 * ErPaglia 08/12: 194 failed cycles with the message only in the console.
 * 1 local session changed under the sync (registry content mismatch), 2 network or offline,
 * 3 permission denied, 4 sign-in / lease, 5 quota, 6 a drain already running, 7 other local file error, 9 other.
 */
export function syncFailureCode(error: unknown): number {
  const text = `${(error as { code?: unknown })?.code ?? ''} ${(error as { message?: unknown })?.message ?? error ?? ''}`.toLowerCase()
  if (text.includes('content_mismatch')) return 1
  if (/network|offline|unavailable|failed to fetch|timeout|deadline-exceeded/.test(text)) return 2
  if (text.includes('permission')) return 3
  if (/lease|unauthenticated|auth/.test(text)) return 4
  if (/quota|resource-exhausted/.test(text)) return 5
  if (text.includes('drain_in_progress')) return 6
  if (text.includes('local_session')) return 7
  return 9
}
