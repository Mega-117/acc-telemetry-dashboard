import type { PendingSyncFile } from './syncScanService'

export type SyncQueueStatus =
  | 'idle'
  | 'scanning'
  | 'queued'
  | 'uploading'
  | 'reconciling'
  | 'maintaining'
  | 'error'

export interface SyncQueueProcessOutcome<ResultType = any> {
  result: ResultType
  didChange: boolean
  dirtySessionId?: string | null
  dirtyTrack?: string | null
}

export interface SyncQueueDrainResult<ResultType = any> {
  results: ResultType[]
  dirtySessionIds: string[]
  dirtyTracks: string[]
  changedCount: number
}

export function createSyncQueueService(params?: {
  onStatusChange?: (status: SyncQueueStatus) => void
}) {
  const onStatusChange = params?.onStatusChange
  let status: SyncQueueStatus = 'idle'
  const queue = new Map<string, PendingSyncFile>()
  let generation = 0
  let draining = false

  function setStatus(nextStatus: SyncQueueStatus) {
    status = nextStatus
    onStatusChange?.(nextStatus)
  }

  function getStatus(): SyncQueueStatus {
    return status
  }

  function size(): number {
    return queue.size
  }

  function clear() {
    generation += 1
    queue.clear()
    setStatus('idle')
  }

  function enqueue(items: PendingSyncFile[]): number {
    let added = 0
    for (const item of items) {
      const key = item.fileName || item.sessionId
      if (!key) continue
      // PIP-790: a newer scan of the same file replaces the queued one (a failed item kept its old
      // snapshot and every retry was refused). A drain in progress still drops only its own item.
      if (!queue.has(key)) added++
      queue.set(key, item)
    }
    if (queue.size > 0) {
      setStatus('queued')
    }
    return added
  }

  /**
   * PIP-790: after a scan, a queued file that the scan covered and no longer finds pending (uploaded,
   * unchanged, skipped or deleted) leaves the queue: a stale entry at the front kept failing and blocked
   * the files behind it. `scope` = the file names the scan looked at; null = the whole folder.
   */
  function forgetNotPending(pendingKeys: Set<string>, scope: Set<string> | null): number {
    if (draining) return 0
    let removed = 0
    for (const key of Array.from(queue.keys())) {
      if ((scope === null || scope.has(key)) && !pendingKeys.has(key)) { queue.delete(key); removed++ }
    }
    if (queue.size === 0 && removed > 0) setStatus('idle')
    return removed
  }

  async function drain<ResultType>(
    processor: (item: PendingSyncFile) => Promise<SyncQueueProcessOutcome<ResultType>>
  ): Promise<SyncQueueDrainResult<ResultType>> {
    if (draining) throw new Error('SYNC_QUEUE_DRAIN_IN_PROGRESS')
    if (queue.size === 0) {
      setStatus('idle')
      return {
        results: [],
        dirtySessionIds: [],
        dirtyTracks: [],
        changedCount: 0
      }
    }

    setStatus('uploading')

    const results: ResultType[] = []
    const dirtySessionIds = new Set<string>()
    const dirtyTracks = new Set<string>()
    let changedCount = 0

    const items = Array.from(queue.entries())
    const startedGeneration = generation
    draining = true
    try {
      for (const [key, item] of items) {
        if (generation !== startedGeneration) break
        let outcome: SyncQueueProcessOutcome<ResultType>
        try {
          outcome = await processor(item)
        } catch (error) {
          // PIP-790: the failed file goes to the back, so it cannot keep blocking the files behind it.
          if (generation === startedGeneration && queue.get(key) === item) { queue.delete(key); queue.set(key, item) }
          throw error
        }
        if (generation !== startedGeneration) break
        // Keep unprocessed work on failure; a logout never resurrects old-owner work.
        if (queue.get(key) === item) queue.delete(key)
        results.push(outcome.result)
        if (outcome.didChange) {
          changedCount++
          if (outcome.dirtySessionId) dirtySessionIds.add(outcome.dirtySessionId)
          if (outcome.dirtyTrack) dirtyTracks.add(outcome.dirtyTrack)
        }
      }
      setStatus(queue.size ? 'queued' : 'idle')
    } catch (error) {
      if (generation === startedGeneration) setStatus('error')
      throw error
    } finally {
      draining = false
    }
    return {
      results,
      dirtySessionIds: Array.from(dirtySessionIds),
      dirtyTracks: Array.from(dirtyTracks),
      changedCount
    }
  }

  return {
    getStatus,
    setStatus,
    enqueue, forgetNotPending,
    size,
    clear,
    drain
  }
}
