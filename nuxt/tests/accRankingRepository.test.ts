import { beforeEach, expect, it, vi } from 'vitest'
import { clearRanking, readRanking, trackKeys } from '~/repositories/accRankingRepository'

const { get, read } = vi.hoisted(() => ({get: vi.fn(), read: vi.fn()}))
vi.mock('~/config/firebase', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string, uid: string) => uid || path,
  limit: vi.fn(), where: vi.fn(), query: (path: string) => path,
}))
vi.mock('~/composables/useFirebaseTracker', () => ({ trackedGetDocs: get }))
vi.mock('~/repositories/statsRepository', () => ({ readCloudSessionRaw: read }))
const controller = () => new AbortController()
beforeEach(() => {
  clearRanking()
  vi.resetAllMocks()
  get.mockImplementation(async (path: string) => path === 'publicProfiles'
    ? {docs:[{id:'a',data:()=>({nickname:'A'})}]}
    : {docs:[{id:'1',data:()=>({fileHash:'hash',rawChunkCount:1})}]})
  read.mockResolvedValue({raw:{session_info:{track:'Spa',car:'bmw_m4_gt3',session_type:2},
    stints:[{laps:[{is_valid:true,lap_time_ms:100000,track_grip_status:'Optimum',rain_intensity:0}]}]}})
})
it('shares a recent public result with the full page only for the same viewer and circuit', async () => {
  expect(trackKeys('spa')).toContain('Spa')
  const s = controller().signal
  expect((await readRanking('a','spa',s)).rows).toHaveLength(1)
  await readRanking('a','spa',s)
  expect(get).toHaveBeenCalledTimes(2)
  await readRanking('a','spa',s,true)
  expect(get).toHaveBeenCalledTimes(4)
  expect(read).toHaveBeenCalledTimes(1)
  expect((await readRanking('b','spa',s)).rows).toHaveLength(2)
  expect((await readRanking('b','monza',s)).rows).toHaveLength(0)
})
it('keeps accessible drivers on a denied or missing session and stops on cancellation', async () => {
  read.mockRejectedValueOnce(Error('denied')).mockResolvedValueOnce({raw:null})
  const c = controller()
  expect((await readRanking('b','spa',c.signal)).incomplete).toBe(true)
  read.mockRejectedValueOnce(Error('denied'))
  expect((await readRanking('b','spa',c.signal,true)).rows).toHaveLength(1)
  c.abort()
  expect((await readRanking('b','spa',c.signal)).rows).toEqual([])
})
it('does not publish an offline snapshot as a complete leaderboard', async () => {
  get.mockResolvedValueOnce({metadata:{fromCache:true}, docs:[]})
  await expect(readRanking('a','spa',controller().signal)).rejects.toThrow('online')
  get.mockResolvedValueOnce({docs:[]}).mockResolvedValueOnce({metadata:{fromCache:true},docs:[]})
  expect((await readRanking('a','spa',controller().signal)).incomplete).toBe(true)
  expect((await readRanking('a','spa',controller().signal,true)).rows).toHaveLength(1)
})
it('refuses oversized rankings before downloading raw sessions', async () => {
  get.mockResolvedValueOnce({docs:Array(101).fill({})})
  await expect(readRanking('a','spa',controller().signal)).rejects.toThrow()
  await expect(readRanking('a','spa',controller().signal)).rejects.toThrow()
  expect(get).toHaveBeenCalledTimes(1)
  get.mockResolvedValueOnce({docs:Array.from({length:6},(_,i)=>({id:String(i),data:()=>({})}))})
    .mockResolvedValueOnce({docs:Array(1201).fill({})})
  await expect(readRanking('a','spa',controller().signal,true)).rejects.toThrow()
  expect(get).toHaveBeenCalledTimes(3)
  await expect(readRanking('a','spa',controller().signal)).rejects.toThrow()
  expect(get).toHaveBeenCalledTimes(3)
  expect(read).not.toHaveBeenCalled()
})

it('reuses a circuit after switching tracks and expires it after two minutes', async () => {
  const clock = vi.spyOn(Date,'now').mockReturnValue(0)
  try {
    const signal = controller().signal
    await readRanking('a','spa',signal)
    await readRanking('a','monza',signal)
    clock.mockReturnValue(119999)
    expect((await readRanking('a','spa',signal)).rows).toHaveLength(1)
    expect(get).toHaveBeenCalledTimes(4)
    clock.mockReturnValue(120000)
    await readRanking('a','spa',signal)
    expect(get).toHaveBeenCalledTimes(6)
  } finally { clock.mockRestore() }
})
it('shares pending reads but cancellation only detaches one viewer of the same race', async () => {
  const a = controller()
  const one = readRanking('a','spa',a.signal)
  const two = readRanking('a','spa',controller().signal)
  a.abort()
  expect((await one).rows).toEqual([])
  expect((await two).rows).toHaveLength(1)
  expect(get).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenCalledTimes(1)
})
it('discards late data after a change of account', async () => {
  const signal = controller().signal
  const one = readRanking('a','spa',signal)
  const two = readRanking('b','spa',signal)
  expect((await one).rows).toEqual([])
  expect((await two).rows).toHaveLength(2)
  expect((await readRanking('b','spa',signal)).rows).toHaveLength(2)
  expect(get).toHaveBeenCalledTimes(4)
})

it('shares a forced refresh with an active read and stops work after all readers leave', async () => {
  const signal = controller().signal
  const pair = await Promise.all([readRanking('a','spa',signal), readRanking('a','spa',signal,true)])
  expect(pair.map(result=>result.rows.length)).toEqual([1,1])
  expect(get).toHaveBeenCalledTimes(2)
  const c = controller()
  const pending = readRanking('a','monza',c.signal)
  c.abort()
  expect((await pending).rows).toEqual([])
  expect(get).toHaveBeenCalledTimes(3)
})
it('evicts the oldest of six circuits and expires partial snapshots after 30 seconds', async () => {
  const clock = vi.spyOn(Date,'now').mockReturnValue(0)
  try {
    const signal = controller().signal
    read.mockRejectedValueOnce(Error('missing'))
    expect((await readRanking('a','spa',signal)).incomplete).toBe(true)
    clock.mockReturnValue(29999)
    await readRanking('a','spa',signal)
    expect(get).toHaveBeenCalledTimes(2)
    clock.mockReturnValue(30000)
    expect((await readRanking('a','spa',signal)).incomplete).toBe(false)
    for (const track of ['monza','imola','donington','zolder','misano','spa']) await readRanking('a',track,signal)
    expect(get).toHaveBeenCalledTimes(16)
  } finally { clock.mockRestore() }
})
it.each(['Gino Admin', 'GinoAdmin'])('skips only the reserved admin nickname %s before issuing driver queries', async nickname => {
  get.mockResolvedValueOnce({docs:[{id:'admin',data:()=>({nickname})},{id:'other',data:()=>({nickname:'Gino'})}]})
  const result = await readRanking('a','spa',controller().signal)
  expect(result.rows.map(row=>row.uid).sort()).toEqual(['a','other'])
  expect(get).toHaveBeenCalledTimes(3)
})

it('discards late chunks when a different viewer has started loading', async () => {
  let finish!: (data: unknown) => void
  read.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const first = readRanking('a','spa',controller().signal)
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  const second = readRanking('b','spa',controller().signal)
  finish({raw:{}})
  expect(await first).toEqual({rows:[], incomplete:true})
  expect((await second).rows).toHaveLength(2)
  expect(read).toHaveBeenCalledTimes(3)
})

it('reads one projected circuit without raw queries and invalidates after sync', async () => {
  vi.stubEnv('VITE_ACC_RANKING_PROJECTION','1')
  try {
    const row = {uid:'a', name:'A', ms:97000, grip:'Fast', dry:true, car:'bmw_m4_gt3', type:2}
    get.mockResolvedValue({docs:[{data:()=>({version:1,game:'acc',track:'spa',rows:[row]})}]})
    const signal = controller().signal
    expect((await readRanking('a','spa',signal)).rows).toEqual([row])
    await readRanking('a','spa',signal)
    expect(get).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
    const { markRankingChanged } = await import('~/services/telemetry/rankingRevision')
    markRankingChanged('a')
    await readRanking('a','spa',signal)
    expect(get).toHaveBeenCalledTimes(2)
    await expect(readRanking('a','spa',signal,false,'evo')).rejects.toThrow()
    expect(get).toHaveBeenCalledTimes(2)
    get.mockResolvedValue({docs:[{data:()=>({version:1,game:'evo',track:'spa',rows:[row]})}]})
    await expect(readRanking('a','spa',signal,true)).rejects.toThrow()
    get.mockResolvedValue({docs:[{data:()=>({version:3})}]})
    await expect(readRanking('a','imola',signal)).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
  } finally { vi.unstubAllEnvs() }
})

it('coalesces repeated sync notices and bounds the retry for slow projections', async () => {
  const { scheduleRankingUpdate, rankingRevision } = await import('~/services/telemetry/rankingRevision')
  vi.useFakeTimers()
  try {
    vi.stubEnv('VITE_ACC_RANKING_PROJECTION','1')
    const before = rankingRevision.value
    scheduleRankingUpdate('a')
    vi.advanceTimersByTime(1000)
    scheduleRankingUpdate('b')
    vi.advanceTimersByTime(5000)
    expect(rankingRevision.value).toBe(before)
    vi.advanceTimersByTime(1000)
    expect(rankingRevision.value.uid).toBe('b')
    const initial = rankingRevision.value
    vi.advanceTimersByTime(19000)
    expect(rankingRevision.value).not.toBe(initial)
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers(); vi.unstubAllEnvs() }
})
