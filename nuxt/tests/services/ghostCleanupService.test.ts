// @vitest-environment jsdom
import { expect,it,vi,afterEach } from 'vitest'
import { cleanupZeroLapSessions } from '~/services/sync/ghostCleanupService'
import { mount } from '@vue/test-utils'
import Page from '~/pages/dev-cleanup.vue'
const ops=vi.hoisted(()=>({remove:vi.fn(),legacy:vi.fn()}))
vi.mock('~/repositories/sparkRankingRepository',()=>({deleteSession:ops.remove}))
vi.mock('~/config/firebase',()=>({db:{}}))
vi.mock('~/composables/useFirebaseAuth',()=>({useFirebaseAuth:()=>({currentUser:{value:null}})}))
vi.mock('~/composables/useFirebaseTracker',()=>({trackedDeleteDoc:ops.legacy,trackedGetDocs:async()=>({docs:[]}),trackedSetDoc:vi.fn()}))
vi.mock('firebase/firestore',()=>({collection:(_db:unknown,path:string)=>path,doc:(_db:unknown,path:string)=>path,query:vi.fn()}))
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks();localStorage.clear()})
it.each(['1','sync',''])('deletes ghost sessions with the selected ranking mode %s',async mode=>{
  vi.stubEnv('VITE_ACC_RANKING_SPARK',mode)
  const getDocsFn=async(path:string)=>({docs:path.endsWith('rawChunks')?[]:[{id:'one',data:()=>({summary:{laps:0}})}]})
  expect(await cleanupZeroLapSessions({uid:'qa',db:{},getDocsFn,deleteDocFn:ops.legacy})).toBe(1)
  expect(ops.remove).toHaveBeenCalledTimes(mode?1:0)
  expect(ops.legacy).toHaveBeenCalledTimes(mode?0:1)
})
it('removes the ranking when the cleanup page deletes a session',async()=>{
  vi.stubEnv('VITE_ACC_RANKING_SPARK','1')
  vi.stubGlobal('definePageMeta',vi.fn())
  const w=mount(Page)
  try {
    await (w.vm as unknown as {deleteSessionEverywhere:(uid:string,id:string)=>Promise<void>}).deleteSessionEverywhere('qa','one')
    expect(ops.remove).toHaveBeenCalledWith({},'qa','one')
    expect(ops.legacy).not.toHaveBeenCalled()
  } finally {w.unmount()}
})
