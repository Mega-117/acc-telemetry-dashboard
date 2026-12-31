// @vitest-environment jsdom
import { mount,flushPromises } from '@vue/test-utils'
import { ref } from 'vue'
import { expect,it,vi } from 'vitest'
import Ranking from '~/components/overview/AccRanking.vue'
const mocks = vi.hoisted(()=>({listen:vi.fn(),read:vi.fn()}))
vi.mock('~/config/firebase',()=>({db:{}}))
vi.mock('~/repositories/sparkRankingRepository',()=>({listenRanking:mocks.listen}))
vi.mock('~/repositories/accRankingRepository',()=>({readRanking:mocks.read,clearRanking:vi.fn(),RankingCapacityError:Error}))
vi.mock('~/composables/useFirebaseAuth',()=>({useFirebaseAuth:()=>({currentUser:ref({uid:'qa'}),cloudSessionReady:ref(true)})}))
it.each([true,false])('streams one board while visible, preview=%s',async preview=>{
  vi.stubEnv('VITE_ACC_RANKING_SPARK','1')
  vi.clearAllMocks()
  const hidden = vi.spyOn(document,'hidden','get').mockReturnValue(false)
  const w = mount(Ranking,{props:{preview,initialTrack:'spa',initialCategory:'GT4'}})
  try {
    await vi.waitFor(()=>expect(mocks.listen).toHaveBeenCalledTimes(1))
    const [,track,cat,signal,next]=mocks.listen.mock.calls[0]!
    expect([track,cat]).toEqual(['spa','GT4'])
    next([{uid:'qa',car:'bmw_m4_gt4',name:'Pilot QA',ms:140000,dry:true,grip:'Fast',type:2}],false)
    await flushPromises()
    expect(w.text()).toContain('Pilot QA')
    hidden.mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(signal.aborted).toBe(true)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(()=>expect(mocks.listen).toHaveBeenCalledTimes(2))
    mocks.listen.mock.calls[1]![5](new Error('offline'))
    await flushPromises()
    expect(mocks.read).not.toHaveBeenCalled()
  } finally {w.unmount();hidden.mockRestore();vi.unstubAllEnvs()}
  expect(mocks.listen.mock.calls[1]![3].aborted).toBe(true)
})
