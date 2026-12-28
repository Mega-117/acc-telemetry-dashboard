// PIP-441: il calendario gare si legge da un sommario (1 lettura) e ogni modifica lo
// riscrive nello stesso batch dell'evento.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const fake = vi.hoisted(() => ({ getDoc: vi.fn(), getDocs: vi.fn(), setDoc: vi.fn(), batches: [] as any[], txGets: 0,
  txFail: null as any, server: null as Map<string, any> | null, signals: [] as any[] }))
vi.mock('~/services/assistant/assistantSignals', () => ({
  prepareAssistantSignal: (kind: string, pilotUid: string, raceIds: string[], by: string | null) => {
    const entry = { kind, pilotUid, raceIds, by, state: 'prepared', batchesAtPrepare: fake.batches.length }
    fake.signals.push(entry)
    return { committed: () => { entry.state = 'committed' }, failed: () => { entry.state = 'failed' } }
  }
}))
const mockCurrentUser = vi.hoisted(() => ({ value: null as { uid: string } | null }))
vi.mock('~/config/firebase', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  doc: (...parts: any[]) => {
    // doc(db, 'users', uid, 'raceCalendar', id) | doc(db, path) | doc(collectionPath) => auto id
    if (parts.length === 1) return { path: `${parts[0]}/auto-id`, id: 'auto-id' }
    const path = parts.slice(1).join('/')
    return { path, id: path.split('/').pop() }
  },
  collection: (_db: unknown, ...parts: string[]) => parts.join('/'),
  query: (value: unknown, ...clauses: any[]) => ({ path: value, clauses }),
  orderBy: (field: string, direction: string) => ({ orderBy: field, direction }),
  where: (field: string, op: string, value: string) => ({ where: field, op, value }),
  startAfter: (cursor: any) => ({ after: cursor.id }),
  limit: (value: number) => ({ limit: value })
}))
vi.mock('~/composables/useFirebaseTracker', () => ({
  trackedGetDoc: fake.getDoc,
  trackedGetDocs: fake.getDocs,
  trackedSetDoc: fake.setDoc,
  // PIP-806: a transaction reads the summary as it is on the server (fake.server) and writes all or nothing
  trackedRunTransaction: async (_db: unknown, _caller: string, _target: unknown, fn: (tx: any) => Promise<any>) => {
    if (fake.txFail) throw fake.txFail
    const ops: any[] = []
    const tx = {
      get: async (ref: any) => { fake.txGets += 1; const data = fake.server!.get(ref.path); return { exists: () => data !== undefined, data: () => data } },
      set: (ref: any, data: any) => ops.push({ type: 'set', path: ref.path, data }),
      update: (ref: any, data: any) => ops.push({ type: 'update', path: ref.path, data }),
      delete: (ref: any) => ops.push({ type: 'delete', path: ref.path })
    }
    const result = await fn(tx)
    if (ops.length) fake.batches.push(ops)
    for (const op of ops) if (op.type === 'set' && op.path.includes('raceCalendarIndex')) fake.server!.set(op.path, op.data)
    return result
  },
  trackedWriteBatch: () => {
    const ops: any[] = []
    const batch = {
      set: (ref: any, data: any) => ops.push({ type: 'set', path: ref.path, data }),
      update: (ref: any, data: any) => ops.push({ type: 'update', path: ref.path, data }),
      delete: (ref: any) => ops.push({ type: 'delete', path: ref.path }),
      commit: vi.fn(async () => { fake.batches.push(ops) })
    }
    return batch
  }
}))
vi.mock('~/composables/useFirebaseAuth', () => ({
  useFirebaseAuth: () => ({ currentUser: ref(mockCurrentUser.value) })
}))

import {
  clearRaceCalendarCache,
  createRaceCalendarEvent,
  deleteRaceCalendarEvent,
  loadRaceCalendarEvents,
  loadUpcomingRaceCalendarEvents,
  updateRaceCalendarEvent
} from '~/repositories/raceCalendarRepository'
import { buildRaceCalendarIndexDocument } from '~/services/projections/raceCalendarIndexProjectionService'

let summaries: Map<string, any>
let events: Array<{ id: string; data: any }>

function eventData(startsAt: string, title = 'Gara') {
  return { title, startsAt, trackName: 'Monza', carName: null, simGridUrl: null, raceUrl: null, createdBy: 'u1', createdByRole: 'pilot', createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z' }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-09-22T10:00:00Z'))
  summaries = new Map()
  events = []
  fake.batches.length = 0
  fake.txGets = 0
  fake.txFail = null
  fake.signals.length = 0
  fake.server = summaries
  mockCurrentUser.value = { uid: 'u1' }
  fake.getDoc.mockReset().mockImplementation(async (ref: any) => {
    const data = summaries.get(ref.path)
    return { exists: () => data !== undefined, data: () => data }
  })
  fake.getDocs.mockReset().mockImplementation(async (q: any) => {
    const max = q.clauses.find((clause: any) => clause.limit)?.limit ?? Infinity
    const filter = q.clauses.find((clause: any) => clause.where)
    const desc = q.clauses.some((clause: any) => clause.direction === 'desc')
    const ordered = [...events]
      .filter((e) => !filter || (filter.op === '>=' ? e.data.startsAt >= filter.value : e.data.startsAt < filter.value))
      .sort((a, b) => (desc ? -1 : 1) * a.data.startsAt.localeCompare(b.data.startsAt))
    const after = q.clauses.find((clause: any) => clause.after)?.after
    const sorted = ordered.slice(after ? ordered.findIndex(e => e.id === after) + 1 : 0).slice(0, max)
    return { docs: sorted.map((item) => ({ id: item.id, data: () => item.data })) }
  })
  fake.setDoc.mockReset().mockImplementation(async (ref: any, data: any) => { summaries.set(ref.path, data) })
  clearRaceCalendarCache()
})
afterEach(() => vi.useRealTimers())

describe('raceCalendarRepository', () => {
  it('serve il calendario dal sommario con una sola lettura, poi dalla cache', async () => {
    summaries.set('users/u1/raceCalendarIndex/v1', buildRaceCalendarIndexDocument([
      { id: 'b', ...eventData('2026-10-02T00:00:00.000Z') }, { id: 'a', ...eventData('2026-10-01T00:00:00.000Z') }
    ]))
    const loaded = await loadRaceCalendarEvents('u1', 25)
    expect(loaded.map((item) => item.id)).toEqual(['a', 'b'])
    expect(loaded[0]).toMatchObject({ title: 'Gara', trackName: 'Monza', carName: '', createdByRole: 'pilot' })
    expect(fake.getDoc).toHaveBeenCalledTimes(1)
    expect(fake.getDocs).not.toHaveBeenCalled()
    expect(await loadRaceCalendarEvents('u1', 25)).toBe(loaded)
    // Un altro maxItems riusa il sommario gia' letto (0 letture).
    expect(await loadRaceCalendarEvents('u1', 1)).toHaveLength(1)
    expect(fake.getDoc).toHaveBeenCalledTimes(1)
  })

  it('sommario assente: query come prima e l\'owner scrive il sommario una volta', async () => {
    events = [{ id: 'a', data: eventData('2026-10-01T00:00:00.000Z') }, { id: 'b', data: eventData('2026-10-02T00:00:00.000Z') }]
    const loaded = await loadRaceCalendarEvents('u1', 25)
    expect(loaded.map((item) => item.id)).toEqual(['a', 'b'])
    // PIP-806: the two small "upcoming first" queries serve both the list and the repair (written without waiting)
    expect(fake.getDocs).toHaveBeenCalledTimes(2)
    await vi.waitFor(() => expect(fake.txGets).toBe(1))       // the repair checks the server first
    expect(fake.setDoc).not.toHaveBeenCalled()
    const written = summaries.get('users/u1/raceCalendarIndex/v1')
    expect(written).toMatchObject({ version: 1, truncated: false })
    expect(written.events.map((item: any) => item.id)).toEqual(['a', 'b'])
    // Prossimo avvio: una lettura del sommario, nessuna query.
    clearRaceCalendarCache('u1')
    await loadRaceCalendarEvents('u1', 25)
    expect(fake.getDocs).toHaveBeenCalledTimes(2)
    expect(fake.getDoc).toHaveBeenCalledTimes(2)
  })

  it('sommario assente per un non-owner (coach): query e nessuna scrittura', async () => {
    mockCurrentUser.value = { uid: 'coach' }
    events = [{ id: 'a', data: eventData('2026-10-01T00:00:00.000Z') }]
    expect(await loadRaceCalendarEvents('u1', 8)).toHaveLength(1)
    expect(fake.setDoc).not.toHaveBeenCalled()
    expect(fake.txGets).toBe(0)                                // a coach never writes the summary
  })

  it('sommario non leggibile (rules non pubblicate, offline): query come prima, senza errore', async () => {
    mockCurrentUser.value = { uid: 'coach' }
    events = [{ id: 'a', data: eventData('2026-10-01T00:00:00.000Z') }]
    fake.getDoc.mockRejectedValue(new Error('permission-denied'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await loadRaceCalendarEvents('u1', 25)).map((item) => item.id)).toEqual(['a'])
    expect(fake.getDocs).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })

  it('sommario con versione vecchia o troncato oltre maxItems: fallback alla query', async () => {
    summaries.set('users/u1/raceCalendarIndex/v1', { version: 99, updatedAt: 'x', events: [], truncated: false })
    events = [{ id: 'a', data: eventData('2026-10-01T00:00:00.000Z') }]
    expect(await loadRaceCalendarEvents('u1', 25)).toHaveLength(1)
    expect(fake.getDocs).toHaveBeenCalledTimes(2)                 // PIP-806: one "upcoming first" read for list and repair
    clearRaceCalendarCache()
    summaries.set('users/u1/raceCalendarIndex/v1', { ...buildRaceCalendarIndexDocument([{ id: 'a', ...eventData('2026-10-01T00:00:00.000Z') }]), truncated: true })
    expect(await loadRaceCalendarEvents('u1', 25)).toHaveLength(1)
    expect(fake.getDocs).toHaveBeenCalledTimes(4)                 // an old cut summary is repaired once more
  })

  it('create/update/delete scrivono evento e sommario insieme, dal sommario del server (1 lettura in transazione)', async () => {
    summaries.set('users/u1/raceCalendarIndex/v1', buildRaceCalendarIndexDocument([{ id: 'a', ...eventData('2026-10-01T00:00:00.000Z') }]))
    await loadRaceCalendarEvents('u1', 25)
    fake.getDoc.mockClear()

    const created = await createRaceCalendarEvent('u1', { title: '  Sprint ', startsAt: '2026-09-30T00:00:00.000Z', trackName: 'Spa', createdBy: 'u1', createdByRole: 'pilot' })
    expect(created.id).toBe('auto-id')
    expect(fake.txGets).toBe(1)
    expect(fake.getDoc).not.toHaveBeenCalled()
    expect(fake.getDocs).not.toHaveBeenCalled()
    expect(fake.batches[0].map((op: any) => [op.type, op.path])).toEqual([
      ['set', 'users/u1/raceCalendar/auto-id'], ['set', 'users/u1/raceCalendarIndex/v1']
    ])
    expect(fake.batches[0][0].data).toMatchObject({ title: 'Sprint', trackName: 'Spa', carName: null, createdAt: '2026-09-22T10:00:00.000Z' })
    expect(fake.batches[0][1].data.events.map((item: any) => item.id)).toEqual(['auto-id', 'a'])
    expect(fake.batches[0][1].data.events[0]).toMatchObject({ title: 'Sprint', carName: '', createdByRole: 'pilot' })
    // La cache serve la lista aggiornata senza letture.
    expect((await loadRaceCalendarEvents('u1', 25)).map((item) => item.id)).toEqual(['auto-id', 'a'])
    expect(fake.getDoc).not.toHaveBeenCalled()

    await updateRaceCalendarEvent('u1', 'a', { title: 'Endurance', startsAt: '2026-09-29T00:00:00.000Z', trackName: 'Monza', carName: 'Ferrari' })
    expect(fake.batches[1].map((op: any) => [op.type, op.path])).toEqual([
      ['update', 'users/u1/raceCalendar/a'], ['set', 'users/u1/raceCalendarIndex/v1']
    ])
    expect(fake.batches[1][1].data.events.map((item: any) => item.id)).toEqual(['a', 'auto-id'])
    expect(fake.batches[1][1].data.events[0]).toMatchObject({ title: 'Endurance', carName: 'Ferrari', createdBy: 'u1', createdAt: '2026-09-01T00:00:00.000Z' })

    await deleteRaceCalendarEvent('u1', 'auto-id')
    expect(fake.batches[2].map((op: any) => [op.type, op.path])).toEqual([
      ['delete', 'users/u1/raceCalendar/auto-id'], ['set', 'users/u1/raceCalendarIndex/v1']
    ])
    expect(fake.batches[2][1].data.events.map((item: any) => item.id)).toEqual(['a'])
    expect(fake.getDoc).not.toHaveBeenCalled()
    expect(fake.getDocs).not.toHaveBeenCalled()
    expect(fake.txGets).toBe(3)
    // PIP-806: each save told the assistants' relay, after the save and only then
    expect(fake.signals.map((x: any) => [x.raceIds[0], x.by, x.state])).toEqual([['auto-id', 'u1', 'committed'], ['a', 'u1', 'committed'], ['auto-id', 'u1', 'committed']])
  })

  it('PIP-806: two devices - the summary written by the other device is kept (no race disappears from the Overview)', async () => {
    summaries.set('users/u1/raceCalendarIndex/v1', buildRaceCalendarIndexDocument([{ id: 'a', ...eventData('2026-10-01T00:00:00.000Z') }]))
    await loadRaceCalendarEvents('u1', 25)                     // this device caches [a]
    // meanwhile the other device (or the coach) adds b: the server summary is [a, b]
    summaries.set('users/u1/raceCalendarIndex/v1', buildRaceCalendarIndexDocument([
      { id: 'a', ...eventData('2026-10-01T00:00:00.000Z') }, { id: 'b', ...eventData('2026-10-05T00:00:00.000Z') }]))
    await createRaceCalendarEvent('u1', { title: 'Mia', startsAt: '2026-10-03T00:00:00.000Z', trackName: 'Spa' })
    expect(summaries.get('users/u1/raceCalendarIndex/v1').events.map((item: any) => item.id)).toEqual(['a', 'auto-id', 'b'])
  })

  it('PIP-806: offline (transaction unavailable) the save still goes through the old batch; a failed save signals nothing', async () => {
    summaries.set('users/u1/raceCalendarIndex/v1', buildRaceCalendarIndexDocument([{ id: 'a', ...eventData('2026-10-01T00:00:00.000Z') }]))
    fake.txFail = Object.assign(new Error('offline'), { code: 'unavailable' })
    await updateRaceCalendarEvent('u1', 'a', { title: 'Offline', startsAt: '2026-10-01T00:00:00.000Z', trackName: 'Monza' })
    expect(fake.batches[0].map((op: any) => op.type)).toEqual(['update', 'set'])
    expect(fake.signals[0].state).toBe('committed')
    fake.txFail = Object.assign(new Error('denied'), { code: 'permission-denied' })
    await expect(deleteRaceCalendarEvent('u1', 'a')).rejects.toThrow('denied')
    expect(fake.batches).toHaveLength(1)
    expect(fake.signals[1].state).toBe('failed')
  })

  it('senza sommario noto una modifica lo legge (1 lettura) e, se non basta, riparte dalla collection', async () => {
    summaries.set('users/u1/raceCalendarIndex/v1', buildRaceCalendarIndexDocument([{ id: 'a', ...eventData('2026-10-01T00:00:00.000Z') }]))
    await deleteRaceCalendarEvent('u1', 'a')
    expect(fake.txGets).toBe(1)
    expect(fake.getDoc).not.toHaveBeenCalled()
    expect(fake.getDocs).not.toHaveBeenCalled()
    expect(fake.batches[0][1].data.events).toEqual([])

    clearRaceCalendarCache()
    summaries.delete('users/u1/raceCalendarIndex/v1')
    events = Array.from({ length: 27 }, (_, index) => ({ id: `e${index}`, data: eventData(`2026-11-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`) }))
    await createRaceCalendarEvent('u1', { title: 'Nuova', startsAt: '2026-10-01T00:00:00.000Z', trackName: 'Spa' })
    expect(fake.getDocs).toHaveBeenCalledTimes(1)
    const summary = fake.batches[1][1].data
    expect(summary.truncated).toBe(true)
    expect(summary.events).toHaveLength(25)
    expect(summary.events[0].id).toBe('auto-id')
  })
})


it('keeps legacy ACC and explicit EVO separate using a complete index', async () => {
 summaries.set('users/u1/raceCalendarIndex/v1', buildRaceCalendarIndexDocument([
  {id:'old', ...eventData('2099-01-01')}, {id:'evo', ...eventData('2099-01-02'), gameId:'evo'}
 ]))
 expect((await loadUpcomingRaceCalendarEvents('u1','evo')).map(e=>e.id)).toEqual(['evo'])
 expect((await loadUpcomingRaceCalendarEvents('u1','acc')).map(e=>e.id)).toEqual(['old'])
 expect(fake.getDocs).not.toHaveBeenCalled()
})
it('finds EVO beyond a truncated mixed index without writing a migration', async () => {
 events=Array.from({length:101},(_,i)=>({id:`e${i}`,data:{...eventData('2099-01-01'),gameId:i===100?'evo':'acc'}}))
 summaries.set('users/u1/raceCalendarIndex/v1',buildRaceCalendarIndexDocument(events.map(e=>({id:e.id,...e.data}))))
 expect((await loadUpcomingRaceCalendarEvents('u1','evo')).map(e=>e.id)).toEqual(['e100'])
 expect(fake.getDocs).toHaveBeenCalledTimes(2)
 expect(fake.setDoc).not.toHaveBeenCalled()
})
it('writes EVO identity in event and index, and preserves it on legacy edits', async () => {
 const data={...eventData('2099-01-01'),gameId:'evo',createdByRole:'pilot' as const}
 summaries.set('users/u1/raceCalendarIndex/v1',buildRaceCalendarIndexDocument([]))
 await createRaceCalendarEvent('u1',data)
 expect(fake.batches[0][0].data.gameId).toBe('evo')
 expect(fake.batches[0][1].data.events[0].gameId).toBe('evo')
 const {gameId,...patch}=data
 await updateRaceCalendarEvent('u1','auto-id',{...patch,title:'changed'})
 expect(fake.batches[1][0].data).not.toHaveProperty('gameId')
 expect(fake.batches[1][1].data.events[0].gameId).toBe(gameId)
})

it('PIP-806: with a long history the Overview is served by the "upcoming first" summary (no collection pages)', async () => {
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
  events = [
    ...Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, data: eventData(`2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}T20:00`) })),
    { id: 'next', data: eventData('2026-12-22T20:00') }
  ]
  // the old "first 25 ever" summary is repaired once into the new kind
  summaries.set('users/u1/raceCalendarIndex/v1', { version: 1, updatedAt: '2026-12-01T00:00:00.000Z', truncated: true,
    events: events.slice(0, 25).map(e => ({ id: e.id, ...e.data })) })
  expect((await loadUpcomingRaceCalendarEvents('u1', 'acc', Date.parse('2026-12-20T12:00:00Z'))).map(e => e.id)).toEqual(['next'])
  const repaired = summaries.get('users/u1/raceCalendarIndex/v1')
  expect(repaired.events.map((e: any) => e.id)).toContain('next')
  clearRaceCalendarCache(); fake.getDocs.mockClear()
  expect((await loadUpcomingRaceCalendarEvents('u1', 'acc', Date.parse('2026-12-20T12:00:00Z'))).map(e => e.id)).toEqual(['next'])
  expect(fake.getDocs).not.toHaveBeenCalled()
  // and a new race is added in place, in a transaction, without rebuilding from the collection
  await createRaceCalendarEvent('u1', { title: 'Nuova', startsAt: '2026-12-27T20:00', trackName: 'Spa' })
  expect(fake.getDocs).not.toHaveBeenCalled()
  expect(summaries.get('users/u1/raceCalendarIndex/v1').events.slice(-2).map((e: any) => e.id)).toEqual(['next', 'auto-id'])
})


it('PIP-806 (Codex 20/12): an old race outside the summary moved to tomorrow appears in the Overview', async () => {
  vi.setSystemTime(new Date('2026-12-20T12:00:00Z'))
  events = [
    ...Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, data: eventData(`2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}T20:00`) })),
    { id: 'next', data: eventData('2026-12-22T20:00') }
  ]
  // a "busy" summary that cannot be updated in place (no proof), so the save rebuilds
  summaries.set('users/u1/raceCalendarIndex/v1', { version: 1, updatedAt: '2026-12-01T00:00:00.000Z', truncated: true,
    events: events.slice(0, 25).map(e => ({ id: e.id, ...e.data })) })
  fake.getDoc.mockImplementation(async (ref: any) => {
    const ev = events.find(e => ref.path.endsWith(`/raceCalendar/${e.id}`))
    if (ev) return { exists: () => true, data: () => ev.data }
    const data = summaries.get(ref.path); return { exists: () => data !== undefined, data: () => data }
  })
  await updateRaceCalendarEvent('u1', 'p0', { title: 'Spostata', startsAt: '2026-12-21T20:00', trackName: 'Monza' })
  const after = summaries.get('users/u1/raceCalendarIndex/v1')
  expect(after.events.map((e: any) => e.id)).toContain('p0')
  expect(after.events.find((e: any) => e.id === 'p0').startsAt).toBe('2026-12-21T20:00')
})

it('skips old history when reading upcoming races without an index', async () => {
  events = Array.from({ length: 110 }, (_, i) => ({ id: 'past' + i, data: eventData('2021-01-01T10:00') }))
  events.push({ id: 'future', data: eventData('2026-09-23T12:00') })
  expect((await loadUpcomingRaceCalendarEvents('u1','acc')).map(e => e.id)).toEqual(['future'])
  expect(fake.getDocs).toHaveBeenCalledTimes(1)
  expect(fake.getDocs.mock.calls[0]?.[0].clauses).toContainEqual({ limit: 100 })
})
