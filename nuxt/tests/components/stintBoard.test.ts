// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest'
import {flushPromises,mount} from '@vue/test-utils'
import StintPlot from '~/components/session-detail/StintPlot.vue'
vi.mock('vue-chartjs',()=>({Line:{name:'Line',props:['data','plugins'],template:'<div/>'}}))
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
  it('traccia due serie distinte e interrompe la linea sui giri esclusi',async()=>{
    const side={rows:[{lap:4,lap_time_ms:90000},{lap:5,lap_time_ms:91000}],clean:[true,false],count:2,model:demo,stint:demo.stints[0]}
    const plot=mount(StintPlot,{props:{it:true,sides:[side,{...side,stint:{...side.stint,fuelStart:undefined},clean:[false,true]}] as unknown as import('~/services/session-detail/stintReview').Reviewed[]}})
    const band=plot.getComponent({name:'Line'}).props('plugins')[0]
    const ctx={save:vi.fn(),restore:vi.fn(),fillText:vi.fn(),measureText:()=>({width:16}),
      beginPath:vi.fn(),rect:vi.fn(),clip:vi.fn(),stroke:vi.fn(),setLineDash:vi.fn(),moveTo:vi.fn(),lineTo:vi.fn()}
    const chartArea={left:0,top:0,width:300,height:100,right:300,bottom:100}
    band.beforeDatasetsDraw({ctx,scales:{},chartArea})
    expect(ctx.save).not.toHaveBeenCalled()
    const draw=()=>band.beforeDatasetsDraw({ctx,scales:{x:{getPixelForValue:(n:number)=>n*80}},chartArea})
    await plot.setProps({cuts:[1,1]})
    draw()
    expect(ctx.fillText).toHaveBeenLastCalledWith('B2',43,25)
    await plot.setProps({cuts:[1,2]})
    draw()
    expect(ctx.fillText).toHaveBeenLastCalledWith('B2',123,12)
    const data=plot.getComponent({name:'Line'}).props('data')
    expect(plot.text()).not.toContain('NaN')
    expect(plot.get('[aria-label="Ingrandisci"]').exists()).toBe(true)
    expect(data.labels).toEqual(['G1','G2'])
    expect(data.datasets.map((s:{data:unknown})=>s.data)).toEqual([[90000,null],[null,91000]])
    expect(data.datasets[0].borderColor).not.toBe(data.datasets[1].borderColor)
    await plot.setProps({sides:[{...side,ref:100000,target:100600}] as unknown as import('~/services/session-detail/stintReview').Reviewed[]})
    const single=plot.getComponent({name:'Line'}).props('data')
    expect(single.datasets[2].data).toEqual([100600,100600])
    await plot.setProps({sides:[{...side,rows:[side.rows[0],{...side.rows[1],valid:false}]}] as unknown as import('~/services/session-detail/stintReview').Reviewed[]})
    const marked=plot.getComponent({name:'Line'}).props('data').datasets[0]
    expect(marked.data).toEqual([90000,91000])
    expect(marked.pointBackgroundColor[1]).toBe('#ff304d')
    const partial={...side.rows[1],valid:false,completeness:'partial',validity:'invalid'}
    await plot.setProps({sides:[{...side,clean:[false,false],rows:[partial,{...partial,completeness:'complete',validity:'unknown'}]}] as unknown as import('~/services/session-detail/stintReview').Reviewed[]})
    expect(plot.getComponent({name:'Line'}).props('data').datasets[0].data).toEqual([null,null])
    expect(plot.find('.invalid-key').exists()).toBe(false)
    plot.unmount()
  })
  it('tiene A dopo inversione, annullamento e nuova scelta e ripristina lo stint iniziale',async()=>{
    const page=mount(StintBoard,{props:{
      model:demo,other:demo,number:1,history:{},car:'ferrari_296_gt3',trackId:'donington',game:'acc',sessionId:'s',
      load:async()=>null,canOpen:()=>true
    },global:{stubs:{StintPlot:true,UiSessionPickerModal:{name:'UiSessionPickerModal',props:['isOpen'],template:'<div v-if="isOpen"><button id="cancel" @click="$emit(\'close\')"/><slot/></div>'}}}})
    const click=async(q:string,i=0)=>page.findAll(q)[i]!.trigger('click')
    await click('.stints .external')
    page.getComponent({name:'UiSessionPickerModal'}).vm.$emit('select','other')
    await flushPromises()
    expect(page.text()).not.toContain('Caricamento…')
    expect(page.get('[role=alert]').text()).toContain('non disponibile')
    await click('.chooser .actions button')
    await click('.option.session-row')
    expect(page.get('.diff').text()).toBe('-0.001')
    expect(page.get('.stints [data-side="A"]').text()).toContain('01')
    expect(page.get('.stints [data-side="B"]').text()).toContain('02')
    expect(page.findAll('.conditions tbody tr')).toHaveLength(1)
    expect(page.findAll('aside th').map(cell=>cell.text())).toEqual(['','A','B'])
    expect(page.find('.help').exists()).toBe(false)
    await click('.avg-info')
    expect(page.get('.help').text()).toContain('5 giri puliti')
    await click('.pair button',1)
    expect(page.get('.diff').text()).toBe('+0.001')
    expect(page.find('.help').exists()).toBe(false)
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
