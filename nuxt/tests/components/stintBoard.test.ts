// @vitest-environment jsdom
import {describe,it,expect,vi} from 'vitest'
import {flushPromises,mount} from '@vue/test-utils'
import StintPlot from '~/components/session-detail/StintPlot.vue'
vi.mock('vue-chartjs',()=>({Line:{name:'Line',props:['data','plugins','options'],template:'<div/>'}}))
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
  it('espande solo il giro richiesto, separa la telemetria e confronta solo settori disponibili',async()=>{
    const lap=demo.lapsData[1]![0]!
    const model={...demo,lapsData:{...demo.lapsData,
      1:[{...lap,sector_times_ms:[30000,32000,38001] as [number,number,number]}, {...lap,lap:2}],
      2:[{...lap,fuel:74,sector_times_ms:[30100,32000,37901] as [number,number,number]}]}}
    const page=mount(StintBoard,{props:{
      model,other:demo,number:1,history:{},car:'ferrari_296_gt3',trackId:'donington',game:'acc',sessionId:'s',
      load:async()=>null,canOpen:()=>true
    },global:{stubs:{StintPlot:true,UiSessionPickerModal:true}}})
    await page.get('[data-op="set-1-2"]').trigger('click')
    const row=page.get('[data-lap="1"]')
    await row.get('.plain').trigger('click')
    expect(page.emitted('open')).toHaveLength(1)
    expect(page.find('.detail').exists()).toBe(false)
    await row.get('.diff').trigger('click')
    expect(row.get('[aria-expanded]').attributes('aria-expanded')).toBe('true')
    expect(page.get('.detail').text()).toContain('74.0 L')
    expect(page.findAll('.detail tr:not(.sector-difference) .gain').map(c=>c.text())).toEqual(['30.000','37.901'])
    expect(page.get('.sector-difference .gain').text()).toBe('-0.100')
    await page.get('[data-lap="2"]').trigger('click')
    expect(page.findAll('.detail')).toHaveLength(1)
    expect(page.findAll('.detail .gain')).toHaveLength(0)
    expect(page.findAll('.detail tbody tr')).toHaveLength(1)
    await page.get('[data-lap="2"] [aria-expanded]').trigger('click')
    expect(page.find('.detail').exists()).toBe(false)
    page.unmount()
  })
  it('conserva il miglior giro della sessione cambiando stint e segnala le parità valide',async()=>{
    const lap=demo.lapsData[1]![0]!
    const model={...demo,lapsData:{...demo.lapsData,1:[{...lap,valid:false},{...lap,pit:true},{...lap,pitOut:true}],3:demo.lapsData[2]!}}
    const page=mount(StintBoard,{props:{
      model,other:demo,number:2,history:{},car:'ferrari_296_gt3',trackId:'donington',game:'acc',sessionId:'s',
      load:async()=>null,canOpen:()=>true
    },global:{stubs:{StintPlot:true,UiSessionPickerModal:true}}})
    expect(page.find('.conditions').exists()).toBe(false)
    await page.setProps({model:{...model,lapsData:{...model.lapsData,2:[{...demo.lapsData[2]![0]!,airTemp:15,roadTemp:18,grip:'Optimum'}]}}})
    expect(page.get('.conditions tbody tr:first-child').text()).toContain('15° / 18°')
    expect(page.get('.conditions tbody tr:nth-child(2)').text()).toContain('Optimum')
    await page.setProps({history:{'a:2':{theoRace:99000,theoQualy:null,theoAvgRace:null,
      raceReference:{historicMs:98000,historicTempRounded:15,adjustmentMs:1000},
      qualyReference:{historicMs:null,historicTempRounded:null,adjustmentMs:null}}}})
    expect(page.get('.history-rows').text()).toContain('Best stimato')
    expect(page.find('button.history').exists()).toBe(false)
    expect(page.get('.session-best').text()).toContain('Stint 02')
    expect(page.findAll('.session-star')).toHaveLength(2)
    expect(page.find('[data-op="view-1"] .session-star').exists()).toBe(false)
    const header=page.get('.laps thead').element
    const plot=page.getComponent(StintPlot).vm
    const best=page.get('.stint-best')
    expect(best.get('td.purple').text()).toBe('1:40.002')
    await page.setProps({number:1})
    expect(page.get('.laps thead').element).toBe(header)
    expect(page.getComponent(StintPlot).vm).toBe(plot)
    expect(page.get('.stint-best').element).toBe(best.element)
    expect(page.find('.stint-best td.purple').exists()).toBe(false)
    expect(page.get('.session-best strong').text()).toBe('1:40.002')
    expect(page.get('aside').text()).toContain('Miglior giro stint')
    await page.setProps({model:{...model,lapsData:{...model.lapsData,1:[{...demo.lapsData[1]![0]!,valid:false}]}}})
    expect(page.get('.stint-best td:last-child').text()).toBe('—')
    await page.setProps({model:{...model,stints:model.stints.slice(0,1)}})
    expect(page.find('.session-best').exists()).toBe(false)
    expect(page.find('.session-star').exists()).toBe(false)
    page.unmount()
  })
  it('traccia due serie distinte e interrompe la linea sui giri esclusi',async()=>{
    const side={rows:[{lap:4,lap_time_ms:90000},{lap:5,lap_time_ms:91000}],clean:[true,false],count:2,model:demo,stint:demo.stints[0]}
    const plot=mount(StintPlot,{props:{it:true,sides:[side,{...side,stint:{...side.stint,fuelStart:undefined},clean:[false,true]}] as unknown as import('~/services/session-detail/stintReview').Reviewed[]}})
    const axes=plot.getComponent({name:'Line'}).props('options').scales
    expect(axes.x.ticks.font).toEqual(axes.y.ticks.font)
    expect(axes.y.ticks.font.weight).toBe(600)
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
    expect(axes.x.type).toBe('linear')
    expect(data.labels).toEqual([0,1])
    expect(data.labels.map(axes.x.ticks.callback)).toEqual(['G1','G2'])
    expect(data.datasets.map((s:{data:unknown})=>s.data)).toEqual([[90000,null],[null,91000]])
    expect(data.datasets[0].borderColor).not.toBe(data.datasets[1].borderColor)
    await plot.setProps({sides:[{...side,ref:100000,target:100600}] as unknown as import('~/services/session-detail/stintReview').Reviewed[]})
    const single=plot.getComponent({name:'Line'}).props('data')
    expect(single.datasets).toHaveLength(2)
    expect(single.datasets[1].label).toBe('Best stimato')
    expect(single.datasets[1].data).toEqual([100000,100000])
    expect(data.datasets.every((line:{fill:boolean})=>!line.fill)).toBe(true)
    const options=plot.getComponent({name:'Line'}).props('options')
    options.onHover({},[{datasetIndex:0,index:1}])
    options.onClick({},[{datasetIndex:0,index:1}])
    options.onClick({},[{datasetIndex:1,index:0}])
    expect(plot.emitted('hover')).toEqual([[2]])
    expect(plot.emitted('select')).toEqual([[2]])
    await plot.setProps({sides:[{...side,rows:[side.rows[0],{...side.rows[1],valid:false}]}] as unknown as import('~/services/session-detail/stintReview').Reviewed[]})
    const marked=plot.getComponent({name:'Line'}).props('data').datasets[0]
    expect(marked.data).toEqual([90000,91000])
    expect(marked.pointBackgroundColor[1]).toBe('#ff304d')
    expect(marked.pointRadius).toBe(3)
    expect(marked.pointHoverRadius).toBe(marked.pointRadius)
    expect(marked.fill).toBe(false)
    const shade=plot.getComponent({name:'Line'}).props('plugins')[1]
    const paint={...ctx,globalAlpha:1,transform:vi.fn(),fillRect:vi.fn(),createLinearGradient:()=>({addColorStop:vi.fn()})}
    const points=[{x:0,y:10},{x:80,y:50},{x:160,y:70},{x:240,y:20,skip:true},{x:300,y:25}]
    shade.beforeDatasetsDraw({ctx:paint,chartArea,getDatasetMeta:()=>({data:points})})
    expect(paint.fillRect.mock.calls[1]).toEqual([0,0,80,72])
    expect(paint.transform.mock.calls).toEqual([[1,.5,0,1,0,10],[1,.25,0,1,80,50]])
    expect(paint.fillRect).toHaveBeenCalledTimes(2)
    shade.beforeDatasetsDraw({ctx:paint,chartArea,getDatasetMeta:()=>({data:points.slice(0,3)})})
    expect(paint.fillRect.mock.calls[3]).toEqual([0,0,80,72])
    expect(paint.fillRect.mock.calls[4]?.[0]).toBe(160)
    expect(paint.fillRect.mock.calls.at(-1)?.[0]).toBe(195)
    expect(paint.globalAlpha).toBeLessThan(.001)
    paint.fillRect.mockClear()
    shade.beforeDatasetsDraw({ctx:paint,chartArea,currentDevicePixelRatio:2,getDatasetMeta:()=>({data:points.slice(0,4)})})
    expect(paint.fillRect.mock.calls[2]?.[0]).toBe(160)
    expect(paint.fillRect.mock.calls.at(-1)?.[0]).toBe(195.5)
    paint.fillRect.mockClear()
    shade.beforeDatasetsDraw({ctx:paint,chartArea,getDatasetMeta:()=>({data:[points[0],points[4]]})})
    expect(paint.fillRect.mock.calls).toEqual([[0,0,300,72]])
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
    expect(page.get('[data-op="set-0-1"]').attributes('aria-pressed')).toBe('true')
    expect(page.getComponent(StintPlot).props('range')).toBeUndefined()
    await click('.avg-info')
    expect(page.get('.avg-info').attributes('aria-expanded')).toBe('true')
    expect(page.get('.pace-label + td').text()).toBe('—')
    expect(page.find('tr.help').exists()).toBe(false)
    await page.get('.avg-info').trigger('blur')
    expect(page.find('.help').exists()).toBe(false)
    await click('.stints .external')
    page.getComponent({name:'UiSessionPickerModal'}).vm.$emit('select','other')
    await flushPromises()
    expect(page.text()).not.toContain('Caricamento…')
    expect(page.get('[role=alert]').text()).toContain('non disponibile')
    await click('#cancel')
    await click('[data-op="set-1-2"]')
    expect(page.get('.diff').text()).toBe('-0.001')
    expect(page.get('.stints [data-side="A"]').text()).toContain('01')
    expect(page.get('.stints [data-side="B"]').text()).toContain('02')
    expect(page.findAll('.conditions tbody tr')).toHaveLength(1)
    expect(page.findAll('aside th').map(cell=>cell.text())).toEqual(['','A','B'])
    expect(page.find('.help').exists()).toBe(false)
    await click('.avg-info')
    expect(page.get('.help').text()).toContain('5 giri puliti')
    await click('[data-op=swap]')
    expect(page.get('.diff').text()).toBe('+0.001')
    expect(page.find('.help').exists()).toBe(false)
    await click('.stints h3 .external')
    await click('#cancel')
    expect(page.get('.identity').text()).toContain('02')
    await click('[data-op="set-1-3"]')
    expect(page.get('.identity').text()).toContain('02')
    expect(page.findAll('.identity')[1]!.text()).toContain('03')
    await click('[data-op=close]')
    expect(page.emitted('select')?.at(-1)).toEqual([2])
    page.unmount()
  })
})
