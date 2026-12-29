// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest'
import {mount} from '@vue/test-utils'
import StintBoard from '~/components/session-detail/StintBoard.vue'
import {setLocale} from '~/i18n'
import type {SessionDisplayModel} from '~/types/sessionDisplayModel'
vi.mock('~/composables/usePublicPath',()=>({usePublicPath:()=>({getPublicPath:(src:string)=>src})}))
setLocale('it')
const demo = {
  id:'s',car:'Ferrari 296 GT3',track:'Donington',
  stints:[1,2,3].map(number=>({number,type:'R',fuelStart:100-number*10,laps:1})),
  lapsData:Object.fromEntries([1,2,3].map(n=>[n,[{lap:1,valid:true,time:'1:40.00'+n,lap_time_ms:100000+n,fuel:90}]]))
} as unknown as SessionDisplayModel

describe('Affianca stint',()=>{
  it('tiene A dopo inversione, annullamento e nuova scelta e ripristina lo stint iniziale',async()=>{
    const page=mount(StintBoard,{props:{
      model:demo,other:demo,number:1,history:{},car:'ferrari_296_gt3',trackId:'donington',game:'acc',sessionId:'s',
      load:async()=>null,canOpen:()=>true
    },global:{stubs:{StintPlot:true,UiSessionPickerModal:{props:['isOpen'],template:'<div v-if="isOpen"><button id="cancel" @click="$emit(\'close\')"/><slot/></div>'}}}})
    const click=async(q:string,i=0)=>page.findAll(q)[i]!.trigger('click')
    await click('.stints .action')
    await click('.option.session-row')
    expect(page.get('.diff').text()).toBe('+0.001')
    await click('.pair button',1)
    expect(page.get('.diff').text()).toBe('-0.001')
    await click('.pair button')
    await click('#cancel')
    expect(page.get('.identity').text()).toContain('02')
    await click('.pair button')
    await click('.option.session-row',1)
    expect(page.get('.identity').text()).toContain('02')
    expect(page.findAll('.identity')[1]!.text()).toContain('03')
    await click('.pair button',2)
    expect(page.get('.stint-row[aria-pressed=true]').text()).toContain('01')
    page.unmount()
  })
})
