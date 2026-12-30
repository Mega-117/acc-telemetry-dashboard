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


function setup(pit=false,enableStrategy=false){
  const sizes=[30,5,15,20,4]
  const model={...demo,stints:sizes.map((laps,i)=>({number:i+1,type:i===4?'Q':'R',fuelStart:100,laps})),
    lapsData:Object.fromEntries(sizes.map((n,i)=>[i+1,Array.from({length:n},(_,j)=>({lap:j+1,pit:pit&&i===0&&j===0,valid:j!==3||i!==0,time:'1:40.00'+i,lap_time_ms:100000+i,sector_times_ms:[30000,30000,40000+i],fuel:90}))]))} as unknown as SessionDisplayModel
  const page=mount(StintBoard,{props:{enableStrategy,model,other:model,number:1,history:{},car:'Ferrari',trackId:'monza',game:'acc',sessionId:'s',load:async()=>({...model,id:"other",car:"Lamborghini"}),canOpen:()=>false},
    global:{stubs:{UiSessionPickerModal:{name:'UiSessionPickerModal',props:['isOpen'],template:'<div v-if="isOpen"><slot/></div>'}}}})
  return {page,click:(x:string)=>page.get('[data-op="'+x+'"]').trigger('click')}
}
describe('Sessione V6',()=>{
  it('confronta in un clic, sostituisce B e torna ad A anche dopo Inverti',async()=>{
    const {page,click}=setup()
    const pressed=(i:number,n:number)=>page.get('[data-op="set-'+i+'-'+n+'"]').attributes('aria-pressed')
    expect(pressed(0,1)).toBe('true')
    expect(page.get('[data-op="set-1-1"]').attributes('disabled')).toBeDefined()
    expect(page.find('[data-op="start"]').exists()).toBe(false)
    await click('set-1-2')
    expect(pressed(1,2)).toBe('true')
    expect(page.find('.chooser').exists()).toBe(false)
    expect(page.find('[data-op^="add-"]').exists()).toBe(false)
    await click('set-1-3')
    expect(pressed(1,3)).toBe('true')
    expect(pressed(1,2)).toBe('false')
    await click('swap')
    expect(pressed(0,3)).toBe('true')
    await click('set-1-1')
    expect(page.emitted('select')?.at(-1)).toEqual([3])
    expect(page.find('.pair').exists()).toBe(false)
    page.unmount()
  })
  it('mostra delta e settori registrati anche per PIT e invalidi senza assegnare il best',async()=>{
    const {page}=setup(true)
    const model=structuredClone(demo)
    model.lapsData[1]=[
      {...demo.lapsData[1]![0]!,time:'1:40.000',lap_time_ms:100000,valid:true},
      {...demo.lapsData[1]![0]!,lap:2,time:'1:39.000',lap_time_ms:99000,valid:false},
      {...demo.lapsData[1]![0]!,lap:3,time:'2:00.000',lap_time_ms:120000,pit:true,sector_times_ms:[31000,32000,57000]},
      {...demo.lapsData[1]![0]!,lap:4,time:'1:20.000',lap_time_ms:80000,valid:false,completeness:'partial',sectorsReliable:false},
    ]
    await page.setProps({model})
    const rows=page.findAll('.lap-row')
    expect(rows.map(r=>r.findAll('td')[2]?.text())).toEqual(['—','-1.000','+20.000','—'])
    expect(rows[2]!.findAll('td').slice(3,6).map(c=>c.text())).toEqual(['31.000','32.000','57.000'])
    expect(rows[3]!.findAll('td')[3]!.text()).toBe('—')
    expect(page.get('.result small').text()).not.toMatch(/G\d/)
    expect(page.get('.laps footer').text()).not.toMatch(/Righe|Rows/)
    page.unmount()
  })
  it('calcola il delta fra invalidi completi, esclude pit, parziali e settori inaffidabili',async()=>{
    const {page,click}=setup(true)
    const model=page.props('model')
    const rows=model.lapsData[2]!
    rows[3]={...rows[3]!,valid:false,sectorsReliable:false}
    rows[2]={...rows[2]!,valid:false,completeness:'partial',validity:'invalid'}
    await click('set-1-2')
    const laps=page.findAll('.lap-row')
    expect(laps[0]!.get('.diff').text()).toBe('—')
    expect(laps[2]!.get('.diff').text()).toBe('—')
    expect(laps[3]!.get('.diff').text()).toBe('-0.001')
    expect(laps[3]!.findAll('td')[6]!.text()).toBe('—')
    page.unmount()
  })
  it('conserva 30 giri contro 5 e inverte anche il grafico',async()=>{
    const {page,click}=setup()
    await click('set-1-2')
    expect(page.findAll('.lap-row')).toHaveLength(30)
    expect(page.get('.diff').text()).toBe('-0.001')
    const invalid=page.findAll('.lap-row')[3]!
    expect(invalid.get('.diff').text()).toBe('-0.001')
    expect(invalid.findAll('td')[6]!.text()).toBe('-0.001')
    expect(invalid.get('.loss small').text()).toBe('×')
    await click('swap')
    expect(page.findAll('.lap-row')).toHaveLength(30)
    expect(page.getComponent({name:'Line'}).props('data').labels).toHaveLength(30)
    expect(page.get('.diff').text()).toBe('+0.001')
    expect(page.getComponent({name:'Line'}).props('data').datasets.map((s:{data:unknown[]})=>s.data.length)).toEqual([5,30])
    page.unmount()
  })
  it('unisce stint consecutivi, confronta il passo o il totale e riprende dopo il singolo',async()=>{
    const {page,click}=setup(false,true)
    await click('set-1-3')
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
    await click('add-0-1');await click('set-1-5');await click('set-1-3');await click('add-1-4')
    expect(page.get('.result').text()).toContain('Totale in pista')
    page.unmount()
  })
  it('assegna B al giro valido più veloce e ignora i giri invalidi',async()=>{
    const {page,click}=setup()
    const other=JSON.parse(JSON.stringify(demo))
    other.id='other'
    other.lapsData[1][0].valid=false
    await page.setProps({load:async()=>other})
    const open=async()=>{
      await page.get('.external').trigger('click')
      page.getComponent({name:'UiSessionPickerModal'}).vm.$emit('select','other')
      await flushPromises()
    }
    await open()
    expect(page.get('[data-op="remote-2"]').attributes('aria-pressed')).toBe('true')
    await click('swap')
    await click('remote-3')
    expect(page.get('.pair .identity').text()).toContain('03')
    await click('close')
    expect(page.find('.remote-rail').exists()).toBe(false)
    for(const n of [2,3])other.lapsData[n][0].valid=false
    await open()
    expect(page.get('[data-op="remote-1"]').attributes('aria-pressed')).toBe('true')
    expect(page.get('.summary').text()).toContain('Mancano giri validi')
    page.unmount()
  })
  it('sospende e ripristina il riferimento remoto passando al confronto locale',async()=>{
    const {page,click}=setup()
    await page.get('.external').trigger('click')
    page.getComponent({name:'UiSessionPickerModal'}).vm.$emit('select','other')
    await flushPromises()
    expect(page.get('[data-op="remote-1"]').attributes('aria-pressed')).toBe('true')
    await click('remote-3')
    expect(page.get('[data-op="remote-3"]').attributes('aria-pressed')).toBe('true')
    expect(page.findAll('.pair .identity')[1]!.text()).toContain('03')
    expect(page.emitted('commit')?.at(-1)).toEqual(['other'])
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([true])
    await click('set-1-2')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([false])
    expect(page.find('[data-op=undo]').exists()).toBe(false)
    await page.get('.stints h3 .external').trigger('click')
    page.getComponent({name:'UiSessionPickerModal'}).vm.$emit('select','other')
    await flushPromises()
    expect(page.get('[data-op="remote-1"]').attributes('aria-pressed')).toBe('true')
    await click('remote-3')
    expect(page.get('[data-op="remote-3"]').attributes('aria-pressed')).toBe('true')
    expect(page.findAll('.pair .identity')[1]!.text()).toContain('03')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([true])
    await click('swap')
    await click('view-2')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([false])
    await click('resume')
    expect(page.emitted('remoteActive')?.at(-1)).toEqual([true])
    page.unmount()
  })
  it('una qualifica non produce una media o un verdetto di durata',async()=>{
    const {page,click}=setup(false,true)
    await click('set-1-3');await click('add-0-2');await click('set-1-5')
    expect(page.get('.result').text()).toContain('Miglior giro valido')
    expect(page.get('.total').text()).toContain('Best')
    page.unmount()
  })
  it('con un giro box esclude il verdetto sul totale anche a pari distanza',async()=>{
    const {page,click}=setup(true,true)
    await click('set-1-3');await click('add-0-2');await click('add-1-4')
    expect(page.get('.result').text()).toContain('Passo medio')
    expect(page.get('.total').text()).not.toContain('58:20')
    page.unmount()
  })
})
