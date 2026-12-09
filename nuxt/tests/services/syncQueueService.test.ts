import { expect, it, vi } from 'vitest'
import { createSyncQueueService } from '~/services/sync/syncQueueService'
import type { PendingSyncFile } from '~/services/sync/syncScanService'
const file = (id: string) => ({ fileName: `${id}.json`, sessionId: id }) as PendingSyncFile
const done = async (item: PendingSyncFile) => ({ result: item.sessionId, didChange: true, dirtySessionId: item.sessionId })

it('retains failed and unprocessed files, retries without resending acknowledged files', async () => {
  const queue = createSyncQueueService()
  queue.enqueue(['a', 'b', 'c'].map(file))
  await expect(queue.drain(async item => {
    if (item.sessionId === 'b') throw new Error('offline')
    return done(item)
  })).rejects.toThrow('offline')
  expect(queue.size()).toBe(2)
  expect(queue.getStatus()).toBe('error')
  // PIP-790: the failed file goes to the back.
  expect((await queue.drain(done)).results).toEqual(['c', 'b'])
  expect(queue.size()).toBe(0)
})
// PIP-790 (ErPaglia 08/12): a failed item kept its old snapshot and every retry was refused.
it('a newer scan of a queued file replaces it, without counting it twice', async () => {
  const queue = createSyncQueueService()
  queue.enqueue([{ fileName: 'a.json', sessionId: 'a', hash: 'old' } as unknown as PendingSyncFile])
  await expect(queue.drain(async () => { throw new Error('LOCAL_SESSION_REGISTRY_CONTENT_MISMATCH') })).rejects.toThrow()
  expect(queue.enqueue([{ fileName: 'a.json', sessionId: 'a', hash: 'new' } as unknown as PendingSyncFile])).toBe(0)
  const seen: unknown[] = []
  await queue.drain(async (item) => { seen.push((item as unknown as { hash: string }).hash); return done(item) })
  expect(seen).toEqual(['new'])
})
it('a queued file the scan covered and no longer finds pending leaves the queue', async () => {
  const queue = createSyncQueueService()
  queue.enqueue(['a', 'b', 'c'].map(file))
  await expect(queue.drain(async () => { throw new Error('LOCAL_SESSION_REGISTRY_CONTENT_MISMATCH') })).rejects.toThrow()
  expect(queue.forgetNotPending(new Set(['c.json']), new Set(['a.json', 'c.json']))).toBe(1)   // a gone; b not scanned
  expect(queue.forgetNotPending(new Set(['c.json']), null)).toBe(1)                           // full scan: b gone too
  expect((await queue.drain(done)).results).toEqual(['c'])
})
it('a file that fails goes to the back of the queue, so the next drain starts with the others', async () => {
  const queue = createSyncQueueService()
  queue.enqueue(['a', 'b'].map(file))
  await expect(queue.drain(async (item) => { if (item.sessionId === 'a') throw new Error('gone'); return done(item) })).rejects.toThrow('gone')
  const order: string[] = []
  await queue.drain(async (item) => { order.push(item.sessionId); return done(item) })
  expect(order).toEqual(['b', 'a'])
})
it('logout during an upload prevents further old-owner work and preserves a new queue', async () => {
  const queue = createSyncQueueService()
  queue.enqueue(['old-a', 'old-b'].map(file))
  let finish!: () => void
  const processor = vi.fn(async (item: PendingSyncFile) => {
    await new Promise<void>(resolve => { finish = resolve })
    return done(item)
  })
  const pending = queue.drain(processor)
  queue.clear()
  queue.enqueue([file('new')])
  finish()
  expect((await pending).results).toEqual([])
  expect(processor).toHaveBeenCalledTimes(1)
  expect((await queue.drain(done)).results).toEqual(['new'])
})
