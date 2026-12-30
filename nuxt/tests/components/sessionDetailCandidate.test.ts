// @vitest-environment jsdom
import {it,expect,vi} from 'vitest'
import {ref,onBeforeUnmount} from 'vue'
import {shallowMount} from '@vue/test-utils'
import Page from '~/components/pages/SessionDetailPage.vue'

const fetchSessionFull=vi.fn(async()=>null)
vi.mock('~/composables/useTelemetryGateway',()=>({useTelemetryGateway:()=>({fetchSessionFull})}))
vi.mock('~/composables/usePilotContext',()=>({usePilotContext:()=>ref('me')}))
vi.mock('~/composables/useFirebaseAuth',()=>({useFirebaseAuth:()=>({currentUser:ref({uid:'me'}),cloudSessionReady:ref(false)})}))
vi.mock('~/composables/usePublicPath',()=>({usePublicPath:()=>({getPublicPath:(s:string)=>s})}))
vi.mock('~/composables/useHeaderBack',()=>({useHeaderBack:()=>ref(false)}))
vi.mock('~/composables/usePhoneLayout',()=>({useTouchLayout:()=>ref(false)}))

it('loads a selected candidate only with a primary session and a signed-in owner',async()=>{
  vi.stubGlobal('onBeforeUnmount',onBeforeUnmount)
  vi.stubGlobal('useRoute',()=>({query:{}}))
  const page=shallowMount(Page,{props:{sessionId:'local'},global:{stubs:{LayoutPageContainer:true,UiSessionPickerModal:true}}})
  try {
    const vm=page.vm as unknown as {fullSession:unknown,loadCandidate:(s:string)=>Promise<unknown>}
    const board=page.vm as unknown as {advanced:boolean,boardUsesRemote:boolean}
    expect(board.boardUsesRemote).toBe(true)
    board.boardUsesRemote=false
    board.advanced=true
    await page.setProps({sessionId:'second'})
    expect(board.boardUsesRemote).toBe(true)
    expect(board.advanced).toBe(false)
    vm.fullSession=null
    await vm.loadCandidate('other')
    expect(fetchSessionFull).not.toHaveBeenCalledWith('other','me')
    vm.fullSession={session_info:{track:'monza',car:'Ferrari 296 GT3'},laps:[]}
    const loading=vm.loadCandidate('other')
    vm.fullSession=null
    await loading
    expect(fetchSessionFull).toHaveBeenCalledWith('other','me')
  } finally {page.unmount();vi.unstubAllGlobals()}
})
