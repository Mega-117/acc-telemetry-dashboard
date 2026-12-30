<script setup lang="ts">
import './stintBoard.scss'
import { usePublicPath } from '~/composables/usePublicPath'
import { computed, onBeforeUnmount, onMounted, nextTick, ref, shallowRef, watch } from 'vue'
import { formatLapTime } from '~/utils/telemetryFormat'
import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { reviewStint, combineStints, comparisonClass, type StintHistory, type Reviewed } from '~/services/session-detail/stintReview'
import type { SessionDisplayModel, SessionDisplayLap } from '~/types/sessionDisplayModel'
import StintPlot from './StintPlot.vue'
import { useI18n } from '~/i18n'
const props = defineProps<{
  model: SessionDisplayModel
  other: SessionDisplayModel
  number: number
  history: StintHistory
  car: string
  trackId: string
  game: string
  sessionId: string
  load: (id: string) => Promise<SessionDisplayModel | null>
  canOpen: (lap: SessionDisplayLap) => boolean
}>()
const emit = defineEmits<{ commit:[string]; select: [number]; clear: []; advanced: []; remoteActive:[boolean]; open: [SessionDisplayLap] }>()
const {locale} = useI18n()
const it = computed(() => locale.value === 'it')
const {getPublicPath} = usePublicPath()
function logo(car: string) {
  const key = standingsManufacturerFromModel(car)
  return key ? standingsManufacturerLogo(key,getPublicPath)?.src : undefined
}
const changeButton = ref<HTMLButtonElement|null>(null)
const openButton = ref<HTMLButtonElement|null>(null)
const pick = ref(false)
const remote = ref(false)
const busy = ref(false)
const failed = ref(false)
const preview = ref<SessionDisplayModel | null>(null)
// Keep the names of the two visible sides independent of the session that opened the page.
type Slot = { n:number; second?:number; model:SessionDisplayModel; history:StintHistory }
const pair = shallowRef<[Slot,Slot]|null>(null)
const root = computed<Slot>(()=>({n:props.number,model:props.model,history:props.history}))
const anchor = computed(()=>pair.value?.[0] ?? root.value)
type Pair = [Slot,Slot]
const choosing=ref(false)
const showLaps=ref(false)
const scroll=ref<HTMLElement|null>(null)
const board=ref<HTMLElement|null>(null)
const saved=shallowRef<{value:Pair;scroll:number;laps:boolean}|null>(null)
const choices=ref<HTMLElement|null>(null)
const changes=shallowRef<{value:Pair;laps:boolean}[]>([])
const slots=computed(()=>pair.value??[root.value])
const numbers=(s:Slot)=>s.second==null?[s.n]:[s.n,s.second]
const blocks=computed(()=>slots.value.map(s=>{
  const local=s.model.id===props.model.id
  return numbers(s).map(n=>reviewStint(local?props.model:s.model,n,local?'a':'b',
    local||s.model.id===props.other.id?props.history:s.history)).filter((v):v is Reviewed=>!!v)
}))
const sides=computed(()=>blocks.value.map(combineStints).filter((v):v is Reviewed=>!!v))
const a=computed(()=>sides.value[0])
const b=computed(()=>sides.value[1])
const multi=computed(()=>!!b.value&&blocks.value.some(v=>v.length>1))
const strategy=computed(()=>multi.value&&!showLaps.value)
const comparisonKey=computed(()=>JSON.stringify(slots.value.map(s=>[s.model.id,...numbers(s)])))
const longest=computed(()=>Math.max(...sides.value.map(s=>s.count),0))
const common=computed(()=>Math.min(...sides.value.map(s=>s.count)))
const comparable=computed(()=>a.value?.clean.filter((ok,i)=>ok&&b.value?.clean[i]).length)
const complete=(s:Reviewed)=>s.rows.every(r=>r.lap_time_ms>0&&Number.isFinite(r.lap_time_ms)&&(!r.completeness||r.completeness==='complete'))
const equal=computed(()=>a.value?.count===b.value?.count&&sides.value.every(s=>s.count>0&&complete(s)))
const hasPit=computed(()=>sides.value.some(s=>s.rows.some(r=>r.pit||r.pitOut)))
const total=computed(()=>multi.value&&equal.value&&!hasPit.value&&sides.value.every(s=>s.stint.type==='R'))
const includesInvalid=computed(()=>total.value&&sides.value.some(s=>s.validLapsCount<s.count))
const pace=computed(()=>multi.value&&!total.value&&!sides.value.some(s=>s.q))
const result=computed(()=>sides.value.map(s=>total.value?s.durationMs:pace.value?s.avgMs:s.bestMs))
const bestLap=computed(()=>a.value?.rows.find((r,i)=>a.value?.clean[i]&&r.lap_time_ms===a.value?.bestMs)?.lap)
function duration(n?:number|null){
  if(!n)return '—'
  return Math.floor(n/60000)+':'+String(Math.floor(n/1000)%60).padStart(2,'0')+'.'+String(n%1000).padStart(3,'0')
}
const resultTime=(n?:number|null)=>total.value?duration(n):ms(n)
watch(pair,next=>emit('remoteActive',next?next.some(s=>s.model.id!==props.model.id):!saved.value))
const delta=computed(()=>difference(result.value[0],result.value[1]))
function difference(x?:number|null,y?:number|null){return x==null||y==null?null:x-y}
const localSlot=(n:number)=>({...root.value,n})
function localSide(n:number){
  return pair.value?.findIndex(s=>s.model.id===props.model.id&&numbers(s).includes(n))??-1
}
function eligible(n:number){return !!props.model.lapsData[n]?.length}
function canJoin(i:number,n:number){
  const s=pair.value?.[i]
  return !!s&&s.model.id===props.model.id&&s.second==null&&localSide(n)<0&&eligible(n)
    &&Math.abs(s.n-n)===1&&[n,s.n].every(k=>props.model.stints.some(t=>t.number===k&&t.type==='R'))
}
function focusRow(n:number){
  void nextTick(()=>choices.value?.querySelector<HTMLButtonElement>('[data-op="view-'+n+'"]')?.focus({preventScroll:true}))
}
function remember(){
  if(pair.value)changes.value=[...changes.value.slice(-19),{value:pair.value,laps:showLaps.value}]
}
function undo(){
  const last=changes.value.at(-1)
  if(!last)return
  changes.value=changes.value.slice(0,-1)
  pair.value=last.value
  showLaps.value=last.laps
}
function assign(i:0|1,n:number,op:'set'|'add'|'remove'){
  if(!pair.value||!eligible(n))return
  const side=pair.value[i]
  let next=localSlot(n)
  if(op==='remove'){
    if(side.second==null||localSide(n)!==i)return
    next=localSlot(side.n===n?side.second:side.n)
  }else if(op==='add'){
    if(!canJoin(i,n))return
    next={...localSlot(Math.min(n,side.n)),second:Math.max(n,side.n)}
  }else if(localSide(n)!==-1)return
  remember()
  pair.value=i===0?[next,pair.value[1]]:[pair.value[0],next]
  showLaps.value=false
  focusRow(n)
}
function view(n:number){
  if(pair.value)saved.value={value:pair.value,scroll:scroll.value?.scrollTop??0,laps:showLaps.value}
  pair.value=null
  choosing.value=false
  emit('select',n)
}
function resume(){
  const last=saved.value
  if(!last)return
  pair.value=last.value
  saved.value=null
  showLaps.value=last.laps
  void nextTick(()=>{if(scroll.value)scroll.value.scrollTop=last.scroll})
}
function swap(){if(pair.value){remember();pair.value=[pair.value[1],pair.value[0]]}}
const candidates = computed(()=> {
  const model = preview.value ?? props.model
  return model.stints.filter(s=> (model.id!==anchor.value.model.id || !numbers(anchor.value).includes(s.number)) && model.lapsData[s.number]?.length)
})
const category = computed(()=>props.game==='acc' ? comparisonClass(props.car) : undefined)
let version = 0
function resetPicker(history=false) {
  version++
  busy.value = failed.value = false
  preview.value = null
  remote.value = history
}
function dismiss() { pick.value=false; resetPicker() }
function finish() {
  dismiss()
  saved.value=null;changes.value=[];choosing.value=false;showLaps.value=false
  pair.value=null
  emit('clear')
  void nextTick(()=>openButton.value?.focus({preventScroll:true}))
}
watch(()=>props.model.id,finish)
async function browse(id:string) {
  const requestId=++version
  busy.value=true
  failed.value=false
  const next=await props.load(id).catch(()=>null)
  if (version!==requestId) return
  busy.value=false
  if (!next) failed.value=true
  else preview.value=next
}
function choose(n:number) {
  const left=anchor.value
  const next=preview.value??props.model
  if(preview.value){emit('commit',next.id);changes.value=[]}
  else if(pair.value)remember()
  else {changes.value=[];emit('clear')}
  choosing.value=false;showLaps.value=false;saved.value=null
  pair.value=[{...left,history:left.model.id===props.other.id?props.history:left.history},{n,model:next,history:props.history}]
  dismiss()
  void nextTick(()=>changeButton.value?.focus({preventScroll:true}))
}

const ms = (n?:number|null)=>n&&n>0 ? (n>600000?duration(n):formatLapTime(n)) : '—'
const signed = (n:number|null)=>n===null?'—':(n>0?'+':'')+(n/1000).toFixed(3)
const fuel = (n:number)=>Number.isFinite(n)&&n>0?Number(n.toFixed(1))+' L':'—'
const pad = (n:number)=>String(n).padStart(2,'0')
const kind = (t:string)=>t==='Q'?(it.value?'Qualifica':'Qualifying'):t==='R'?(it.value?'Gara':'Race'):t
const temps = (s:Reviewed,key:'airTemp'|'roadTemp')=>{
  const values = s.rows.map(l=>l[key]).filter((v): v is number=>typeof v==='number'&&Number.isFinite(v))
  return values.length ? Math.round(values.reduce((sum,n)=>sum+n,0)/values.length)+'°' : '—'
}
const grip = (s:Reviewed)=>[...new Set(s.rows.map(l=>l.grip).filter(Boolean))].join(' / ')||'—'
const averageHelp=ref(false)
const expanded=ref<number|null>(null)
const first=ref(0),last=ref(0)
const historyOpen=ref<boolean|null>(null),fits=ref(false)
const aside=ref<HTMLElement|null>(null),refs=ref<HTMLElement|null>(null)
const hasHistory=computed(()=>!b.value&&!!(a.value?.ref||a.value?.correction?.historicMs||a.value?.avgRef))
const open=computed(()=>historyOpen.value??fits.value)
const boardHeight=ref(0)
const labels=['A','B'] as const
function rowGap(i:number,k?:number){
  const x=a.value,y=b.value
  if(!x?.clean[i]||!y?.clean[i])return null
  return k==null?difference(x.rows[i]?.lap_time_ms,y.rows[i]?.lap_time_ms):difference(sector(x,i,k),sector(y,i,k))
}
function sector(s:Reviewed,i:number,k:number){
  const r=s.rows[i],v=r?.sector_times_ms?.[k]
  return r?.sectorsReliable!==false&&v&&v>0?v:null
}
function segment(s:Reviewed,i:number,k:number){
  const v=sector(s,i,k)
  return v?(v/1000).toFixed(3):'—'
}
function fuelAt(s:Reviewed,i:number){
  const v=s.rows[i]?.fuel
  return v!=null&&Number.isFinite(v)?v.toFixed(1):'—'
}
function names(i:number){return blocks.value[i]?.map(v=>pad(v.stint.number)).join(' + ')}
function fuels(i:number){return blocks.value[i]?.map(v=>fuel(v.stint.fuelStart)).join(' / ')}
function updateRange(){
  const el=scroll.value
  if(!el||strategy.value){first.value=last.value=0;return}
  const top=el.getBoundingClientRect().top+(el.querySelector('thead')?.offsetHeight??0)
  const bottom=el.getBoundingClientRect().bottom
  let start=0,end=0
  for(const row of Array.from(el.querySelectorAll<HTMLElement>('.lap-row'))){
    const box=row.getBoundingClientRect()
    if(box.top>=bottom)break
    if(box.top+box.height/2>=top&&box.top+box.height/2<=bottom){start ||= Number(row.dataset.lap);end=Number(row.dataset.lap)}
  }
  first.value=start;last.value=end
}
function measure(){
  const el=board.value
  if(!el?.offsetWidth)return
  let offset=window.scrollY
  for(let parent=el.parentElement;parent&&parent!==document.body;parent=parent.parentElement)offset+=parent.scrollTop
  boardHeight.value=Math.max(510,window.innerHeight-el.getBoundingClientRect().top-offset-18)
  if(aside.value&&refs.value)fits.value=window.innerWidth>=1191&&refs.value.offsetTop+refs.value.scrollHeight<=aside.value.clientHeight
  updateRange()
}
let observer:ResizeObserver|undefined
onMounted(()=>{
  measure()
  if(typeof ResizeObserver!=='undefined'){
    observer=new ResizeObserver(measure)
    if(board.value)observer.observe(board.value)
  }
  window.addEventListener('resize',measure)
})
watch([scroll,aside,refs],(next,old)=>{
  for(const el of old)if(el)observer?.unobserve(el)
  for(const el of next)if(el)observer?.observe(el)
  measure()
},{flush:'post'})
onBeforeUnmount(()=>{observer?.disconnect();window.removeEventListener('resize',measure)})
watch(comparisonKey,()=>{averageHelp.value=false;expanded.value=null;historyOpen.value=null})
watch([expanded,showLaps,averageHelp,hasHistory,longest],()=>nextTick(measure))
const different = computed(()=>a.value && b.value && (a.value.model.car!==b.value.model.car || temps(a.value,'airTemp')!==temps(b.value,'airTemp') || temps(a.value,'roadTemp')!==temps(b.value,'roadTemp') || grip(a.value)!==grip(b.value)))
const inspectable = computed(()=>{
  const local=sides.value.find(s=>s.model.id===props.model.id)
  return local?.rows.find((l,i)=>local.clean[i]&&props.canOpen(l)&&l.lap_time_ms===local.bestMs)
})
const tone=(v:number|null)=>v==null||v===0?'':v>0?'loss':'gain'
</script>
<template>
  <div v-if="a" ref="board" class="rc-stint-board review board" :class="{duo:b}" :style="{'--available':boardHeight+'px'}">
    <Transition name="pair-slide" @after-enter="measure" @after-leave="measure">
      <div v-if="b" class="pair-space"><div class="pair-clip"><div class="pair">
        <div v-for="(s,i) in sides" :key="i + comparisonKey" class="identity">
          <b>{{ labels[i] }}</b><img v-if="logo(s.model.car)" :src="logo(s.model.car)" alt="">
          <span><strong>Stint {{ names(i) }} · {{ fuels(i) }}</strong>
          <small :title="s.model.car">{{ s.count }} {{ it?'giri':'laps' }} · {{ s.model.car }} <template v-if="s.model.id!==model.id">· {{ s.model.date }} {{ s.model.time }}</template></small></span>
        </div>
        <div class="actions">
          <button ref="changeButton" @click="pick=true">{{ it?'Cambia B':'Change B' }}</button>
          <button data-op="swap" @click="swap">⇄ {{ it?'Inverti':'Swap' }}</button>
          <button data-op="close" @click="finish">{{ it?'Chiudi confronto':'Close comparison' }} ×</button>
        </div>
      </div></div></div>
    </Transition>
    <div class="panes">
      <section class="stints">
        <h3>Stint <small>{{ model.stints.length }}</small><button v-if="b&&changes.length" data-op="undo" @click="undo">↶ {{ it?'Annulla':'Undo' }}</button></h3>
        <div ref="choices" class="choices">
          <div class="entry labels"><div class="stint-row"><span>#</span><span>{{ it?'Tipo':'Type' }}</span><span>{{ it?'Litri':'Fuel' }}</span><span>{{ it?'Giri':'Laps' }}</span></div>
            <template v-if="b"><b class="blue">A</b><b class="gold">B</b></template>
          </div>
          <div v-for="s in model.stints" :key="s.number" class="entry" :data-side="labels[localSide(s.number)]">
            <button class="stint-row" :data-op="'view-'+s.number" :aria-pressed="!b&&number===s.number" :title="(it?'Apri stint ':'View stint ')+s.number" @click="choosing&&number!==s.number&&eligible(s.number)?choose(s.number):view(s.number)">
              <span>{{ pad(s.number) }}</span><strong :class="s.type">{{ kind(s.type) }}</strong><span>{{ fuel(s.fuelStart) }}</span><span>{{ s.laps }}</span>
            </button>
            <template v-if="pair">
              <div v-for="i in ([0,1] as const)" :key="i" class="slot" :class="i?'right':'left'">
                <template v-if="localSide(s.number)===i">
                  <button v-if="pair[i].second!=null" class="filled" :data-op="'remove-'+i+'-'+s.number" :aria-label="(it?'Rimuovi stint ':'Remove stint ')+s.number+' · '+labels[i]" @click="assign(i,s.number,'remove')">{{ labels[i] }}{{ pair[i].n===s.number?1:2 }} ×</button>
                  <span v-else class="filled">{{ labels[i] }}</span>
                </template>
                <template v-else-if="localSide(s.number)<0&&eligible(s.number)">
                  <button :data-op="'set-'+i+'-'+s.number" :aria-label="(it?'Sostituisci ':'Replace ')+labels[i]+' · Stint '+s.number" :title="(it?'Sostituisci ':'Replace ')+labels[i]+' · Stint '+s.number" @click="assign(i,s.number,'set')">{{ labels[i] }}</button>
                  <button v-if="canJoin(i,s.number)" class="add" :data-op="'add-'+i+'-'+s.number" :aria-label="(it?'Aggiungi stint ':'Add stint ')+s.number+' · '+labels[i]" :title="(it?'Aggiungi stint ':'Add stint ')+s.number+' · '+labels[i]" @click="assign(i,s.number,'add')">+{{ labels[i] }}</button>
                </template>
              </div>
            </template>
            <template v-else-if="choosing">
              <b v-if="s.number===number" class="blue">A</b>
              <button v-else-if="eligible(s.number)" class="gold" :data-op="'pick-'+s.number" @click="choose(s.number)">{{ it?'Scegli B':'Select B' }}</button>
            </template>
          </div>
        </div>
        <small v-if="b" class="switch-hint">{{ it?'A / B sostituisci · +A / +B aggiungi · × rimuovi':'A / B replace · +A / +B add · × remove' }}</small>
        <div v-else class="rail-tools">
          <button v-if="model.stints.length>1" ref="openButton" data-op="start" class="action" @click="choosing=!choosing">{{ choosing?(it?'Annulla':'Cancel'):(it?'Confronta stint':'Compare stints') }}</button>
          <button v-if="saved" class="action" data-op="resume" @click="resume">{{ it?'Riprendi confronto':'Resume comparison' }}</button>
          <button class="sub external" @click="resetPicker(true);pick=true">{{ it?'Altre sessioni':'Other sessions' }} ›</button>
          <button v-if="!saved" class="sub" @click="emit('advanced')">{{ it?'Gestisci giri':'Manage laps' }} ›</button>
        </div>
      </section>
      <section :key="comparisonKey" class="laps">
        <h3>{{ strategy?(it?'Confronto strategie':'Strategy comparison'):b?(it?'Giri a confronto':'Lap comparison'):'Stint '+pad(a.stint.number)+' · '+kind(a.stint.type) }}
          <button v-if="multi" data-op="laps" @click="showLaps=!showLaps">{{ strategy?(it?'Vedi tutti i giri':'All laps'):(it?'Vedi strategie':'Strategies') }} ›</button>
          <small v-else>{{ b?common+(it?' in comune · ':' shared · ')+comparable+(it?' confrontabili':' comparable'):fuel(a.stint.fuelStart)+' · '+a.count+(it?' giri':' laps') }}</small>
        </h3>
        <div :key="String(strategy)" ref="scroll" class="scroll" tabindex="0" :aria-label="it?'Tempi':'Times'" @scroll.passive="updateRange">
          <table v-if="strategy" class="strategy">
            <thead><tr><th></th><th class="blue">A</th><th>A − B</th><th class="gold">B</th></tr></thead>
            <tbody>
              <template v-for="n in [0,1]" :key="n">
                <tr v-for="(label,k) in [n?(it?'Secondo stint':'Second stint'):(it?'Primo stint':'First stint'),it?'Carburante':'Fuel',it?'Durata':'Duration']" :key="k">
                  <td>{{ label }}</td>
                  <template v-for="(group,i) in blocks" :key="i">
                    <td v-if="i"></td><td><template v-if="group[n]">
                      <template v-if="!k"><b :class="i?'gold':'blue'">{{ labels[i] }}{{ n+1 }}</b> · Stint {{ pad(group[n]!.stint.number) }}</template>
                      <template v-else-if="k===1">{{ fuel(group[n]!.stint.fuelStart) }}</template>
                      <template v-else>{{ complete(group[n]!)?duration(group[n]!.durationMs):'—' }} · {{ group[n]!.count }} {{ it?'giri':'laps' }}</template>
                    </template></td>
                  </template>
                </tr>
              </template>
              <tr class="total"><td>{{ total?(it?'Totale in pista':'Track time'):pace?(it?'Passo medio':'Average pace'):'Best' }}</td><td class="blue">{{ resultTime(result[0]) }}</td><td>{{ signed(delta) }}</td><td class="gold">{{ resultTime(result[1]) }}</td></tr>
            </tbody>
          </table>
          <table v-else><thead><tr><th>{{ it?'Giro':'Lap' }}</th>
            <th :class="{blue:b}">{{ it?'Tempo':'Time' }} {{ b?'A':'' }}</th>
            <template v-if="b"><th>A − B</th><th class="gold">{{ it?'Tempo':'Time' }} B</th></template><th v-else>{{ it?'Dal best':'To best' }}</th>
            <th v-for="k in 3" :key="k">{{ b?'Δ ':'' }}S{{ k }}</th>
            <th v-if="!b">{{ it?'Litri':'Fuel' }}</th><th v-else></th>
          </tr></thead>
          <tbody><template v-for="n in longest" :key="n">
            <tr class="lap-row" :data-lap="n" :class="{best:!b&&a.clean[n-1]&&a.rows[n-1]?.lap_time_ms===a.bestMs}">
              <td>{{ b?pad(n):a.rows[n-1]?.lap }}</td>
              <template v-for="(s,i) in sides" :key="i">
                <td v-if="i" class="diff" :class="tone(rowGap(n-1))">{{ n<=common?signed(rowGap(n-1)):'' }}</td>
                <td :class="{purple:s.clean[n-1]&&s.rows[n-1]?.lap_time_ms===s.bestMs,loss:!s.clean[n-1]}">
                  <template v-if="s.rows[n-1]">
                    <button v-if="s.model.id===model.id&&canOpen(s.rows[n-1]!)" class="plain" :title="it?'Apri in telemetria':'Open telemetry'" @click="emit('open',s.rows[n-1]!)">{{ ms(s.rows[n-1]!.lap_time_ms) }}</button>
                    <strong v-else>{{ ms(s.rows[n-1]!.lap_time_ms) }}</strong>
                    <small v-if="!s.clean[n-1]">{{ s.rows[n-1]?.pit?' PIT':s.rows[n-1]?.pitOut?' OUT':' ×' }}</small><small v-else-if="s.rows[n-1]?.lap_time_ms===s.bestMs"> ★</small>
                  </template>
                  <small v-else-if="n===common+1" class="end">{{ it?'Fine':'End' }} {{ labels[i] }}</small>
                </td>
              </template>
              <td v-if="!b">{{ !a.clean[n-1]?'—':a.rows[n-1]?.lap_time_ms===a.bestMs?'Best':signed(difference(a.rows[n-1]?.lap_time_ms,a.bestMs)) }}</td>
              <td v-for="k in [0,1,2]" :key="k" :class="b?tone(rowGap(n-1,k)):{purple:a.clean[n-1]&&a.sectors[k]===a.rows[n-1]?.sector_times_ms?.[k]&&a.rows[n-1]?.sectorsReliable!==false}">
                {{ b?(n<=common?signed(rowGap(n-1,k)):''):segment(a,n-1,k) }}
              </td>
              <td v-if="!b">{{ fuelAt(a,n-1) }}</td>
              <td v-else><button :aria-expanded="expanded===n" :aria-label="(it?'Dettagli giro ':'Lap details ')+n" @click="expanded=expanded===n?null:n">{{ expanded===n?'⌃':'⌄' }}</button></td>
            </tr>
            <template v-if="b&&expanded===n"><tr v-for="(s,i) in sides" :key="i" class="detail">
              <template v-if="s.rows[n-1]"><td :class="i?'gold':'blue'">{{ labels[i] }}</td><td colspan="3">{{ fuelAt(s,n-1) }}{{ fuelAt(s,n-1)==='—'?'':' L' }}</td><td v-for="k in [0,1,2]" :key="k">{{ segment(s,n-1,k) }}</td><td></td></template>
            </tr></template>
          </template></tbody></table>
        </div>
        <footer><span v-if="!strategy&&last&&(first>1||last<longest)">{{ it?'Righe':'Rows' }} {{ first }}–{{ last }} / {{ longest }}</span>
          <span v-if="strategy">{{ total?(it?'Giri cronometrati, soste escluse':'Timed laps, stops excluded'):pace?(hasPit?(it?'Passo senza giri box':'Pace excluding pit laps'):(it?'Passo sui giri validi':'Pace across clean laps')):(it?'Qualifica · confronto sul miglior giro':'Qualifying · best lap comparison') }}</span>
          <button v-if="inspectable" class="plain" @click="emit('open',inspectable)">{{ it?'Apri in telemetria':'Open telemetry' }}{{ b?(a.model.id===model.id?' · A':' · B'):'' }} ›</button>
        </footer>
        <small v-if="different" class="notice">{{ it?'Vettura o condizioni diverse':'Different cars or conditions' }}</small>
      </section>
      <aside ref="aside" :key="'summary-'+comparisonKey">
        <h3>{{ multi?(it?'Strategie':'Strategies'):(it?'Prestazioni':'Performance') }}</h3>
        <div v-if="b&&delta!=null" class="result" :class="{winner:delta>0}" role="status">
          <small>{{ total?(it?'Totale in pista · soste escluse':'Track time · stops excluded'):pace?(it?'Passo medio':'Average pace'):(it?'Miglior giro valido':'Best clean lap') }}</small>
          <small v-if="includesInvalid">{{ it?' · inclusi giri non validi':' · includes invalid laps' }}</small>
          <strong>{{ delta===0?(it?'Parità':'Tie'):(delta>0?'B':'A')+(it?' più veloce di ':' faster by ')+(Math.abs(delta)/1000).toFixed(3)+' s' }}</strong>
        </div>
        <small v-if="b&&delta==null">{{ pace?(it?'Per il passo servono 5 giri puliti per lato.':'Pace requires 5 clean laps per side.'):(it?'Mancano giri validi per il confronto.':'Not enough valid laps to compare.') }}</small>
        <div v-if="!b&&a.bestMs" class="result"><small>{{ it?'Miglior giro':'Best lap' }} · G{{ bestLap }}</small><strong class="purple">{{ ms(a.bestMs) }}</strong></div>
        <table>
          <thead v-if="b"><tr><th></th><th class="blue">A</th><th class="gold">B</th></tr></thead>
          <tbody>
            <tr v-if="b"><td>Best</td><td v-for="(s,i) in sides" :key="i">{{ ms(s.bestMs) }}</td></tr>
            <tr v-if="!a.q&&!b?.q"><td>{{ it?'Passo medio':'Average pace' }} <button class="avg-info" :aria-label="it?'Come si calcola la media':'How the average works'" :aria-expanded="averageHelp" @click="averageHelp=!averageHelp" @keydown.esc="averageHelp=false">i</button></td><td v-for="(s,i) in sides" :key="i">{{ ms(s.avgMs) }}</td></tr>
            <tr v-if="averageHelp"><td :colspan="sides.length+1" class="help" role="status">{{ it?'La media richiede almeno 5 giri puliti.':'Average requires at least 5 clean laps.' }}</td></tr>
            <tr><td>{{ it?'Giri validi':'Clean laps' }}</td><td v-for="(s,i) in sides" :key="i">{{ s.validLapsCount }} / {{ s.count }}</td></tr>
          </tbody>
        </table>
        <h3>{{ it?'Condizioni':'Conditions' }}</h3>
        <table class="conditions"><tbody>
          <tr v-if="b"><td>{{ it?'Litri iniziali':'Start fuel' }}</td><td v-for="(_,i) in sides" :key="i">{{ fuels(i) }}</td></tr>
          <tr v-if="sides.some(s=>temps(s,'airTemp')!=='—'||temps(s,'roadTemp')!=='—')"><td>{{ it?'Aria / pista':'Air / track' }}</td><td v-for="(s,i) in sides" :key="i">{{ temps(s,'airTemp') }} / {{ temps(s,'roadTemp') }}</td></tr>
          <tr v-if="sides.some(s=>grip(s)!=='—')"><td>Grip</td><td v-for="(s,i) in sides" :key="i">{{ grip(s) }}</td></tr>
        </tbody></table>
        <template v-if="hasHistory">
          <button class="history" :aria-expanded="open" @click="historyOpen=!open">{{ it?'Storico e potenziale':'History and potential' }} <span>{{ open?'−':'+' }}</span></button>
          <div ref="refs" :class="{collapse:!open}" :aria-hidden="!open"><table><tbody>
            <tr v-if="a.correction?.historicMs"><td>Best {{ it?'storico':'history' }} {{ a.correction.historicTempRounded!=null?'· '+a.correction.historicTempRounded+'°C':'' }}</td><td>{{ ms(a.correction.historicMs) }}</td></tr>
            <tr v-if="a.ref"><td>{{ it?'Best stimato':'Estimated best' }}</td><td>{{ ms(a.ref) }}</td></tr>
            <tr v-if="a.ref&&a.bestMs"><td>{{ it?'Dal best stimato':'To estimate' }}</td><td :class="tone(a.bestMs-a.ref)">{{ signed(a.bestMs-a.ref) }}</td></tr>
            <tr v-if="a.avgRef"><td>{{ it?'Passo stimato':'Estimated pace' }}</td><td>{{ ms(a.avgRef) }}</td></tr>
            <tr v-if="a.avgRef&&a.avgMs"><td>{{ it?'Dal passo stimato':'To pace estimate' }}</td><td :class="tone(a.avgMs-a.avgRef)">{{ signed(a.avgMs-a.avgRef) }}</td></tr>
          </tbody></table></div>
        </template>
      </aside>
    </div>
    <StintPlot :key="comparisonKey" :sides="sides" :it="it" :range="strategy?undefined:[first,last]" :cuts="blocks.map(g=>g.length>1?g[0]!.count:0)"/>
    <UiSessionPickerModal :is-open="pick" :current-track="model.track" :current-track-id="trackId" :game-id="game" :exclude-session-id="sessionId" :category="category" :show-library="remote&&!preview&&!busy" :stint-title="it?'Scegli lo stint B':'Choose stint B'" @close="dismiss" @select="browse">
      <div class="rc-stint-board review chooser">
        <div class="identity"><b>A</b><span>Stint {{ pad(a.stint.number) }} · {{ kind(a.stint.type) }} · {{ fuel(a.stint.fuelStart) }}<template v-if="remote || a.model.id!==model.id"> · {{ a.model.car }}</template></span></div>
        <div class="actions"><button :aria-pressed="!remote" @click="resetPicker()">{{ it?'Questa sessione':'This session' }}</button><button :aria-pressed="remote" @click="resetPicker(true)">{{ it?'Altre sessioni':'Other sessions' }} {{ category }}</button></div>
        <p v-if="busy">{{ it?'Caricamento…':'Loading…' }}</p>
        <p v-if="failed" role="alert">{{ it?'Sessione non disponibile o incompatibile.':'Session unavailable or incompatible.' }}</p>
        <template v-if="!remote||preview">
          <button v-if="preview" class="sub" @click="resetPicker(true)">← {{ preview.car }} · {{ preview.date }} {{ preview.time }}</button>
          <div class="options">
            <div class="option labels"><span>Stint</span><span>{{ it?'Tipo':'Type' }}</span><span>{{ it?'Inizio':'Start' }}</span><span>{{ it?'Giri puliti':'Clean laps' }}</span><span>Best / {{ it?'media':'average' }}</span></div>
            <button v-for="s in candidates" :key="s.number" class="option session-row" @click="choose(s.number)"><span>{{ pad(s.number) }}</span><b :class="s.type">{{ kind(s.type) }}</b><span>{{ fuel(s.fuelStart) }}</span><span>{{ s.validLapsCount }}</span><strong>{{ s.type==='Q'||!s.avgMs?'Best '+ms(s.bestMs):(it?'Media ':'Avg ')+ms(s.avgMs) }}</strong></button>
            <p v-if="!candidates.length">{{ it?'Nessun altro stint disponibile.':'No other stints available.' }}</p>
          </div>
        </template>
      </div>
    </UiSessionPickerModal>
  </div>
</template>
