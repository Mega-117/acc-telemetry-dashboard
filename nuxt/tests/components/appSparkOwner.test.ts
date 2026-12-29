// @vitest-environment jsdom
import { defineComponent, nextTick, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { expect,it,vi } from 'vitest'
import App from '~/app.vue'

// Run the actual setup through cloud owner registration. Leave the unrelated dashboard bootstrap out.
const enabled=ref(false)
const user=ref({uid:'a'})
const start=vi.fn()
const ready=Error('end of cloud owner setup')
vi.mock('~/config/firebase',()=>({db:{}}))
vi.mock('~/repositories/sparkRankingRepository',()=>({startWorker:(...args:unknown[])=>start(...args)}))
vi.mock('~/composables/usePrimaryCloudOwner',()=>({usePrimaryCloudOwner:()=>({jobsEnabled:enabled,registerOwnerDrainer:vi.fn()})}))
vi.mock('~/composables/useFirebaseAuth',()=>({useFirebaseAuth:()=>({currentUser:user,cloudSessionReady:ref(true),canEnterApp:ref(false)})}))
vi.mock('~/composables/useConfirmedLogout',()=>({useConfirmedLogout:()=>{throw ready}}))
vi.mock('~/composables/useGameContext',()=>({useGameContext:()=>({consultedGame:ref('acc')})}))
vi.mock('~/composables/usePresentationVisibility',()=>({useWindowPresentationVisibility:()=>ref(true)}))
vi.mock('~/composables/useWheelInputBridge',()=>({useWheelInputBridge:()=>({stop:vi.fn()})}))
vi.mock('~/composables/usePitwallStore',()=>({providePitwallStore:vi.fn()}))
vi.mock('~/composables/usePitwallDriverPresence',()=>({usePitwallDriverPresence:()=>({})}))
vi.mock('~/composables/useTelemetryGateway',()=>({useTelemetryGateway:()=>({})}))
vi.mock('~/composables/useActivityFeed',()=>({useActivityFeed:()=>({})}))
vi.mock('~/composables/useKokoroVoiceLabLifecycle',()=>({useKokoroVoiceLabLifecycle:()=>({resumePendingLeaveIfNeeded:vi.fn()})}))
vi.mock('~/composables/useClientDiagnostics',()=>({useClientDiagnostics:()=>({})}))
vi.mock('~/composables/useOwnerDataMaintenance',()=>({useOwnerDataMaintenance:()=>({})}))
vi.mock('~/composables/useOwnerCacheLifecycle',()=>({useOwnerCacheLifecycle:()=>({})}))
vi.mock('~/composables/usePitwallLiveStore',()=>({usePitwallLiveStore:()=>({})}))
vi.mock('~/composables/useControlKFriendRequests',()=>({useControlKFriendRequests:()=>({})}))
vi.mock('~/repositories/raceCalendarRepository',()=>({}))
vi.mock('~/services/auth/overviewEntryPreparation',()=>({}))
vi.mock('~/services/auth/localIdentityBridge',()=>({}))
it('starts the Spark worker only under the active primary lease and aborts it at handover',async()=>{
  vi.stubEnv('VITE_ACC_RANKING_SPARK','1')
  vi.stubGlobal('useRoute',()=>({path:'/',query:{}}))
  vi.stubGlobal('useRouter',()=>({}))
  vi.stubGlobal('useRuntimeConfig',()=>({app:{baseURL:'/'}}))
  vi.stubGlobal('useHead',vi.fn())
  const w=mount(defineComponent({
    setup(){
      const root=App as unknown as {setup:(props:object,ctx:object)=>void}
      expect(()=>root.setup({},{expose:vi.fn()})).toThrow(ready)
      return ()=>null
    },
  }))
  try {
    expect(start).not.toHaveBeenCalled()
    enabled.value=true
    await vi.waitFor(()=>expect(start).toHaveBeenCalledTimes(1))
    expect(start.mock.calls[0]![1]).toBe('a')
    enabled.value=false
    await nextTick()
    expect(start.mock.calls[0]![2].aborted).toBe(true)
  } finally {w.unmount();vi.unstubAllEnvs();vi.unstubAllGlobals()}
})
