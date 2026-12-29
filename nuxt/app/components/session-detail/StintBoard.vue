<script setup lang="ts">
import { usePublicPath } from '~/composables/usePublicPath'
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { formatLapTime } from '~/utils/telemetryFormat'
import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { reviewStint, gap, comparisonClass, type StintHistory, type Reviewed } from '~/services/session-detail/stintReview'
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
const emit = defineEmits<{ commit:[string]; select: [number]; clear: []; advanced: []; open: [SessionDisplayLap] }>()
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
type Slot = { n:number; model:SessionDisplayModel; history:StintHistory }
const pair = shallowRef<[Slot,Slot]|null>(null)
const root = computed<Slot>(()=>({n:props.number,model:props.model,history:props.history}))
const anchor = computed(()=>pair.value?.[0] ?? root.value)
function side(slot:Slot, limit?:number) {
  const local=slot.model.id===props.model.id
  const live=local || slot.model.id===props.other.id
  return reviewStint(local?props.model:slot.model,slot.n,local?'a':'b',live?props.history:slot.history,limit)
}
const original = computed(()=>side(anchor.value))
const sides = computed(()=>{
  const slots=pair.value ?? [root.value]
  const n=Math.min(...slots.map(s=>s.model.lapsData[s.n]?.length??0))
  return slots.map(s=>side(s,n)).filter((s):s is Reviewed=>!!s)
})
const a = computed(()=>sides.value[0])
const b = computed(()=>sides.value[1])
const candidates = computed(()=> {
  const model = preview.value ?? props.model
  return model.stints.filter(s=> (model.id!==anchor.value.model.id || s.number!==anchor.value.n) && model.lapsData[s.number]?.length)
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
  pair.value=null
  emit('clear')
  void nextTick(()=>openButton.value?.focus({preventScroll:true}))
}
watch(()=>props.model.id,finish)
async function browse(id:string) {
  const token=++version
  busy.value=true
  failed.value=false
  const next=await props.load(id).catch(()=>null)
  if (version!==token) return
  busy.value=false
  if (!next) failed.value=true
  else preview.value=next
}
function choose(n:number) {
  const left=anchor.value
  const next=preview.value??props.model
  if(preview.value)emit('commit',next.id)
  else if(left.model.id!==props.other.id)emit('clear')
  pair.value=[{...left,history:left.model.id===props.other.id?props.history:left.history},{n,model:next,history:props.history}]
  dismiss()
  void nextTick(()=>changeButton.value?.focus({preventScroll:true}))
}

const ms = (n?:number|null)=>n ? formatLapTime(n) : '—'
const signed = (n:number|null)=>n===null?'—':(n>0?'+':'')+(n/1000).toFixed(3)
const fuel = (n:number)=>Number.isFinite(n)&&n>0?Number(n.toFixed(1))+' L':'—'
const pad = (n:number)=>String(n).padStart(2,'0')
const kind = (t:string)=>t==='Q'?(it.value?'Qualifica':'Qualifying'):t==='R'?(it.value?'Gara':'Race'):t
const temps = (s:Reviewed,key:'airTemp'|'roadTemp')=>{
  const values = s.rows.map(l=>l[key]).filter((v): v is number=>typeof v==='number'&&Number.isFinite(v))
  return values.length ? Math.round(values.reduce((sum,n)=>sum+n,0)/values.length)+'°' : '—'
}
const grip = (s:Reviewed)=>[...new Set(s.rows.map(l=>l.grip).filter(Boolean))].join(' / ')||'—'
const duration = (s:Reviewed)=>s.durationMs?Math.floor(s.durationMs/60000)+'m '+pad(Math.floor(s.durationMs/1000)%60)+'s':'—'
const metrics = computed(()=>{
  const x=a.value,y=b.value
  if(!x)return []
  const rows = [[it.value?'Media':'Average',x.avgMs,y?y.avgMs:x.avgRef],['Best',x.bestMs,y?y.bestMs:x.ref]] as const
  return (y ? [...rows] : [...rows].reverse()).filter(([k])=>k==='Best'||(!x.q&&!y?.q))
    .map(([k,left,right])=>({k,left,right,delta:y?gap(left,right):gap(right,left)}))
})
const different = computed(()=>a.value && b.value && (a.value.model.car!==b.value.model.car || a.value.stint.fuelStart!==b.value.stint.fuelStart || temps(a.value,'airTemp')!==temps(b.value,'airTemp') || temps(a.value,'roadTemp')!==temps(b.value,'roadTemp') || grip(a.value)!==grip(b.value)))
function rowGap(i:number) {
  const x=a.value,y=b.value
  if(!x?.clean[i]||!y?.clean[i])return null
  return gap(x.rows[i]?.lap_time_ms,y.rows[i]?.lap_time_ms)
}
const inspectable = computed(()=>{
  const local=sides.value.find(s=>s.model.id===props.model.id)
  return local?.rows.find((l,i)=>local.clean[i]&&props.canOpen(l)&&l.lap_time_ms===local.bestMs)
})
function swap() { if(pair.value)pair.value=[pair.value[1],pair.value[0]] }
</script>
<template>
  <div v-if="a" class="review" :class="{duo:b}">
    <div v-if="b" class="pair">
      <div v-for="(s,i) in sides" :key="i" class="identity">
        <b>{{ i?'B':'A' }}</b><img v-if="logo(s.model.car)" :src="logo(s.model.car)" alt="">
        <span><strong>Stint {{pad(s.stint.number)}} · {{fuel(s.stint.fuelStart)}} · {{s.model.car}}</strong><small>{{s.model.date}} · {{s.model.time}}</small></span>
      </div>
      <div class="actions">
        <button ref="changeButton" @click="pick=true">{{it?'Cambia B':'Change B'}}</button>
        <button @click="swap">⇄ {{it?'Inverti':'Swap'}}</button>
        <button @click="finish">{{it?'Chiudi':'Close'}} ×</button>
      </div>
    </div>
    <div class="panes">
      <section v-if="!b" class="stints">
        <h3>Stint · {{model.stints.length}}</h3>
        <div class="stint-row labels"><span>#</span><span>{{it?'Tipo':'Type'}}</span><span>{{it?'Inizio':'Start'}}</span><span>{{it?'Giri':'Laps'}}</span></div>
        <div class="choices">
          <button v-for="s in model.stints" :key="s.number" class="stint-row" :aria-pressed="number===s.number" @click="emit('select',s.number)">
            <span>{{pad(s.number)}}</span><strong :class="s.type">{{kind(s.type)}}</strong><span>{{fuel(s.fuelStart)}}</span><span>{{s.laps}}</span>
          </button>
        </div>
        <button ref="openButton" class="action" @click="pick=true">{{it?'Affianca stint':'Compare stints'}} ＋</button>
        <button class="sub" @click="emit('advanced')">{{it?'Gestisci giri e strategie':'Laps and strategies'}} ›</button>
      </section>
      <section class="laps">
        <h3>{{b?(a.model.id!==b.model.id?(it?'Sessioni diverse':'Different sessions'):(it?'Stessa sessione':'Same session')):'Stint '+pad(a.stint.number)+' · '+kind(a.stint.type)}}
          <small>{{b?(it?'Primi '+a.count+' giri di ogni stint':'First '+a.count+' laps per stint'):fuel(a.stint.fuelStart)+' · '+a.count+(it?' giri':' laps')}}</small>
        </h3>
        <small class="swipe">{{it?'Scorri per vedere tutti i tempi':'Scroll for all times'}} →</small>
        <div :key="sides.map(s=>s.source+s.stint.number).join()" class="scroll">
          <table><thead><tr><th>{{it?'Giro':'Lap'}}</th>
            <template v-for="(_,i) in sides" :key="i"><th>{{it?'Tempo':'Time'}} {{b?(i?'B':'A'):''}}</th><th v-if="!b">Δ best</th><th>S1</th><th>S2</th><th>S3</th><th>{{it?'Litri':'Fuel'}}</th><th v-if="b&&!i">Δ B − A</th></template>
          </tr></thead>
          <tbody><tr v-for="(lap,j) in a.rows" :key="j" :class="{best:!b&&a.clean[j]&&lap.lap_time_ms===a.bestMs,link:!b&&canOpen(lap)}" @click="!b&&canOpen(lap)&&emit('open',lap)">
            <td>{{b?j+1:lap.lap}}</td>
            <template v-for="(s,i) in sides" :key="i">
              <td :class="{bad:!s.clean[j]}"><button v-if="!b&&canOpen(lap)" class="plain" @click.stop="emit('open',lap)">{{ms(lap.lap_time_ms)}}</button><strong v-else :class="{blue:b&&!i,gold:i}">{{ms(s.rows[j]?.lap_time_ms)}}</strong><small v-if="!s.clean[j]">{{s.rows[j]?.pit?' PIT':s.rows[j]?.pitOut?' OUT':' ×'}}</small></td>
              <td v-if="!b">{{!a.clean[j]?'—':lap.lap_time_ms===a.bestMs?'Best':signed(gap(a.bestMs,lap.lap_time_ms))}}</td>
              <td v-for="k in [0,1,2]" :key="k" :class="{purple:!b&&s.clean[j]&&s.sectors[k]===lap.sector_times_ms?.[k]}">{{s.rows[j]?.sectorsReliable!==false && s.rows[j]?.sector_times_ms?.[k] ? (s.rows[j]!.sector_times_ms[k]!/1000).toFixed(3):'—'}}</td>
              <td>{{Number.isFinite(s.rows[j]?.fuel)?Number(s.rows[j]!.fuel.toFixed(1)):'—'}}</td>
              <td v-if="b&&!i" class="diff">{{signed(rowGap(j))}}</td>
            </template>
          </tr></tbody></table>
        </div>
        <footer><span>{{b?(it?'Δ negativo = B più veloce':'Negative Δ = B faster'):a.validLapsCount+(it?' giri puliti · Litri residui a fine giro':' clean laps · Fuel after lap')}}</span>
          <button v-if="inspectable" class="plain" @click="emit('open',inspectable)">{{it?'Apri in telemetria':'Open telemetry'}} ›</button>
        </footer>
        <p v-if="different" class="notice">{{it?'Vettura o condizioni diverse. Il confronto è indicativo.':'Different car or conditions. Comparison is indicative.'}}</p>
      </section>
      <aside>
        <h3>{{b?(it?'Confronto del passo':'Pace comparison'):(it?'Prestazione':'Performance')}}</h3>
        <table><thead><tr><th></th><th :class="{blue:b}">{{b?'A':it?'Ottenuto':'Actual'}}</th><th :class="{gold:b}">{{b?'B':it?'Rif. personale':'Personal ref.'}}</th><th>{{b?'Δ B − A':'Δ'}}</th></tr></thead>
        <tbody>
          <tr v-for="r in metrics" :key="r.k"><td>{{r.k}}</td><td><strong>{{ms(r.left)}}</strong></td><td><strong v-if="b">{{ms(r.right)}}</strong><template v-else>{{ms(r.right)}}</template></td><td :class="{loss:!b&&r.delta&&r.delta>0,gain:!b&&r.delta&&r.delta<0}">{{signed(r.delta)}}</td></tr>
          <template v-if="b">
            <tr><td>{{it?'Rif. personale':'Personal ref.'}}</td><td v-for="(s,i) in sides" :key="i">{{ms(s.ref)}}</td><td/></tr>
            <tr v-if="a.target||b.target"><td>{{it?'Soglia':'Target'}}</td><td v-for="(s,i) in sides" :key="i">{{ms(s.target)}}</td><td/></tr>
            <tr v-if="a.target||b.target"><td>{{it?'In obiettivo':'On target'}}</td><td v-for="(s,i) in sides" :key="i">{{s.target?s.onTarget+' / '+s.count:'—'}}</td><td/></tr>
            <tr><td>{{it?'Giri puliti':'Clean laps'}}</td><td v-for="(s,i) in sides" :key="i">{{s.validLapsCount}} / {{s.count}}</td><td/></tr>
            <tr><th colspan="4">{{it?'Condizioni':'Conditions'}}</th></tr>
            <tr><td>{{it?'Inizio':'Start'}}</td><td v-for="(s,i) in sides" :key="i">{{fuel(s.stint.fuelStart)}}</td><td/></tr>
            <tr><td>{{it?'Aria / pista':'Air / track'}}</td><td v-for="(s,i) in sides" :key="i">{{temps(s,'airTemp')}} / {{temps(s,'roadTemp')}}</td><td/></tr>
            <tr><td>Grip</td><td v-for="(s,i) in sides" :key="i">{{grip(s)}}</td><td/></tr>
            <tr><td>{{it?'Durata':'Duration'}}</td><td v-for="(s,i) in sides" :key="i">{{duration(s)}}</td><td/></tr>
          </template>
        </tbody></table>
        <p v-if="sides.some(s=>!s.q&&s.avgWarning)">{{it?'Media disponibile da 5 giri puliti':'Average requires 5 clean laps'}}</p>
        <template v-if="!b">
          <p v-if="a.correction?.historicMs">Best {{it?'storico':'history'}} <b>{{ms(a.correction.historicMs)}}</b> {{a.correction.historicTempRounded!=null?'· '+a.correction.historicTempRounded+'°C':''}}<br v-if="a.correction.adjustmentMs!=null"><span v-if="a.correction.adjustmentMs!=null">{{it?'Correzione temperatura':'Temperature adjustment'}} {{signed(a.correction.adjustmentMs)}} s</span></p>
          <p v-else-if="!a.ref">{{it?(game==='acc'&&!a.q&&a.stint.fuelStart>20&&a.stint.fuelStart<=40?'Storico gara disponibile oltre 40 L.':'Nessuno storico compatibile disponibile.'):'No matching history available.'}}</p>
          <h3>{{a.target?(it?'Costanza':'Consistency'):(it?'Validità':'Validity')}} <small v-if="a.target">{{it?'Soglia':'Target'}} {{ms(a.target)}}</small></h3>
          <div v-if="a.target" class="meter">{{it?'In obiettivo':'On target'}}<progress :aria-label="it?'In obiettivo':'On target'" :value="a.onTarget" :max="a.count||1"/><b>{{a.onTarget}} / {{a.count}}</b></div>
          <div class="meter">{{it?'Giri puliti':'Clean laps'}}<progress :aria-label="it?'Giri puliti':'Clean laps'" :value="a.validLapsCount" :max="a.count||1"/><b>{{a.validLapsCount}} / {{a.count}}</b></div>
          <h3>{{it?'Condizioni':'Conditions'}}<small>{{duration(a)}}</small></h3>
          <footer><span>{{it?'Aria':'Air'}} {{temps(a,'airTemp')}}</span><span>{{it?'Pista':'Track'}} {{temps(a,'roadTemp')}}</span><span>Grip {{grip(a)}}</span></footer>
        </template>
      </aside>
    </div>
    <StintPlot :sides="sides" :it="it"/>
    <UiSessionPickerModal :is-open="pick" :current-track="model.track" :current-track-id="trackId" :game-id="game" :exclude-session-id="sessionId" :category="category" :show-library="remote&&!preview&&!busy" :stint-title="it?'Scegli lo stint B':'Choose stint B'" @close="dismiss" @select="browse">
      <div class="review chooser">
        <div class="identity"><b>A</b><span>Stint {{pad(a.stint.number)}} · {{kind(a.stint.type)}} · {{fuel(a.stint.fuelStart)}} · {{a.model.car}}</span></div>
        <div class="actions"><button :aria-pressed="!remote" @click="resetPicker()">{{it?'Questa sessione':'This session'}}</button><button :aria-pressed="remote" @click="resetPicker(true)">{{it?'Altre sessioni':'Other sessions'}} {{category}}</button></div>
        <p v-if="busy">{{it?'Caricamento…':'Loading…'}}</p>
        <p v-if="failed" role="alert">{{it?'Sessione non disponibile o incompatibile.':'Session unavailable or incompatible.'}}</p>
        <template v-if="!remote||preview">
          <button v-if="preview" class="sub" @click="resetPicker(true)">← {{preview.car}} · {{preview.date}} {{preview.time}}</button>
          <div class="options">
            <div class="option labels"><span>Stint</span><span>{{it?'Tipo':'Type'}}</span><span>{{it?'Inizio':'Start'}}</span><span>{{it?'Giri puliti':'Clean laps'}}</span><span>Best / {{it?'media':'average'}}</span></div>
            <button v-for="s in candidates" :key="s.number" class="option session-row" @click="choose(s.number)"><span>{{pad(s.number)}}</span><b :class="s.type">{{kind(s.type)}}</b><span>{{fuel(s.fuelStart)}}</span><span>{{s.validLapsCount}}</span><strong>{{s.type==='Q'?'Best '+ms(s.bestMs):ms(s.avgMs)}}</strong></button>
            <p v-if="!candidates.length">{{it?'Nessun altro stint disponibile.':'No other stints available.'}}</p>
          </div>
        </template>
      </div>
    </UiSessionPickerModal>
  </div>
</template>
<style scoped lang="scss">
.review{color:var(--rc-ink-soft);font:14px/1.35 Inter,sans-serif;font-variant-numeric:tabular-nums;min-width:0;
  *{box-sizing:border-box}
  button{font:inherit;color:inherit;background:none;border:none;cursor:pointer;padding:0}
  button:hover{background:var(--rc-surface-1)}
  h3,strong,.action,.actions button,.plain{font:italic 700 16px/1.25 'Racer Display',sans-serif}
  h3,.action,.actions button{text-transform:uppercase}
  h3,footer,.pair,.actions,.identity{display:flex;align-items:center;gap:10px}
  h3,footer{justify-content:space-between;margin:0;min-height:40px}
  h3 small,footer,p,.labels,th,.sub,.identity small{font:400 13px/1.45 Inter,sans-serif;text-transform:none;color:var(--rc-ink-check)}
  .panes{display:grid;grid-template-columns:clamp(190px,16vw,270px) minmax(0,1fr) clamp(335px,26vw,435px);gap:20px;align-items:start}
  section,aside{min-width:0}
  aside,.stints{border-left:1px solid var(--rc-divider-soft);padding-left:18px}
  .stints{border-left:0;border-right:1px solid var(--rc-divider-soft);padding:0 15px 0 0;align-self:stretch}
  .stint-row,.option{display:grid;grid-template-columns:28px 1fr auto 36px;text-align:right;width:100%;gap:4px;align-items:center;min-height:34px;padding:0 6px;border-bottom:1px solid var(--rc-surface-3)}
  .stint-row>:nth-child(-n+2){text-align:left}
  .choices,.scroll,.options{overflow:auto;scrollbar-width:thin;max-height:clamp(232px,32vh,385px)}
  .choices{max-height:clamp(205px,27vh,360px)}
  .stint-row[aria-pressed=true]{background:var(--rc-surface-1);box-shadow:inset 3px 0 var(--rc-red)}
  .R,.loss{color:var(--rc-session-loss)}.Q,.gold{color:var(--rc-comparison-b)}.blue{color:var(--rc-comparison-a)}.gain{color:var(--rc-session-gain)}
  .action,.actions button{font-size:14px;border:1px solid var(--rc-edge);min-height:36px;padding:6px 12px}
  .action{width:100%;margin-top:12px}.sub{padding:10px 0}
  table{width:100%;border-spacing:0;white-space:nowrap;font-size:14px}
  td,th{text-align:right;border-bottom:1px solid var(--rc-surface-3);padding:5px 6px;height:32px}
  th{background:var(--rc-surface-1)}thead{position:sticky;top:0;background:var(--rc-overlay-card);z-index:1}
  td:first-child,th:first-child{text-align:left}
  .best{background:color-mix(in srgb,var(--rc-session-ideal) 8%,transparent)}.purple,.best .plain{color:var(--rc-session-ideal)}
  .link{cursor:pointer}.link:hover{background:var(--rc-surface-1)}
  .swipe{display:none}
  @media(max-width:1300px){&.duo .swipe{display:block;color:var(--rc-ink-muted);padding:6px 0}}
  .bad{opacity:.68}.bad small{color:var(--rc-danger-text)}
  .plain{font-size:15px}.diff{background:var(--rc-surface-1);font-weight:650}
  aside h3:not(:first-child){border-top:1px solid var(--rc-divider-soft);margin-top:10px}
  aside p{margin:10px 0}
  aside th:last-child{min-width:60px}
  @media(min-width:1200px){.scroll{max-height:288px}}
  aside td{padding:5px 3px}aside td:last-child{font-weight:650}
  .meter{display:grid;grid-template-columns:104px 1fr 66px;align-items:center;gap:8px;min-height:30px;font-size:13px}
  progress{height:6px;width:100%;accent-color:var(--rc-comparison-a)}progress::-webkit-progress-bar{background:var(--rc-surface-2)}progress::-webkit-progress-value{background:var(--rc-comparison-a)}
  .meter:has(+.meter) progress::-webkit-progress-value{background:var(--rc-session-gain)}
  .meter b{text-align:right}
  .pair{margin:12px 0;flex-wrap:wrap}.actions{margin-left:auto;flex-wrap:wrap}
  .identity{min-width:0;flex:1;background:linear-gradient(90deg,color-mix(in srgb,var(--rc-comparison-a) 8%,transparent),transparent)}
  .identity b{background:var(--rc-comparison-a);color:var(--rc-overlay-card);font:italic 700 18px 'Racer Display',sans-serif;min-width:44px;height:44px;display:grid;place-items:center}
  .identity:nth-child(2){background:linear-gradient(90deg,color-mix(in srgb,var(--rc-comparison-b) 8%,transparent),transparent);b{background:var(--rc-comparison-b)}}
  .identity small{display:block}.identity img{width:26px;height:30px;object-fit:contain}
  .notice{border-left:2px solid var(--rc-comparison-b);padding:8px 12px;color:var(--rc-warning-text);margin:4px 0}
  &.duo .panes{grid-template-columns:minmax(0,1fr) clamp(352px,28vw,460px)}
  &.duo .laps td{height:44px}
  &.duo aside td{height:29px;font-size:13px;white-space:normal}
  &.chooser{overflow:auto;flex-shrink:0;max-height:55dvh}
  .option{grid-template-columns:1fr 1.4fr 1fr 1fr 1.5fr;min-height:46px;text-align:left;border:1px solid var(--rc-divider-soft);margin:5px 0;padding:0 12px}
  .option.labels{border:0;min-height:28px}
  .actions button[aria-pressed]{border:0;border-bottom:3px solid transparent;color:var(--rc-ink-muted)}
  .actions button[aria-pressed=true]{border-color:var(--rc-red);color:var(--rc-ink)}
  &.chooser .actions{margin-top:14px;border-bottom:1px solid var(--rc-divider-soft)}
  @media(max-width:1190px){
    .panes,&.duo .panes{grid-template-columns:minmax(0,1fr) 325px;gap:12px}
    .stints{grid-column:1/-1;border:none;display:flex;align-items:center;gap:8px;padding:0}
    .stint-row.labels{display:none}.choices{display:flex;overflow:auto;min-width:0}
    .stint-row{display:flex;gap:6px;white-space:nowrap;border:1px solid var(--rc-divider-soft);padding:6px 10px}.stint-row span:last-child{display:none}
    .stints h3,.sub,.action{flex-shrink:0;width:auto;margin:0}
    .identity{flex-basis:45%}aside{padding-left:10px}.actions{margin:0}
  }
  @media(max-width:1050px){
    &.duo .laps table{min-width:842px}
    &.duo .laps tr{display:grid;grid-template-columns:37px 89px 89px 81px repeat(8,68px)}
    &.duo .laps tr>:nth-child(1){order:-4}
    &.duo .laps tr>:nth-child(2){order:-3}
    &.duo .laps tr>:nth-child(8){order:-2}
    &.duo .laps tr>:nth-child(7){order:-1}
    &.duo .laps tr>:is(td,th){align-content:center}
    &.duo .laps tr>:is(td,th):nth-child(1){position:sticky;left:0;background:var(--rc-overlay-card)}
    &.duo .laps tr>:is(td,th):nth-child(8){color:var(--rc-comparison-b)}
    &.duo .laps tr>:is(td,th):nth-child(2){color:var(--rc-comparison-a)}
    &.duo .laps tr>:is(th):nth-child(n+3):nth-child(-n+6){color:var(--rc-comparison-a)}
    &.duo .laps tr>:is(th):nth-child(n+9){color:var(--rc-comparison-b)}
    &.duo .laps .bad small{display:block}
  }
  @media(max-width:860px){
    .panes,&.duo .panes{grid-template-columns:minmax(0,1fr)}
    .stints{display:grid;grid-template-columns:1fr auto auto}.choices{grid-area:2/1/3/4}
    aside{border:none;padding:0}.identity{flex-basis:100%}.option{min-width:420px}
    .swipe{display:block;color:var(--rc-ink-muted);padding:6px 0}
    .scroll{max-height:340px}.laps table{min-width:535px}&.duo .laps table{min-width:830px}
    h3{flex-wrap:wrap}.pair{gap:6px}.actions{gap:5px}.actions button,.action{padding:6px;font-size:13px}
    .sub{font-size:12px;max-width:96px}.stints h3{font-size:14px}.stints{gap:4px}
    .stint-row span:last-child{display:inline}
    .stint-row span:last-child:before{content:'· ';color:var(--rc-ink-eyebrow)}
    .stints h3{white-space:nowrap}
    .laps footer{flex-wrap:wrap;padding-top:8px}
    aside table{font-size:13px}aside strong{font-size:14px}aside th:last-child{min-width:40px}
    aside th{padding:4px 2px}
    .swipe{font-size:13px}
  }
}

</style>
