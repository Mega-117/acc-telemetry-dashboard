<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import {Line} from 'vue-chartjs'
import type { ChartOptions, ScriptableContext } from 'chart.js'
import type {Reviewed} from '~/services/session-detail/stintReview'
import {formatLapTime} from '~/utils/telemetryFormat'
const props=defineProps<{sides:Reviewed[],it:boolean,range?:number[],cuts?:number[]}>()
const chart=ref<{chart?:import('chart.js').Chart<'line'>}|null>(null)
function completedInvalid(r:Reviewed['rows'][number]) {
  if (r.valid !== false || r.pit || r.pitOut || !(r.lap_time_ms > 0)) return false
  // ACC supplies the boolean alone. EVO also maps partial and unknown laps to false.
  if (!r.completeness && !r.validity) return true
  return r.completeness === 'complete' && r.validity === 'invalid'
}
const hasInvalid=computed(()=>props.sides.some(s=>s.rows.some(completedInvalid)))
const length=computed(()=>Math.max(...props.sides.map(s=>s.rows.length)))
const bands:import('chart.js').Plugin<'line'>={
  id:'stintRange',
  beforeDatasetsDraw({ctx,scales,chartArea:area}){
    const scale=scales.x
    if(!scale||!area)return
    const [first=0,last=0]=props.range??[]
    const edge=(i:number)=>(scale.getPixelForValue(i-1)+scale.getPixelForValue(i))/2
    ctx.save()
    ctx.beginPath();ctx.rect(area.left,area.top,area.width,area.height);ctx.clip()
    if(first&&last&&(first>1||last<length.value)){
      ctx.fillStyle='rgba(200,218,255,.07)'
      ctx.fillRect(edge(first-1),area.top,edge(last)-edge(first-1),area.height)
    }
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
watch(()=>props.range,()=>chart.value?.chart?.draw())
function timeLabel(value:number){
  if(value<=600000)return formatLapTime(value)
  return Math.floor(value/60000)+':'+String(Math.floor(value/1000)%60).padStart(2,'0')+'.'+String(Math.floor(value)%1000).padStart(3,'0')
}
const data=computed(()=>{
  const a=props.sides[0]!
  const lines=props.sides.map((s,i)=>{
    const color=i?'#ffbf32':'#45c2ff'
    // Show completed invalid laps without including them in the clean-lap metrics.
    const invalid=s.rows.map(completedInvalid)
    const points=invalid.map((bad,j)=>bad?'#ff304d':s.clean[j]&&s.rows[j]?.lap_time_ms===s.bestMs?'#cd98ff':color)
    return { label:props.sides.length>1?(i?'B':'A')+' · '+s.count+(props.it?' giri':' laps'):props.it?'Tempo giro':'Lap time',
      borderColor:color,borderDash:i?[7,3]:[],borderWidth:2,pointRadius:invalid.map(bad=>bad?5:s.count>50?2:3),pointBackgroundColor:points,pointBorderColor:points,pointHoverRadius:invalid.map(bad=>bad?6:4),pointHoverBackgroundColor:points,
      data:s.rows.map((r,j)=>s.clean[j]||invalid[j]?r.lap_time_ms:null),fill:true,
      backgroundColor:({chart:c}:ScriptableContext<'line'>)=>{
        if(!c.chartArea)return 'transparent'
        const g=c.ctx.createLinearGradient(0,c.chartArea.top,0,c.chartArea.bottom)
        g.addColorStop(0,color+'40');g.addColorStop(1,color+'00');return g
      }}
  })
  const refs=props.sides.length>1?[]:[a.ref,a.target].flatMap((t,i)=>t?[{
    label:i?(props.it?'Obiettivo':'Target'):(props.it?'Rif. personale':'Personal ref.'),
    data:a.rows.map(()=>t),borderColor:i?'#44dea1':'#ba9bff',borderDash:[6,5],borderWidth:1.5,pointRadius:0,fill:false
  }]:[])
  return {labels:Array.from({length:length.value},(_,j)=>'G'+(props.sides.length>1?j+1:a.rows[j]?.lap)),datasets:[...lines,...refs]}
})
const options:ChartOptions<'line'>={responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},
  scales:{y:{ticks:{color:'#ccccd5',maxTicksLimit:6,callback:n=>timeLabel(Number(n))},grid:{color:'#ffffff11'}},
  x:{ticks:{color:'#ccccd5',maxRotation:0},grid:{display:false}}},
  plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>c.dataset.label+' '+(c.parsed.y==null?'—':timeLabel(c.parsed.y))+(Array.isArray(c.dataset.pointBackgroundColor)&&c.dataset.pointBackgroundColor[c.dataIndex]==='#ff304d'?(props.it?' · Non valido':' · Invalid'):'')}},
  zoom:{limits:{x:{min:'original',max:'original',minRange:2}},pan:{enabled:true,mode:'x'},zoom:{mode:'x',pinch:{enabled:true}}}}}
</script>
<template>
  <div class="plot">
    <div class="tools"><h3>{{ it?'Andamento dei tempi':'Lap times' }}</h3>
      <span v-for="(line,index) in data.datasets" :key="line.label"><i :style="{borderColor:line.borderColor,borderStyle:index===0?'solid':'dashed'}"/>{{ line.label }}</span>
      <span class="best-key">Best</span>
      <span class="invalid-key" v-if="hasInvalid">{{ it?'Non valido':'Invalid' }}</span>
      <button :aria-label="it?'Riduci':'Zoom out'" @click="chart?.chart?.zoom(0.8)">−</button>
      <button :aria-label="it?'Ingrandisci':'Zoom in'" @click="chart?.chart?.zoom(1.2)">+</button>
      <button :aria-label="it?'Reimposta zoom':'Reset zoom'" @click="chart?.chart?.resetZoom()">↺</button>
    </div>
    <div class="canvas"><Line :key="sides.map(s=>s.model.id+'-'+s.stint.number).join()" ref="chart" :plugins="[bands]" :data="data" :options="options"/></div>
  </div>
</template>
<style scoped>
.plot{border-top:1px solid var(--rc-divider-soft);margin-top:12px;padding-top:8px;min-width:0}
.invalid-key::before{content:'';display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--rc-session-loss);margin-right:6px}
.tools{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px;margin-bottom:8px}
h3{margin:0 auto 0 0;font:italic 700 16px 'Racer Display',sans-serif;text-transform:uppercase}
.best-key::before{content:'●';color:var(--rc-session-ideal);margin-right:5px}
i{display:inline-block;width:18px;border-width:2px 0 0;margin:0 6px 4px 0}
button{color:inherit;background:none;border:0;cursor:pointer;font-size:18px;min-width:30px;min-height:32px}
.canvas{position:relative;height:clamp(170px,calc(100dvh - 775px),320px)}
@media(min-width:1191px){.canvas{height:clamp(128px,17dvh,260px)}.tools{gap:9px}}
.plot{border-top:0;background:linear-gradient(90deg,transparent,var(--rc-divider-soft) 10% 90%,transparent) top/100% 1px no-repeat}
</style>
