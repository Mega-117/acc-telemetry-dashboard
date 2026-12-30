// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest'
import {flushPromises,mount} from '@vue/test-utils'

vi.mock('vue-chartjs',()=>({Line:{name:'Line',props:['data'],template:'<div/>'}}))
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


function setup(pit=false){
  const sizes=[30,5,15,20,4]
  const model={...demo,stints:sizes.map((laps,i)=>({number:i+1,type:i===4?'Q':'R',fuelStart:100,laps})),
    lapsData:Object.fromEntries(sizes.map((n,i)=>[i+1,Array.from({length:n},(_,j)=>({lap:j+1,pit:pit&&i===0&&j===0,valid:j!==3||i!==0,time:'1:40.00'+i,lap_time_ms:100000+i,sector_times_ms:[30000,30000,40000+i],fuel:90}))]))} as unknown as SessionDisplayModel
  const page=mount(StintBoard,{props:{model,other:model,number:1,history:{},car:'Ferrari',trackId:'monza',game:'acc',sessionId:'s',load:async()=>({...model,id:"other",car:"Lamborghini"}),canOpen:()=>false},
    global:{stubs:{UiSessionPickerModal:{name:'UiSessionPickerModal',props:['isOpen'],template:'<div v-if="isOpen"><slot/></div>'}}}})
  return {page,click:(x:string)=>page.get('[data-op="'+x+'"]').trigger('click')}
}
describe('Sessione V6',()=>{
  it('conserva 30 giri contro 5 e inverte anche il grafico',async()=>{
    const {page,click}=setup()
    await click('start');await click('pick-2')
    expect(page.findAll('.lap-row')).toHaveLength(30)
    expect(page.get('.diff').text()).toBe('-0.001')
    expect(page.findAll('.lap-row')[3]!.get('.diff').text()).toBe('—')
    await click('swap')
    expect(page.findAll('.lap-row')).toHaveLength(30)
    expect(page.getComponent({name:'Line'}).props('data').labels).toHaveLength(30)
    expect(page.get('.diff').text()).toBe('+0.001')
    expect(page.getComponent({name:'Line'}).props('data').datasets.map((s:{data:unknown[]})=>s.data.length)).toEqual([5,30])
    page.unmount()
  })
  it('unisce stint consecutivi, confronta il passo o il totale e riprende dopo il singolo',async()=>{
    const {page,click}=setup()
    await click('start');await click('pick-3')
    expect(page.find('[data-op="add-0-4"]').exists()).toBe(false)
    expect(page.find('[data-op="add-1-5"]').exists()).toBe(false)
    await click('add-0-2')
    expect(page.get('.result').text()).toContain('Passo medio')
    await click('add-1-4')
    expect(page.get('.result').text()).toContain('Totale in pista')
    expect(page.get('.total').text()).toContain('-0.085')
    expect(page.get('.result').text()).toContain('inclusi giri non validi')
    expect(page.get('.total').text()).toContain('58:20.005')
    expect(page.get('.total').text()).toContain('58:20.090')
    await click('laps');expect(page.findAll('.lap-row')).toHaveLength(35)
    page.get('.scroll').element.scrollTop=180
    await click('view-2');await page.setProps({number:2});expect(page.find('.pair').exists()).toBe(false)
    await click('resume');expect(page.findAll('.lap-row')).toHaveLength(35)
    expect(page.get('.scroll').element.scrollTop).toBe(180)
    await click('remove-0-1');expect(page.get('.result').text()).toContain('Passo medio')
    await click('add-0-1');await click('set-1-5');await click('undo')
    expect(page.get('.result').text()).toContain('Totale in pista')
    page.unmount()
  })
  it('sospende e ripristina il riferimento remoto passando al confronto locale',async()=>{
    const {page,click}=setup()
    await page.get('.external').trigger('click')
    page.getComponent({name:'UiSessionPickerModal'}).vm.$emit('select','other')
    await flushPromises()
    await page.get('.option.session-row').trigger('click')
    expect(page.emitted('commit')?.at(-1)).toEqual(['other'])
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([true])
    await click('set-1-2')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([false])
    await click('undo')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([true])
    await click('swap')
    await click('view-2')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([false])
    await click('resume')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([true])
    page.unmount()
  })
  it('una qualifica non produce una media o un verdetto di durata',async()=>{
    const {page,click}=setup()
    await click('start');await click('pick-3');await click('add-0-2');await click('set-1-5')
    expect(page.get('.result').text()).toContain('Miglior giro valido')
    expect(page.get('.total').text()).toContain('Best')
    page.unmount()
  })
  it('con un giro box esclude il verdetto sul totale anche a pari distanza',async()=>{
    const {page,click}=setup(true)
    await click('start');await click('pick-3');await click('add-0-2');await click('add-1-4')
    expect(page.get('.result').text()).toContain('Passo medio')
    expect(page.get('.total').text()).not.toContain('58:20')
    page.unmount()
  })
})
