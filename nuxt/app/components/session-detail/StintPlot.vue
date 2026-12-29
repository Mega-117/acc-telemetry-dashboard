<script setup lang="ts">
import {computed,ref} from 'vue'
import {Line} from 'vue-chartjs'
import type { ChartOptions, ScriptableContext } from 'chart.js'
import type {Reviewed} from '~/services/session-detail/stintReview'
import {formatLapTime} from '~/utils/telemetryFormat'
const props=defineProps<{sides:Reviewed[],it:boolean}>()
const chart=ref<{chart?:import('chart.js').Chart<'line'>}|null>(null)
const data=computed(()=>{
  const a=props.sides[0]!
  const lines=props.sides.map((s,i)=>{
    const color=i?'#ffbf32':'#45c2ff'
    return { label:props.sides.length>1?(i?'B':'A')+' · '+s.model.car+' · '+(Number.isFinite(s.stint.fuelStart)&&s.stint.fuelStart>0?Number(s.stint.fuelStart.toFixed(1))+' L':'—'):props.it?'Tempo giro':'Lap time',
      borderColor:color,borderDash:i?[7,3]:[],borderWidth:2,pointRadius:s.count>50?2:3,pointBackgroundColor:color,
      data:s.rows.map((r,j)=>s.clean[j]?r.lap_time_ms:null),fill:true,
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
  return {labels:a.rows.map((r,j)=>'G'+(props.sides.length>1?j+1:r.lap)),datasets:[...lines,...refs]}
})
const options:ChartOptions<'line'>={responsive:true,maintainAspectRatio:false,animation:false,interaction:{mode:'index',intersect:false},
  scales:{y:{ticks:{color:'#ccccd5',maxTicksLimit:6,callback:n=>formatLapTime(Number(n))},grid:{color:'#ffffff11'}},
  x:{ticks:{color:'#ccccd5',maxRotation:0},grid:{display:false}}},
  plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>c.dataset.label+' '+formatLapTime(c.parsed.y)}},
  zoom:{limits:{x:{min:'original',max:'original',minRange:2}},pan:{enabled:true,mode:'x'},zoom:{mode:'x',pinch:{enabled:true}}}}}
</script>
<template>
  <div class="plot">
    <div class="tools"><h3>{{it?'Andamento dei tempi':'Lap times'}}</h3>
      <span v-for="line in data.datasets" :key="line.label"><i :style="{borderColor:line.borderColor,borderStyle:line.fill?'solid':'dashed'}"/>{{line.label}}</span>
      <button :aria-label="it?'Riduci':'Zoom out'" @click="chart?.chart?.zoom(0.8)">−</button>
      <button :aria-label="it?'Ingrandisci':'Zoom in'" @click="chart?.chart?.zoom(1.2)">+</button>
      <button :aria-label="it?'Reimposta zoom':'Reset zoom'" @click="chart?.chart?.resetZoom()">↺</button>
    </div>
    <div class="canvas"><Line :key="sides.map(s=>s.model.id+'-'+s.stint.number).join()" ref="chart" :data="data" :options="options"/></div>
  </div>
</template>
<style scoped>
.plot{border-top:1px solid var(--rc-divider-soft);margin-top:12px;padding-top:8px;min-width:0}
.tools{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:13px;margin-bottom:8px}
h3{margin:0 auto 0 0;font:italic 700 16px 'Racer Display',sans-serif;text-transform:uppercase}
i{display:inline-block;width:18px;border-width:2px 0 0;margin:0 6px 4px 0}
button{color:inherit;background:none;border:0;cursor:pointer;font-size:18px;min-width:30px;min-height:32px}
.canvas{position:relative;height:clamp(170px,calc(100dvh - 775px),320px)}
</style>
