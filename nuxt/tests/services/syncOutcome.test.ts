import { describe, expect, it } from 'vitest'
import { syncFailureCode, syncOutcomeCounts } from '~/services/sync/syncOutcome'

describe('sync outcome spy (PIP-740)', () => {
  it('counts each status, a single failure is not stuck yet', () => {
    const streaks = new Map<string, number>()
    const counts = syncOutcomeCounts([
      { status: 'created', fileName: 'a' }, { status: 'updated', fileName: 'b' }, { status: 'unchanged', fileName: 'c' },
      { status: 'skipped', fileName: 'd' }, { status: 'error', fileName: 'e' },
    ], streaks, false)
    expect(counts).toEqual({ uploaded: 2, unchanged: 1, skipped: 1, errors: 1, stuck: 0, offline: 0 })
  })

  it('a session failing two cycles in a row while online is stuck; going up clears it', () => {
    const streaks = new Map<string, number>()
    syncOutcomeCounts([{ status: 'error', fileName: 'e' }], streaks, false)
    expect(syncOutcomeCounts([{ status: 'error', fileName: 'e' }], streaks, false).stuck).toBe(1)
    expect(syncOutcomeCounts([{ status: 'created', fileName: 'e' }], streaks, false).stuck).toBe(0)
    expect(syncOutcomeCounts([{ status: 'error', fileName: 'e' }], streaks, false).stuck).toBe(0)
  })

  it('Codex 06/11: an offline failure is never stuck and breaks a run of online failures', () => {
    const streaks = new Map<string, number>()
    syncOutcomeCounts([{ status: 'error', fileName: 'e' }], streaks, false)
    syncOutcomeCounts([{ status: 'error', fileName: 'e' }], streaks, false)
    expect(syncOutcomeCounts([{ status: 'error', fileName: 'e' }], streaks, true).stuck).toBe(0)
    const other = new Map<string, number>()
    syncOutcomeCounts([{ status: 'error', fileName: 'e' }], other, false)
    syncOutcomeCounts([{ status: 'error', fileName: 'e' }], other, true)
    expect(syncOutcomeCounts([{ status: 'error', fileName: 'e' }], other, false).stuck).toBe(0)
  })

  it('Codex 06/11: a whole cycle failed offline (no per-file result) also breaks the run', () => {
    const streaks = new Map<string, number>()
    syncOutcomeCounts([{ status: 'error', fileName: 'a' }], streaks, false)
    syncOutcomeCounts([], streaks, true)
    expect(syncOutcomeCounts([{ status: 'error', fileName: 'a' }], streaks, false).stuck).toBe(0)
  })

  it('failures with the PC offline never make a session stuck', () => {
    const streaks = new Map<string, number>()
    for (let i = 0; i < 3; i++) expect(syncOutcomeCounts([{ status: 'error', fileName: 'e' }], streaks, true)).toMatchObject({ stuck: 0, offline: 1, errors: 1 })
  })
})

// PIP-790: why a sync cycle failed, as a number the diary keeps.
it('a failed sync cycle has a reason code from a closed list', () => {
  expect(syncFailureCode(new Error('LOCAL_SESSION_REGISTRY_CONTENT_MISMATCH'))).toBe(1)
  expect(syncFailureCode({ code: 'unavailable', message: 'x' })).toBe(2)
  expect(syncFailureCode({ code: 'permission-denied' })).toBe(3)
  expect(syncFailureCode(new Error('CLOUD_LEASE_STALE'))).toBe(4)
  expect(syncFailureCode({ code: 'resource-exhausted' })).toBe(5)
  expect(syncFailureCode(new Error('SYNC_QUEUE_DRAIN_IN_PROGRESS'))).toBe(6)
  expect(syncFailureCode(new Error('LOCAL_SESSION_ACCESS_DENIED'))).toBe(7)
  expect(syncFailureCode(new Error('boom'))).toBe(9)
  expect(syncFailureCode(undefined)).toBe(9)
})
