<script setup lang="ts">
import './stintBoard.scss'
import { useStintLayout } from './useStintLayout'
import { usePublicPath } from '~/composables/usePublicPath'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { formatLapTime } from '~/utils/telemetryFormat'
import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { completedInvalid, sessionFastest, reviewStint, combineStints, comparisonClass, type StintHistory, type Reviewed } from '~/services/session-detail/stintReview'
import type { SessionDisplayModel, SessionDisplayLap } from '~/types/sessionDisplayModel'
import StintPlot from './StintPlot.vue'
import { useI18n } from '~/i18n'
const props = defineProps<{
  model: SessionDisplayModel
  other: SessionDisplayModel
  number: number
  enableStrategy?: boolean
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
const pick = ref(false)
const railArrival = ref<'open'|'split'|'replace'>('open')

const busy = ref(false)
const failed = ref(false)

// Keep the names of the two visible sides independent of the session that opened the page.
type Slot = { n:number; second?:number; model:SessionDisplayModel; history:StintHistory }
const pair = shallowRef<[Slot,Slot]|null>(null)
const fastest = computed(() => sessionFastest(props.model))
const bestLabel = computed(() => it.value ? 'Miglior giro sessione' : 'Session best lap')
const root = computed<Slot>(()=>({n:props.number,model:props.model,history:props.history}))
const remoteSlot = computed(()=>pair.value?.find(side=>side.model.id!==props.model.id))
const remoteIndex = computed(()=>pair.value?.[0].model.id!==props.model.id ? 0 : 1)
const anchor = computed(()=>pair.value?.find(side=>side.model.id===props.model.id) ?? root.value)
type Pair = [Slot,Slot]
const activeSide=(n:number)=>pair.value?localSide(n):props.number===n?0:-1
function railSide(n:number,external:boolean){
  return external ? (remoteSlot.value?.n===n ? remoteIndex.value : -1) : activeSide(n)
}
function slotLabel(i:0|1,n:number,external=false){
  const close=i===1&&railSide(n,external)===1
  const action=close?(it.value?'Chiudi confronto':'Close comparison'):(it.value?'Imposta ':'Set ')+labels[i]
  return action+' · Stint '+n
}
function selectSide(i:0|1,n:number){
  if(!eligible(n))return
  if(i===1&&activeSide(n)===1){closeComparison();return}
  if(activeSide(n)!==-1)return
  if(pair.value)assign(i,n,'set')
  else if(i===0)view(n)
  else if(eligible(props.number))choose(n)
}
function closeComparison(){
  const local=pair.value?.find(side=>side.model.id===props.model.id)
  finish()
  if(local){emit('select',local.n);focusRow(local.n)}
}
const showLaps=ref(false)
const { scroll, board, choices, remoteSelection, aside, refs, boardHeight, revealDetails, measure, settlePair } = useStintLayout()
const saved=shallowRef<{value:Pair;scroll:number;laps:boolean}|null>(null)
const remoteBest=computed(()=>remoteSlot.value ? sessionFastest(remoteSlot.value.model) : null)
const rails=computed(()=>{
  const current={session:props.model,best:fastest.value,external:false}
  if(!remoteSlot.value || !remoteBest.value)return [current]
  return [current,{session:remoteSlot.value.model,best:remoteBest.value,external:true}]
})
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
// Keep the single-stint workspace mounted. Comparison has a different schema.
const viewKey=computed(()=>b.value?comparisonKey.value:'single')
const comparisonKey=computed(()=>JSON.stringify(slots.value.map(s=>[s.model.id,...numbers(s)])))
const longest=computed(()=>Math.max(...sides.value.map(s=>s.count),0))
const common=computed(()=>Math.min(...sides.value.map(s=>s.count)))
const complete=(s:Reviewed)=>s.rows.every(r=>r.lap_time_ms>0&&Number.isFinite(r.lap_time_ms)&&(!r.completeness||r.completeness==='complete'))
const equal=computed(()=>a.value?.count===b.value?.count&&sides.value.every(s=>s.count>0&&complete(s)))
const hasPit=computed(()=>sides.value.some(s=>s.rows.some(r=>r.pit||r.pitOut)))
const total=computed(()=>multi.value&&equal.value&&!hasPit.value&&sides.value.every(s=>s.stint.type==='R'))
const includesInvalid=computed(()=>total.value&&sides.value.some(s=>s.validLapsCount<s.count))
const pace=computed(()=>multi.value&&!total.value&&!sides.value.some(s=>s.q))
const result=computed(()=>sides.value.map(s=>total.value?s.durationMs:pace.value?s.avgMs:s.bestMs))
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
  pair.value=i===0?[next,pair.value[1]]:[pair.value[0],next]
  showLaps.value=false
  focusRow(n)
}
function view(n:number){
  if(pair.value)saved.value={value:pair.value,scroll:scroll.value?.scrollTop??0,laps:showLaps.value}
  pair.value=null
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
function swap(){if(pair.value){pair.value=[pair.value[1],pair.value[0]]}}
function changeRemote(n:number,index:0|1=remoteIndex.value) {
  const slot = remoteSlot.value
  if(!slot || !pair.value || !slot.model.lapsData[n]?.length)return
  const next={...slot,n}
  pair.value=index===0?[next,anchor.value]:[anchor.value,next]
}
function selectRail(i:0|1,n:number,external:boolean){
  if(!external)return selectSide(i,n)
  if(i===1 && railSide(n,true)===1)return closeComparison()
  changeRemote(n,i)
}
const category = computed(()=>props.game==='acc' ? comparisonClass(props.car) : undefined)
let version = 0
function resetPicker() {
  version++
  busy.value = failed.value = false

}
function dismiss() { pick.value=false; resetPicker() }
function finish() {
  dismiss()
  saved.value=null;showLaps.value=false
  pair.value=null
  emit('clear')
}
watch(()=>props.model.id,finish)
async function browse(id:string) {
  if(busy.value)return
  const requestId=++version
  busy.value=true
  failed.value=false
  const next=await props.load(id).catch(()=>null)
  if (version!==requestId) return
  busy.value=false
  const n=next && (sessionFastest(next).numbers[0] ??
    next.stints.find(s=>next.lapsData[s.number]?.length)?.number)
  if(!next || n==null){failed.value=true;return}
  railArrival.value=remoteSlot.value?'replace':pair.value?'split':'open'
  const index=remoteSlot.value ? remoteIndex.value : 1
  const local=anchor.value
  const selected={n,model:next,history:props.history}
  emit('commit',next.id)
  pair.value=index===0?[selected,local]:[local,selected]
  showLaps.value=false
  saved.value=null
  dismiss()
  await nextTick()
  const row=remoteSelection()
  row?.focus({preventScroll:true})
  if(window.matchMedia?.('(max-width:1190px)').matches)row?.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'instant'})
  settlePair()
}
function choose(n:number) {
  emit('clear')
  showLaps.value=false
  saved.value=null
  pair.value=[root.value,localSlot(n)]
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
const hasConditions = computed(() => sides.value.some(s =>
  temps(s,'airTemp') !== '—' || temps(s,'roadTemp') !== '—' || grip(s) !== '—'))
const hoveredLap = ref<number | null>(null)
const selectedLap = ref<number | null>(null)
const activeLap = computed(() => hoveredLap.value ?? selectedLap.value)
function previewLap(n: number | null) {
  selectedLap.value = null
  hoveredLap.value = n
}
async function selectPlotLap(n: number, deferScroll = false) {
  selectedLap.value = n
  if (deferScroll) return
  if (strategy.value) showLaps.value = true
  await nextTick()
  const pane = scroll.value
  const row = pane?.querySelector<HTMLElement>('[data-lap="' + n + '"]')
  if (!pane || !row) return
  const rect = row.getBoundingClientRect()
  const box = pane.getBoundingClientRect()
  const header = pane.querySelector('thead')?.getBoundingClientRect().height ?? 0
  if (rect.top < box.top + header || rect.bottom > box.bottom) {
    pane.scrollTop += rect.top - box.top - (pane.clientHeight + header - rect.height) / 2
  }
}
const averageHelp=ref(false)
const expanded=ref<number|null>(null)
const hasHistory=computed(()=>!b.value&&!!(a.value?.ref||a.value?.correction?.historicMs||a.value?.avgRef))
const labels=['A','B'] as const
// Timed invalid and pit laps can be read against the clean best, but never set it.
function gapToBest(s:Reviewed,i:number){
  const lap=s.rows[i]
  if(!lap||!s.bestMs||!Number.isFinite(lap.lap_time_ms)||lap.lap_time_ms<=0)return '—'
  if(lap.completeness&&lap.completeness!=='complete')return '—'
  if(!s.clean[i]&&!lap.pit&&!lap.pitOut&&lap.validity&&lap.validity!=='invalid')return '—'
  if(s.clean[i]&&lap.lap_time_ms===s.bestMs)return '—'
  return signed(lap.lap_time_ms-s.bestMs)
}
// A recorded invalid lap is useful for raw deltas, never for best or pace.
function timedLap(s:Reviewed,i:number){
  const r=s.rows[i]
  return r&&!r.pit&&!r.pitOut&&(!r.completeness||r.completeness==='complete')
    &&Number.isFinite(r.lap_time_ms)&&r.lap_time_ms>0&&(s.clean[i]||completedInvalid(r))
}
function rowGap(i:number,k?:number){
  const x=a.value,y=b.value
  if(!x||!y||!timedLap(x,i)||!timedLap(y,i))return null
  return k==null?difference(x.rows[i]?.lap_time_ms,y.rows[i]?.lap_time_ms):difference(sector(x,i,k),sector(y,i,k))
}
function toggleLap(n:number){
  expanded.value=expanded.value===n?null:n
}
function fasterSector(n:number,k:number,side:number){
  const gap=rowGap(n-1,k)
  return gap!=null&&(side===0?gap<0:gap>0)
}
function sector(s:Reviewed,i:number,k:number){
  const r=s.rows[i],v=r?.sector_times_ms?.[k]
  return r?.sectorsReliable!==false&&v&&Number.isFinite(v)&&v>0?v:null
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
watch(comparisonKey,()=>{
  averageHelp.value=false
  expanded.value=null
  selectedLap.value=hoveredLap.value=null
  if(scroll.value)scroll.value.scrollTop=0
  if(refs.value)refs.value.scrollTop=0
  void nextTick(measure)
})
// Animate only changed values. Never interpolate timing numbers.
watch(()=>props.number,async()=>{
  if(pair.value||!board.value||!board.value.animate||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const cells=Array.from(board.value.querySelectorAll<HTMLElement>('.summary td:last-child'))
  const old=cells.map(cell=>cell.textContent)
  await nextTick()
  if(!board.value||pair.value)return
  const fade=(el:HTMLElement)=>el.animate([{opacity:.32},{opacity:1}],{duration:270,easing:'cubic-bezier(.3,0,.25,1)'})
  const rows=scroll.value?.querySelector<HTMLElement>('tbody')
  if(rows)fade(rows)
  cells.forEach((cell,i)=>{if(cell.isConnected&&old[i]!==cell.textContent)fade(cell)})
})
watch([expanded,showLaps,hasHistory,longest],()=>nextTick(measure))
const comparisonNote = computed(() => {
  const left = a.value, right = b.value
  if (!left || !right) return ''
  const cars = left.model.car !== right.model.car
  const conditions = temps(left,'airTemp') !== temps(right,'airTemp')
    || temps(left,'roadTemp') !== temps(right,'roadTemp') || grip(left) !== grip(right)
  if (cars && conditions) return it.value ? 'Vetture e condizioni diverse' : 'Different cars and conditions'
  if (cars) return it.value ? 'Vetture diverse' : 'Different cars'
  if (conditions) return it.value ? 'Condizioni diverse' : 'Different conditions'
  return ''
})
const inspectable = computed(()=>{
  const local=sides.value.find(s=>s.model.id===props.model.id)
  return local?.rows.find((l,i)=>local.clean[i]&&props.canOpen(l)&&l.lap_time_ms===local.bestMs)
})
const tone=(v:number|null)=>v==null||v===0?'':v>0?'loss':'gain'
</script>
<template>
  <div v-if="a" ref="board" class="rc-stint-board review board" :class="{duo:b}" :style="{'--available':boardHeight+'px'}">
    <Transition name="pair-slide" @after-enter="settlePair" @after-leave="measure">
      <div v-if="b" class="pair-space"><div class="pair-clip"><div class="pair">
        <template v-for="(s,i) in sides" :key="i">
          <div class="identity">
            <b>{{ labels[i] }}</b><img v-if="logo(s.model.car)" :src="logo(s.model.car)" alt="">
            <span :key="i + comparisonKey"><strong>Stint {{ names(i) }} · {{ fuels(i) }}</strong>
            <small :title="s.model.car">{{ s.count }} {{ it?'giri':'laps' }}<span :class="{ 'same-car': sides[0]?.model.car===sides[1]?.model.car }"> · {{ s.model.car }}</span></small></span>
            <div v-if="i===0" class="swap-space">
              <button class="swap-stints" data-op="swap" :aria-label="it?'Inverti A e B':'Swap A and B'" :title="it?'Inverti A e B':'Swap A and B'" @click="swap">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 7h18l-4-4"/><path d="M21 17H3l4 4"/>
                </svg>
              </button>
            </div>
          </div>
        </template>
        <div class="actions">
          <button data-op="close" @click="closeComparison">
            <span>{{ it?'Chiudi confronto':'Close comparison' }}</span>
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 3l10 10M13 3 3 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </button>
        </div>
      </div></div></div>
    </Transition>
    <div class="panes">
      <section class="stints" :class="{split:remoteSlot}" data-scroll-host>
        <div v-for="rail in rails" :key="rail.session.id" class="stint-group" :data-arrival="rail.external ? railArrival : undefined" :class="{'remote-rail':rail.external,reversed:rail.external && remoteIndex===0}">
          <h3>
            <span v-if="remoteSlot" :title="rail.session.car" :role="rail.external?'status':undefined">{{ rail.session.date }} · {{ rail.session.time }}</span>
            <template v-else>Stint <small>{{ model.stints.length }}</small></template>
            <button v-if="!rail.external" class="external" @click="resetPicker();pick=true">{{ remoteSlot?(it?'Cambia sessione':'Change session'):(it?'Altre sessioni':'Other sessions') }} ›</button>
          </h3>
          <div class="choices" data-scroll-port :class="{single:!b,'remote-list':rail.external}">
          <div class="entry labels"><div class="stint-row"><span>#</span><span>{{ it?'Tipo':'Type' }}</span><span>{{ it?'Litri':'Fuel' }}</span><span>{{ it?'Giri':'Laps' }}</span></div>
            <b class="blue">A</b><b class="gold">B</b>
          </div>
          <div v-for="s in rail.session.stints" :key="s.number" class="entry" :data-side="labels[railSide(s.number,rail.external)]">
            <button class="stint-row" :data-op="(rail.external?'remote-':'view-')+s.number"
              :aria-pressed="rail.external?remoteSlot?.n===s.number:!b&&number===s.number"
              :disabled="rail.external&&!rail.session.lapsData[s.number]?.length"
              :title="(rail.external?(it?'Confronta stint ':'Compare stint '):(it?'Apri stint ':'View stint '))+s.number"
              @click="rail.external?changeRemote(s.number):view(s.number)">
              <span class="stint-number">{{ pad(s.number) }}<svg v-if="rail.best.numbers.includes(s.number)" class="session-star" role="img" :aria-label="bestLabel" viewBox="0 0 24 24" fill="currentColor"><title>{{ bestLabel }} · {{ ms(rail.best.ms) }}</title><path d="m12 1 3.2 7 7.8 1-5.7 5.4 1.5 7.6-6.8-3.8L5.2 22l1.5-7.6L1 9l7.8-1Z"/></svg></span><strong :class="s.type">{{ kind(s.type) }}</strong><span>{{ fuel(s.fuelStart) }}</span><span>{{ s.laps }}</span>
            </button>
            <div v-for="i in ([0,1] as const)" :key="i" class="slot" :class="i?'right':'left'">
              <button v-if="!rail.external&&enableStrategy&&pair&&pair[i].second!=null&&localSide(s.number)===i" class="filled" :data-op="'remove-'+i+'-'+s.number" :aria-label="(it?'Rimuovi stint ':'Remove stint ')+s.number" @click="assign(i,s.number,'remove')">{{ labels[i] }}{{ pair[i].n===s.number?1:2 }} ×</button>
              <button v-else :data-op="(rail.external?'remote-set-':'set-')+i+'-'+s.number" :class="{filled:railSide(s.number,rail.external)===i}"
                :aria-pressed="railSide(s.number,rail.external)===i" :aria-label="slotLabel(i,s.number,rail.external)" :title="slotLabel(i,s.number,rail.external)"
                :disabled="!rail.session.lapsData[s.number]?.length||(i===0?railSide(s.number,rail.external)!==-1:railSide(s.number,rail.external)===0||(!pair&&!eligible(number)))"
                @click="selectRail(i,s.number,rail.external)">{{ labels[i] }}</button>
              <button v-if="!rail.external&&enableStrategy&&canJoin(i,s.number)" class="add" :data-op="'add-'+i+'-'+s.number" @click="assign(i,s.number,'add')">+{{ labels[i] }}</button>
            </div>
          </div>
        </div>
        </div>
        <div v-if="!b" class="rail-tools">
          <button v-if="saved" class="action" data-op="resume" @click="resume">{{ it?'Riprendi confronto':'Resume comparison' }}</button>
          <button v-if="!saved" class="sub" @click="emit('advanced')">{{ it?'Gestisci giri':'Manage laps' }} ›</button>
        </div>
      </section>
      <section :key="viewKey" class="laps" data-scroll-host>
        <h3>{{ strategy?(it?'Confronto strategie':'Strategy comparison'):b?(it?'Giri a confronto':'Lap comparison'):'Stint '+pad(a.stint.number)+' · '+kind(a.stint.type) }}
          <button v-if="multi" data-op="laps" @click="showLaps=!showLaps">{{ strategy?(it?'Vedi tutti i giri':'All laps'):(it?'Vedi strategie':'Strategies') }} ›</button>
          <small v-else-if="!b">{{ fuel(a.stint.fuelStart)+' · '+a.count+(it?' giri':' laps') }}</small>
        </h3>
        <p v-if="!b && !strategy" class="laps-hint">{{ it ? 'Scorri per settori e litri' : 'Scroll for sectors and fuel' }} <span aria-hidden="true">↔</span></p>
        <div :key="String(strategy)" ref="scroll" class="scroll" data-scroll-port tabindex="0" :aria-label="it?'Tempi':'Times'">
          <table v-if="strategy" class="strategy">
            <thead><tr><th></th><th class="blue">A</th><th>A − B</th><th class="gold">B</th></tr></thead><tbody>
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
          <table v-else :class="{comparison: b}"><thead><tr><th>{{ it?'Giro':'Lap' }}</th>
            <th :class="{blue:b}">{{ it?'Tempo':'Time' }} {{ b?'A':'' }}</th>
            <template v-if="b"><th>A − B</th><th class="gold">{{ it?'Tempo':'Time' }} B</th></template><th v-else>{{ it?'Dal best stint':'To stint best' }}</th>
            <th v-for="k in 3" :key="k" :aria-label="b ? 'Delta S' + k : undefined">
              <svg v-if="b" aria-hidden="true" width="12" height="11" viewBox="0 0 12 11" style="display:inline-block;vertical-align:-1px;margin-right:4px">
                <path d="M6 1.34 11 10H1Z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
              </svg>S{{ k }}
            </th>
            <th v-if="!b">{{ it?'Litri':'Fuel' }}</th><th v-else></th>
          </tr></thead><tbody><template v-for="n in longest" :key="n">
            <tr class="lap-row" :data-lap="n" @click="b && toggleLap(n)" @mousemove="previewLap(n)" @mouseleave="previewLap(null)"
                :class="{'active-lap': activeLap===n, best:!b&&a.clean[n-1]&&a.rows[n-1]?.lap_time_ms===a.bestMs}">
              <td>{{ b?pad(n):a.rows[n-1]?.lap }}</td>
              <template v-for="(s,i) in sides" :key="i">
                <td v-if="i" class="diff" :class="tone(rowGap(n-1))">{{ n<=common?signed(rowGap(n-1)):'' }}</td>
                <td :class="{purple:s.clean[n-1]&&s.rows[n-1]?.lap_time_ms===s.bestMs,loss:!s.clean[n-1]}">
                  <template v-if="s.rows[n-1]">
                    <span class="lap-clock">
                    <button v-if="s.model.id===model.id&&canOpen(s.rows[n-1]!)" class="plain" :title="it?'Apri in telemetria':'Open telemetry'" @click.stop="emit('open',s.rows[n-1]!)">{{ ms(s.rows[n-1]!.lap_time_ms) }}</button>
                    <strong v-else>{{ ms(s.rows[n-1]!.lap_time_ms) }}</strong>
                    <small v-if="!s.clean[n-1] && (s.rows[n-1]?.pit || s.rows[n-1]?.pitOut)">{{ s.rows[n-1]?.pit?'PIT':'OUT' }}</small>
                    <small v-else-if="!s.clean[n-1]" class="lap-mark">
                      <svg viewBox="0 0 16 16" role="img" :aria-label="it?'Giro non valido':'Invalid lap'">
                        <title>×</title>
                        <path d="M3 3l10 10M13 3 3 13" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/>
                      </svg>
                    </small>
                    <small v-else-if="s.rows[n-1]?.lap_time_ms===s.bestMs" class="lap-mark lap-star">
                      <svg viewBox="0 0 16 16" role="img" :aria-label="it?'Miglior giro stint':'Stint best lap'">
                        <title>★</title>
                        <path fill="currentColor" d="M8 1 10 5.6 15 6.2 11.3 9.6 12.3 14.5 8 12 3.7 14.5 4.7 9.6 1 6.2 6 5.6Z"/>
                      </svg>
                    </small>
                    </span>
                  </template>
                </td>
              </template>
              <td v-if="!b">{{ gapToBest(a,n-1) }}</td>
              <td v-for="k in [0,1,2]" :key="k" :class="b?tone(rowGap(n-1,k)):{purple:a.clean[n-1]&&a.sectors[k]===a.rows[n-1]?.sector_times_ms?.[k]&&a.rows[n-1]?.sectorsReliable!==false}">
                {{ b?(n<=common?signed(rowGap(n-1,k)):''):segment(a,n-1,k) }}
              </td>
              <td v-if="!b">{{ fuelAt(a,n-1) }}</td>
              <td v-else>
                <button class="lap-toggle" :aria-expanded="expanded===n" :aria-label="(it?'Dettagli giro ':'Lap details ')+n" @click.stop="toggleLap(n)">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>
                </button>
              </td>
            </tr>
            <Transition name="lap-expand" @after-enter="revealDetails">
              <tr v-if="b&&expanded===n" class="detail">
                <td colspan="8"><div class="detail-slide"><div>
                    <table :aria-label="(it?'Dettagli giro ':'Lap details ')+n">
                      <thead><tr><th scope="col">Stint</th><th aria-hidden="true"></th><th aria-hidden="true"></th><th scope="col">{{ it?'Carburante':'Fuel' }}</th>
                        <th v-for="k in 3" :key="k" scope="col">S{{ k }}</th><th aria-hidden="true"></th>
                      </tr></thead><tbody>
                        <template v-for="(s,i) in sides" :key="i">
                          <tr v-if="s.rows[n-1]">
                            <th scope="row"><span :class="i?'side-b':'side-a'">{{ labels[i] }}</span></th>
                            <td colspan="2" aria-hidden="true"></td><td>{{ fuelAt(s,n-1) }}{{ fuelAt(s,n-1)==='—'?'':' L' }}</td>
                            <td v-for="k in [0,1,2]" :key="k" :class="{gain:fasterSector(n,k,i)}">{{ segment(s,n-1,k) }}</td>
                            <td aria-hidden="true"></td>
                          </tr>
                        </template>
                        <tr v-if="n<=common && [0,1,2].some(k=>rowGap(n-1,k)!=null)" class="sector-difference">
                          <th scope="row">A − B</th><td></td>
                          <td v-for="k in [0,1,2]" :key="k" :class="tone(rowGap(n-1,k))">{{ signed(rowGap(n-1,k)) }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div></div></td>
              </tr>
            </Transition>
          </template></tbody></table>
        </div>
        <footer>
          <span v-if="strategy">{{ total?(it?'Giri cronometrati, soste escluse':'Timed laps, stops excluded'):pace?(hasPit?(it?'Passo senza giri box':'Pace excluding pit laps'):(it?'Passo sui giri validi':'Pace across clean laps')):(it?'Qualifica · confronto sul miglior giro':'Qualifying · best lap comparison') }}</span>
          <button v-if="inspectable" class="plain" @click="emit('open',inspectable)">{{ it?'Apri in telemetria':'Open telemetry' }}{{ b?(a.model.id===model.id?' · A':' · B'):'' }} ›</button>
        </footer>
      </section>
      <aside ref="aside" data-scroll-host class="summary" :key="'summary-'+viewKey">
        <h3>{{ multi?(it?'Strategie':'Strategies'):(it?'Prestazioni':'Performance') }}</h3>
        <div v-if="b&&delta!=null" class="result" :class="{winner:delta>0}" role="status">
          <small>{{ total?(it?'Totale in pista · soste escluse':'Track time · stops excluded'):pace?(it?'Passo medio':'Average pace'):(it?'Miglior giro valido':'Best clean lap') }}</small>
          <small v-if="includesInvalid">{{ it?' · inclusi giri non validi':' · includes invalid laps' }}</small>
          <strong>{{ delta===0?(it?'Parità':'Tie'):(delta>0?'B':'A')+(it?' più veloce di ':' faster by ')+(Math.abs(delta)/1000).toFixed(3)+' s' }}</strong>
        </div>
        <small v-if="b&&delta==null">{{ pace?(it?'Per il passo servono 5 giri puliti per lato.':'Pace requires 5 clean laps per side.'):(it?'Mancano giri validi per il confronto.':'Not enough valid laps to compare.') }}</small>
        <small v-if="comparisonNote" class="notice">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5"/><path d="M8 7v4M8 4.5v.5" stroke-linecap="round"/>
          </svg>
          {{ comparisonNote }}
        </small>
        <div v-if="!b && fastest.ms" class="result session-best">
          <small>{{ bestLabel }} · Stint {{ pad(fastest.numbers[0]!) }}</small>
          <strong class="purple">{{ ms(fastest.ms) }}</strong>
        </div>
        <div class="summary-details" ref="refs" data-scroll-port
          role="region" tabindex="0" :aria-label="it?'Dati dello stint':'Stint data'">
        <table>
          <thead v-if="b"><tr><th></th><th class="blue">A</th><th class="gold">B</th></tr></thead><tbody>
            <tr v-if="!b && model.stints.length>1" class="stint-best">
              <td>{{ it?'Miglior giro stint':'Stint best lap' }}</td>
              <td :class="{purple:fastest.ms!=null && a.bestMs===fastest.ms}">{{ ms(a.bestMs) }}</td>
            </tr>
            <tr v-if="b"><td>Best</td><td v-for="(s,i) in sides" :key="i">{{ ms(s.bestMs) }}</td></tr>
            <tr v-if="b ? !a.q&&!b.q : model.stints.some(s=>s.type==='R')"><td class="pace-label">{{ it?'Passo medio':'Average pace' }} <button class="avg-info" :aria-label="it?'Come si calcola la media':'How the average works'" :aria-expanded="averageHelp" @click="averageHelp=!averageHelp" @blur="averageHelp=false" @keydown.esc="averageHelp=false"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5" stroke-linecap="round"/><circle cx="12" cy="7.6" r="1.1" fill="currentColor" stroke="none"/></svg></button>
              <span v-if="averageHelp" class="help" role="status">{{ a.q ? (it?'Il passo medio si calcola solo negli stint di gara.':'Average pace is calculated for race stints only.') : (it?'Servono almeno 5 giri puliti.':'At least 5 clean laps required.') }}</span>
            </td><td v-for="(s,i) in sides" :key="i">{{ s.q?'—':ms(s.avgMs) }}</td></tr>
            <tr><td>{{ it?'Giri validi':'Clean laps' }}</td><td v-for="(s,i) in sides" :key="i">{{ s.validLapsCount }} / {{ s.count }}</td></tr>
          </tbody>
        </table>
        <h3 v-if="b || hasConditions">{{ it?'Condizioni':'Conditions' }}</h3>
        <table v-if="b || hasConditions" class="conditions"><tbody>
          <tr v-if="b"><td>{{ it?'Litri iniziali':'Start fuel' }}</td><td v-for="(_,i) in sides" :key="i">{{ fuels(i) }}</td></tr>
          <tr v-if="sides.some(s=>temps(s,'airTemp')!=='—'||temps(s,'roadTemp')!=='—')"><td>{{ it?'Aria / pista':'Air / track' }}</td><td v-for="(s,i) in sides" :key="i">{{ temps(s,'airTemp') }} / {{ temps(s,'roadTemp') }}</td></tr>
          <tr v-if="sides.some(s=>grip(s)!=='—')"><td>Grip</td><td v-for="(s,i) in sides" :key="i">{{ grip(s) }}</td></tr>
        </tbody></table>
        <template v-if="hasHistory">
          <h3 class="history">{{ it?'Storico e potenziale':'History and potential' }}</h3>
          <div class="history-rows"><table><tbody>
            <tr v-if="a.correction?.historicMs"><td>Best {{ it?'storico':'history' }} {{ a.correction.historicTempRounded!=null?'· '+a.correction.historicTempRounded+'°C':'' }}</td><td>{{ ms(a.correction.historicMs) }}</td></tr>
            <tr v-if="a.ref"><td>{{ it?'Best stimato':'Estimated best' }}</td><td>{{ ms(a.ref) }}</td></tr>
            <tr v-if="a.ref&&a.bestMs"><td>{{ it?'Dal best stimato':'To estimate' }}</td><td :class="tone(a.bestMs-a.ref)">{{ signed(a.bestMs-a.ref) }}</td></tr>
            <tr v-if="a.avgRef"><td>{{ it?'Passo stimato':'Estimated pace' }}</td><td>{{ ms(a.avgRef) }}</td></tr>
            <tr v-if="a.avgRef&&a.avgMs"><td>{{ it?'Dal passo stimato':'To pace estimate' }}</td><td :class="tone(a.avgMs-a.avgRef)">{{ signed(a.avgMs-a.avgRef) }}</td></tr>
          </tbody></table></div>
        </template>
        </div>
      </aside>
    </div>
    <StintPlot :key="viewKey" :active-lap="activeLap" @hover="hoveredLap=$event" @select="selectPlotLap" :sides="sides" :it="it" :cuts="blocks.map(g=>g.length>1?g[0]!.count:0)"/>
    <UiSessionPickerModal :is-open="pick" :current-track="model.track" :current-track-id="trackId" :game-id="game" :exclude-session-id="sessionId" :category="category" :show-library="true" :stint-title="it?'Scegli una sessione':'Choose a session'" @close="dismiss" @select="browse">
      <p v-if="busy" role="status">{{ it?'Caricamento…':'Loading…' }}</p>
      <p v-else-if="failed" role="alert">{{ it?'Sessione non disponibile o senza stint.':'Session unavailable or without stints.' }}</p>
      <p v-else class="picker-guide">{{ it?'Confronto automatico con lo stint del miglior giro valido.':'Automatically compares the stint with the fastest valid lap.' }}</p>
    </UiSessionPickerModal>
  </div>
</template>
