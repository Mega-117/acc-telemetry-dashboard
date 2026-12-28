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
  get.mockResolvedValueOnce({docs:[]}).mockResolvedValueOnce({docs:Array(1201).fill({})})
  await expect(readRanking('a','spa',controller().signal)).rejects.toThrow()
  expect(read).not.toHaveBeenCalled()
})
