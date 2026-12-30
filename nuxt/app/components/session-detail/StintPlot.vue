<script setup lang="ts">
import {computed,ref,watch,nextTick,onBeforeUnmount} from 'vue'
import {Line} from 'vue-chartjs'
import type { ChartOptions, Plugin, ActiveElement, TooltipItem } from 'chart.js'
import {completedInvalid,type Reviewed} from '~/services/session-detail/stintReview'
import {formatLapTime} from '~/utils/telemetryFormat'
const props=defineProps<{sides:Reviewed[],it:boolean,cuts?:number[],activeLap?:number|null}>()
const chart=ref<{chart?:import('chart.js').Chart<'line'>}|null>(null)
const emit=defineEmits<{hover:[number|null];select:[number,boolean?]}>()
const plotHost=ref<HTMLElement|null>(null)
const canPan=ref(false)
const panning=ref(false)
function zoomChanged({chart:c}:{chart:import('chart.js').Chart}){
  const x=c.scales.x
  canPan.value=!!x && (x.min>1e-6 || x.max<length.value-1-1e-6)
}
const expanded=ref(false)
// Interpolate the visible interval, not the individual points. Repeated wheel
// events accumulate against the destination while starting at the displayed frame.
let frame=0
let destination:{min:number,max:number}|undefined
function stopZoom(){
  if(frame)cancelAnimationFrame(frame)
  frame=0
  destination=undefined
}
onBeforeUnmount(stopZoom)
function animateZoom(factor:number,anchor=.5){
  finishBlend()
  const c=chart.value?.chart
  const x=c?.scales.x
  const end=length.value-1
  if(!c||!x||end<=2||panning.value)return
  const from={min:x.min,max:x.max}
  const base=factor===0?from:destination??from
  const span=factor===0?end:Math.max(2,Math.min(end,(base.max-base.min)*factor))
  const min=Math.max(0,Math.min(end-span,base.min+anchor*(base.max-base.min-span)))
  const target={min,max:Math.min(end,min+span)}
  if(destination?.min===target.min&&destination.max===target.max)return
  stopZoom()
  if(from.min===target.min&&from.max===target.max)return
  destination=target
  const start=performance.now()
  const duration=window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:210
  function draw(now:number){
    const t=duration?Math.min(1,Math.max(0,(now-start)/duration)):1
    const ease=1-(1-t)**3
    c!.zoomScale('x',t===1?target:{
      min:from.min+(target.min-from.min)*ease,
      max:from.max+(target.max-from.max)*ease
    },'none')
    if(t<1)frame=requestAnimationFrame(draw)
    else stopZoom()
  }
  frame=requestAnimationFrame(draw)
}
function wheelZoom(event:WheelEvent){
  const c=chart.value?.chart
  if(!expanded.value || !c || !event.deltaY)return
  event.preventDefault()
  const rect=c.canvas.getBoundingClientRect()
  const x=Math.max(c.chartArea.left,Math.min(c.chartArea.right,event.clientX-rect.left))
  const delta=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?rect.height:1)
  const factor=Math.exp(Math.max(-.2,Math.min(.2,delta*.0016)))
  animateZoom(factor,(x-c.chartArea.left)/c.chartArea.width)
}
const pendingLap=ref<number|null>(null)
const expandButton=ref<HTMLButtonElement|null>(null)
const hidden=ref<number[]>([])

const plotView=ref<HTMLElement|null>(null)
let origin:{box:DOMRect,tools:DOMRect,canvas:DOMRect,host:DOMRect}|undefined
let motion:Animation[]=[]
function clearMotion(){
  motion.forEach(a=>a.cancel())
  motion=[]
}
onBeforeUnmount(clearMotion)

// Move the toolbar independently so its text and buttons never stretch.
async function movePlot(open:boolean){
  const view=plotView.value
  const host=plotHost.value
  if(!view||!host||!origin||!view.animate||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const tools=view.querySelector<HTMLElement>('.tools')!
  const canvas=view.querySelector<HTMLElement>('.canvas')!
  if(motion.length){
    motion.forEach(a=>a.reverse())
  }else{
    const box=view.getBoundingClientRect()
    const slot=host.getBoundingClientRect()
    const dx=slot.left-origin.host.left,dy=slot.top-origin.host.top
    const small=origin.box
    const inset=[small.top+dy-box.top,box.right-small.right-dx,box.bottom-small.bottom-dy,small.left+dx-box.left]
    const clip='inset('+inset.map(v=>Math.max(0,v)+'px').join(' ')+')'
    const timing:KeyframeAnimationOptions={delay:open?100:0,duration:350,easing:'cubic-bezier(.22,.8,.24,1)',fill:'both'}
    const play=(el:HTMLElement,a:Keyframe,b:Keyframe)=>el.animate(open?[a,b]:[b,a],timing)
    const move=(el:HTMLElement,from:DOMRect,scaleY:boolean)=>{
      const to=el.getBoundingClientRect()
      const transform='translate('+(from.left+dx-to.left)+'px,'+(from.top+dy-to.top)+'px) scale('+from.width/to.width+','+(scaleY?from.height/to.height:1)+')'
      return play(el,{transform,transformOrigin:'0 0'},{transform:'none',transformOrigin:'0 0'})
    }
    motion=[
      play(view,{clipPath:clip,backgroundColor:'rgba(9,10,16,0)'},{clipPath:'inset(0px)',backgroundColor:'#090a10'}),
      move(tools,origin.tools,false),move(canvas,origin.canvas,true)
    ]
  }
  await Promise.allSettled(motion.map(a=>a.finished))
}
let transitionId=0
const opening=ref(false)
async function toggleExpanded(){
  const host=plotHost.value
  const view=plotView.value
  if(!host||!view)return
  finishBlend()
  const id=++transitionId
  opening.value=!opening.value
  stopZoom()
  emit('hover',null)
  if(opening.value&&!expanded.value){
    origin={box:view.getBoundingClientRect(),host:host.getBoundingClientRect(),
      tools:view.querySelector('.tools')!.getBoundingClientRect(),
      canvas:view.querySelector('.canvas')!.getBoundingClientRect()}
    host.style.minHeight=host.offsetHeight+'px'
    expanded.value=true
    await nextTick()
    if(id!==transitionId)return
  }
  if(!opening.value){
    await movePlot(false)
    if(id!==transitionId||!plotView.value)return
    clearMotion()
    expanded.value=false
    await nextTick()
    host.style.removeProperty('min-height')
  }
  const c=chart.value?.chart
  c?.resize()
  c?.setActiveElements([])
  c?.tooltip?.setActiveElements([],{x:0,y:0})
  c?.draw()
  if(!expanded.value && pendingLap.value!==null){
    emit('select',pendingLap.value)
    pendingLap.value=null
  }
  expandButton.value?.focus({preventScroll:true})
  if(opening.value){
    await movePlot(true)
    if(id===transitionId)clearMotion()
  }
}
watch(expanded,(active,_,cleanup)=>{
  if(!active)return
  const exit=(e:KeyboardEvent)=>{
    if(e.key==='Escape'&&opening.value){
      e.preventDefault()
      e.stopPropagation()
      void toggleExpanded()
    }
  }
  window.addEventListener('keydown',exit,true)
  cleanup(()=>window.removeEventListener('keydown',exit,true))
})
function toggleSeries(index:number){
  finishBlend()
  const c=chart.value?.chart
  if(!c)return
  const visible=c.isDatasetVisible(index)
  if(visible && data.value.datasets.every((_,i)=>i===index||!c.isDatasetVisible(i)))return
  c.setDatasetVisibility(index,!visible)
  hidden.value=visible?[...hidden.value,index]:hidden.value.filter(i=>i!==index)
  c.update('none')
  emit('hover',null)
}
function lapAt(items:ActiveElement[]){
  const point=items.find(item=>item.datasetIndex<props.sides.length)
  return point ? point.index+1 : null
}
function tooltipLine(item:TooltipItem<'line'>){
  const side=props.sides[item.datasetIndex]
  const lap=side?.rows[item.dataIndex]
  if(!side||!lap)return ''
  if(props.sides.length>1)return timeLabel(lap.lap_time_ms)
  const delta=side.bestMs ? lap.lap_time_ms-side.bestMs : null
  const diff=delta==null?'':delta===0&&side.clean[item.dataIndex]?'Best':(delta>0?'+':'')+(delta/1000).toFixed(3)+' s'
  const state=side.clean[item.dataIndex]?(props.it?'Valido':'Valid'):(props.it?'Non valido':'Invalid')
  return [timeLabel(lap.lap_time_ms),diff,state].filter(Boolean).join(' · ')
}
// Chart.js otherwise uses the point colour (invalid / best) as the series key.
const badges=new Map<number,HTMLCanvasElement>()
function badge(index:number){
  const existing=badges.get(index)
  if(existing)return existing
  const tile=document.createElement('canvas')
  tile.width=tile.height=18
  const ctx=tile.getContext('2d')!
  ctx.fillStyle=index?refColor:lapColor
  ctx.fillRect(0,0,18,18)
  ctx.fillStyle='#090a10'
  ctx.font='bold 13px sans-serif'
  ctx.textAlign='center'
  ctx.fillText(index?'B':'A',9,14)
  badges.set(index,tile)
  return tile
}
// Fade the old and new marks independently, including rapid row changes.
const marks=new Map<number,number>()
let highlightFrame=0
onBeforeUnmount(()=>cancelAnimationFrame(highlightFrame))
watch(()=>props.activeLap,n=>{
  cancelAnimationFrame(highlightFrame)
  const previous=new Map(marks)
  if(n)previous.set(n,previous.get(n)??0)
  const start=performance.now()
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  function paint(now:number){
    const t=reduced?1:Math.min(1,Math.max(0,(now-start)/155))
    marks.clear()
    previous.forEach((value,lap)=>{
      const alpha=value+((lap===n?1:0)-value)*(1-(1-t)**2)
      if(alpha>0.005)marks.set(lap,alpha)
    })
    chart.value?.chart?.draw()
    if(t<1)highlightFrame=requestAnimationFrame(paint)
  }
  highlightFrame=requestAnimationFrame(paint)
})
// Blend two real frames, including tick labels. Never morph laps with
// different counts into fictitious times. The live canvas keeps all inputs.
let blend:{layer:HTMLCanvasElement;enter:Animation;leave:Animation}|undefined
function finishBlend(){
  if(!blend)return
  blend.enter.cancel()
  blend.leave.cancel()
  blend.layer.remove()
  blend=undefined
}
onBeforeUnmount(finishBlend)
function blendFrom(canvas:HTMLCanvasElement){
  if(!canvas.animate||!canvas.width||!canvas.height||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    finishBlend()
    return
  }
  const layer=document.createElement('canvas')
  layer.width=canvas.width
  layer.height=canvas.height
  const ctx=layer.getContext('2d')
  if(!ctx){finishBlend();return}
  // Rapid selections resume from what is actually on screen.
  if(blend)ctx.globalAlpha=Number(getComputedStyle(canvas).opacity)
  ctx.drawImage(canvas,0,0)
  if(blend){
    ctx.globalAlpha=Number(getComputedStyle(blend.layer).opacity)
    ctx.drawImage(blend.layer,0,0,layer.width,layer.height)
    finishBlend()
  }
  layer.setAttribute('aria-hidden','true')
  layer.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.after(layer)
  const timing:KeyframeAnimationOptions={duration:380,easing:'cubic-bezier(.36,0,.24,1)',fill:'both'}
  const enter=canvas.animate([{opacity:0},{opacity:1}],timing)
  const leave=layer.animate([{opacity:1},{opacity:0}],timing)
  blend={layer,enter,leave}
  enter.onfinish=()=>{if(blend?.enter===enter)finishBlend()}
}
watch(()=>props.sides[0]?.stint.number,()=>{
  stopZoom()
  cancelAnimationFrame(highlightFrame)
  marks.clear()
  const c=chart.value?.chart
  if(!c)return
  blendFrom(c.canvas)
  c.setActiveElements([])
  c.tooltip?.setActiveElements([],{x:0,y:0})
  hidden.value.forEach(i=>c.setDatasetVisibility(i,true))
  hidden.value=[]
  if(canPan.value)c.resetZoom('none')
  canPan.value=panning.value=false
})
const highlight:Plugin<'line'>={
  id:'selectedLap',
  afterDatasetsDraw(c){
    if(!marks.size)return
    const {ctx,chartArea:area}=c
    ctx.save()
    ctx.beginPath()
    ctx.rect(area.left,area.top,area.width,area.height)
    ctx.clip()
    marks.forEach((alpha,n)=>{
      ctx.globalAlpha=alpha
      props.sides.forEach((_,i)=>{
        if(!c.isDatasetVisible(i))return
        const pt=c.getDatasetMeta(i).data[n-1] as import('chart.js').PointElement|undefined
        if(!pt||pt.skip)return
        ctx.beginPath()
        ctx.arc(pt.x,pt.y,6,0,Math.PI*2)
        ctx.strokeStyle=i?refColor:lapColor
        ctx.lineWidth=2
        ctx.stroke()
      })
    })
    ctx.restore()
  }
}
const hasInvalid=computed(()=>props.sides.some(s=>s.rows.some(completedInvalid)))
const length=computed(()=>Math.max(...props.sides.map(s=>s.rows.length)))
const lapColor='#45c2ff'
const refColor='#ffbf32'
const glowWidth=36
// Anchor the fade to each segment, even when later laps sit low on the scale.
const traceShade:import('chart.js').Plugin<'line'>={
  id:'stintTraceShade',
  beforeDatasetsDraw(chart){
    if(props.sides.length!==1||!chart.chartArea||chart.isDatasetVisible?.(0)===false)return
    const {ctx,chartArea:area}=chart
    const points=chart.getDatasetMeta(0).data as import('chart.js').PointElement[]
    const depth=area.height*.72
    if(!depth)return
    // Align the fill edges to physical pixels so adjacent shapes share no translucent seam.
    const ratio=chart.currentDevicePixelRatio||1
    const snap=(x:number)=>Math.round(x*ratio)/ratio
    let last=points.length-1
    while(last>0&&points[last]?.skip)last--
    ctx.save()
    ctx.beginPath()
    ctx.rect(area.left,area.top,snap(area.right)-area.left,area.height)
    ctx.clip()
    const shade=ctx.createLinearGradient(0,0,0,depth)
    shade.addColorStop(0,lapColor+'40')
    shade.addColorStop(1,lapColor+'00')
    ctx.fillStyle=shade
    for(let i=1;i<points.length;i++){
      const left=points[i-1],right=points[i]
      if(!left||!right||left.skip||right.skip||left.x>=right.x||right.x<area.left||left.x>area.right)continue
      const width=snap(right.x)-snap(left.x)
      if(!width)continue
      ctx.save()
      ctx.transform(1,(right.y-left.y)/width,0,1,snap(left.x),left.y)
      ctx.fillRect(0,0,width,depth)
      ctx.restore()
    }
    ctx.restore()
    // The light ends flush at the chart boundary. Only an early finish gets a tail.
    const end=points[last]
    if(!end||end.skip||!last||points[last-1]?.skip||end.x>=area.right-.5||end.x<area.left)return
    ctx.save()
    ctx.beginPath()
    ctx.rect(area.left,area.top,area.width,area.height)
    ctx.clip()
    // Feather outwards from the actual endpoint. The upper edge diffuses too.
    const columns=Math.round(Math.min(glowWidth,area.right-end.x)*ratio)
    for(let i=0;i<columns;i++){
      const t=(i+.5)/columns
      const blur=t*Math.min(18,depth*.4)
      const glow=ctx.createLinearGradient(0,end.y-blur,0,end.y+depth)
      glow.addColorStop(0,lapColor+'00')
      glow.addColorStop(2*blur/(depth+blur),lapColor+'40')
      glow.addColorStop(1,lapColor+'00')
      ctx.globalAlpha=1-t*t*(3-2*t)
      ctx.fillStyle=glow
      ctx.fillRect(snap(end.x)+i/ratio,end.y-blur,1/ratio,depth+blur)
    }
    ctx.restore()
  }
}
const bands:import('chart.js').Plugin<'line'>={
  id:'stintRange',
  beforeDatasetsDraw({ctx,scales,chartArea:area}){
    const scale=scales.x
    if(!scale||!area)return
    const edge=(i:number)=>(scale.getPixelForValue(i-1)+scale.getPixelForValue(i))/2
    ctx.save()
    ctx.beginPath();ctx.rect(area.left,area.top,area.width,area.height);ctx.clip()
    const short=Math.min(...props.sides.map(s=>s.count))
    const marks=[...(props.cuts??[]),short<length.value?short:0]
    marks.forEach((v,i)=>{
      if(!v)return
      const x=edge(v)
      ctx.strokeStyle=ctx.fillStyle=['#45c2ff','#ffbf32','#bdbdc7'][i]!
      ctx.setLineDash([3,4]);ctx.beginPath();ctx.moveTo(x,area.top+16);ctx.lineTo(x,area.bottom);ctx.stroke()
      const label=i===2?(props.it?'Fine ':'End ')+(props.sides[0]?.count===short?'A':'B'):i?'B2':'A2'
      const level=marks.slice(0,i).filter(n=>n&&Math.abs(edge(n)-x)<54).length
      ctx.fillText(label,Math.min(x+3,area.right-ctx.measureText(label).width),area.top+12+level*13)
    })
    ctx.restore()
  }
}
function timeLabel(value:number){
  if(value<=600000)return formatLapTime(value)
  return Math.floor(value/60000)+':'+String(Math.floor(value/1000)%60).padStart(2,'0')+'.'+String(Math.floor(value)%1000).padStart(3,'0')
}
const data=computed(()=>{
  const a=props.sides[0]!
  const lines=props.sides.map((s,i)=>{
    const color=i?refColor:lapColor
    // Show completed invalid laps without including them in the clean-lap metrics.
    const invalid=s.rows.map(completedInvalid)
    const points=invalid.map((bad,j)=>bad?'#ff304d':s.clean[j]&&s.rows[j]?.lap_time_ms===s.bestMs?'#cd98ff':color)
    return { label:props.sides.length>1?(i?'B':'A')+' · '+s.count+(props.it?' giri':' laps'):props.it?'Tempo giro':'Lap time',
      borderColor:color,borderDash:i?[7,3]:[],borderWidth:2,pointRadius:s.count>50?2:3,pointBackgroundColor:points,pointBorderColor:points,pointHoverRadius:s.count>50?2:3,pointHoverBackgroundColor:points,
      data:s.rows.map((r,j)=>s.clean[j]||invalid[j]?r.lap_time_ms:null),fill:false}
  })
  const refs=props.sides.length===1 && a.ref ? [{
    label:props.it?'Best stimato':'Estimated best',
    data:a.rows.map(()=>a.ref!),borderColor:'#ba9bff',borderDash:[6,5],borderWidth:1.5,
    pointRadius:0,pointHoverRadius:0,fill:false
  }] : []
  return {labels:Array.from({length:length.value},(_,j)=>j),datasets:[...lines,...refs]}
})
// Canvas does not inherit the interface font or resolve CSS variables.
const axisFont = {
  family: (typeof document !== 'undefined' && getComputedStyle(document.documentElement).getPropertyValue('--font-primary').trim()) || 'sans-serif',
  weight: 600 as const,
}
const options=computed<ChartOptions<'line'>>(()=>({responsive:true,
  onHover:(_,items)=>emit('hover',lapAt(items)),
  onClick:(_,items)=>{
    const lap=lapAt(items)
    if(lap){
      if(expanded.value){pendingLap.value=lap;emit('select',lap,true);return}
      emit('select',lap)
    }
  },maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},
  scales:{y:{
    afterFit(axis){axis.width=80},
    // Keep the time axis stable even as the fastest or slowest lap leaves view.
    afterDataLimits(axis){
      let min=Infinity,max=-Infinity
      data.value.datasets.forEach((line,i)=>{
        if(!axis.chart.isDatasetVisible(i))return
        for(const value of line.data){
          if(value==null||!Number.isFinite(value))continue
          min=Math.min(min,value)
          max=Math.max(max,value)
        }
      })
      if(min<max){axis.min=min;axis.max=max}
    },
    ticks:{font:axisFont,color:'#ccccd5',maxTicksLimit:6,callback:n=>timeLabel(Number(n))},grid:{color:'#ffffff11'}},
  // A continuous domain lets a drag move by pixels between lap markers.
  x:{type:'linear',min:length.value===1?-.5:0,max:length.value===1?.5:length.value-1,
    ticks:{font:axisFont,color:'#ccccd5',maxRotation:0,precision:0,stepSize:1,includeBounds:false,
      callback:n=>Number.isInteger(n)?'G'+(props.sides.length>1?Number(n)+1:props.sides[0]?.rows[Number(n)]?.lap):null},
    grid:{display:false}}},
  plugins:{legend:{display:false},tooltip:{
    filter:item=>item.datasetIndex<props.sides.length,
    titleFont:axisFont,bodyFont:axisFont,
    ...(props.sides.length>1?{usePointStyle:true,boxWidth:18,boxHeight:18,boxPadding:5,bodySpacing:5,padding:9}:{}),
    callbacks:{
      ...(props.sides.length>1?{labelPointStyle:(item:TooltipItem<'line'>)=>({pointStyle:badge(item.datasetIndex),rotation:0})}:{}),
      title:items=>items.length?(props.it?'Giro ':'Lap ')+(props.sides.length===1?props.sides[0]?.rows[items[0]!.dataIndex]?.lap:items[0]!.dataIndex+1):'',label:tooltipLine}
  },
  zoom:{limits:{x:{min:0,max:Math.max(1,length.value-1),minRange:2}},pan:{enabled:true,mode:'x',threshold:5,
    onPanStart:()=>{stopZoom();if(!canPan.value)return false;panning.value=true;emit('hover',null);return true},
    onPanComplete:()=>{panning.value=false}
  },zoom:{mode:'x',pinch:{enabled:true},onZoomStart:()=>{stopZoom();return length.value>3},onZoom:zoomChanged,onZoomComplete:zoomChanged}}}}))
</script>
<template>
  <div class="plot" ref="plotHost" :class="{expanded:opening,overlay:expanded}">
    <Teleport to="body" :disabled="!expanded">
    <div ref="plotView" class="rc-plot-view" :class="{enlarged:expanded}" :role="expanded?'dialog':undefined"
      :aria-label="it?'Andamento dei tempi':'Lap times'">
    <div class="tools"><h3>{{ it?'Andamento dei tempi':'Lap times' }}</h3>
      <div class="plot-legend">
      <button v-for="(line,index) in data.datasets" :key="line.label" class="series"
        :aria-pressed="!hidden.includes(index)" @click="toggleSeries(index)">
        <i :style="{borderColor:line.borderColor,borderStyle:index===0?'solid':'dashed'}"/>{{ line.label }}
      </button>
      <span class="best-key">Best</span>
      <span class="invalid-key" v-if="hasInvalid">{{ it?'Non valido':'Invalid' }}</span>
      </div>
      <div class="chart-controls">
      <button :aria-label="it?'Riduci':'Zoom out'" @click="animateZoom(1.25)">−</button>
      <button :aria-label="it?'Ingrandisci':'Zoom in'" @click="animateZoom(.8)">+</button>
      <button :aria-label="it?'Reimposta zoom':'Reset zoom'" @click="animateZoom(0)">↺</button>
      <button ref="expandButton" class="expand" :aria-label="expanded?(it?'Riduci grafico':'Exit fullscreen'):(it?'Grafico a schermo intero':'Fullscreen chart')" :aria-pressed="expanded" @click="toggleExpanded">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path :d="expanded?'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6':'M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6'"/>
        </svg>
      </button>
      </div>
    </div>
    <div class="canvas" @wheel="wheelZoom" :class="{draggable:canPan,panning}" @pointercancel="panning=false" @mouseleave="emit('hover',null)"><Line ref="chart" :plugins="[bands,traceShade,highlight]" :data="data" :options="options"/></div>
    </div>
    </Teleport>
  </div>
</template>
<style scoped>
.rc-plot-view.enlarged{
  position:fixed;inset:0;display:flex;flex-direction:column;z-index:9998;
  box-sizing:border-box;padding:clamp(12px,3vw,40px);background:var(--rc-plot-bg);
  color:var(--rc-ink-soft);overflow:auto;overscroll-behavior:contain
}
:global(body:has(.electron-titlebar) .rc-plot-view.enlarged){top:36px}
.enlarged .canvas{height:auto;flex:1;min-height:120px}
.canvas.draggable :deep(canvas){cursor:grab}
.canvas.panning :deep(canvas){cursor:grabbing}
.plot-legend{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.tools .series{font:600 13px var(--font-primary);padding:0 3px}
.series[aria-pressed=false]{opacity:.55;text-decoration:line-through}
.expand{display:grid;place-items:center}
.chart-controls{display:flex;align-items:center;gap:6px;margin-left:auto}
@media(max-width:600px){
  .tools{gap:4px 10px}
  .tools h3{flex:1;min-width:0;font-size:14px}
  .plot-legend{width:100%;font-size:12px;gap:3px 8px}
  .chart-controls{order:-1;gap:2px}
  .tools h3{order:-2}
  .chart-controls button{min-width:32px;min-height:36px}
  .tools .series{padding:0}
}

.plot{border-top:1px solid var(--rc-divider-soft);margin-top:12px;padding-top:8px;min-width:0}
.invalid-key::before{content:'';display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--rc-session-loss);margin-right:6px}
.tools{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px;margin-bottom:8px}
h3{margin:0 auto 0 0;font:italic 700 16px 'Racer Display',sans-serif;text-transform:uppercase}
.best-key::before{content:'●';color:var(--rc-session-ideal);margin-right:5px}
i{display:inline-block;width:18px;border-width:2px 0 0;margin:0 6px 4px 0}
button{color:inherit;background:none;border:0;cursor:pointer;font-size:18px;min-width:30px;min-height:32px}
.canvas{position:relative;height:clamp(170px,calc(100dvh - 775px),320px)}
@media(min-width:1191px){.canvas{height:clamp(128px,17dvh,260px)}.tools{gap:9px}}
.plot{border-top:0;background:var(--rule) top/100% 1px no-repeat}
</style>
