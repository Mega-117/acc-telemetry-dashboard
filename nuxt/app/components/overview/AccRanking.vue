<script setup lang="ts">
import { onMounted, onBeforeUnmount, computed, ref, shallowRef, watch } from 'vue'
import { X } from '@lucide/vue'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useI18n } from '~/i18n'
import { ACC_TRACK_OPTIONS } from '~/constants/accCatalog'
import { RankingCapacityError, readRanking, clearRanking } from '~/repositories/accRankingRepository'
import { grips, rankTimes, rankingCategory, type Time } from '~/services/telemetry/accRanking'
import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { CAR_CATEGORIES, formatCarName, formatLapTime } from '~/utils/telemetryFormat'
import { rankingRevision } from '~/services/telemetry/rankingRevision'
import RcSelect from '~/components/ui/RcSelect.vue'

const props = defineProps<{ initialTrack: string, initialCategory?: string, preview?: boolean, demoCar?: string, demoCount?: 1 | 2 | 3 | 4 | 5 }>()
const { t } = useI18n()
const { currentUser, cloudSessionReady } = useFirebaseAuth()
const uid = computed(() => cloudSessionReady.value ? currentUser.value?.uid : '')
const track = ref('')
const category = ref<string>(CAR_CATEGORIES.find(c => c === props.initialCategory) || 'GT3')
const car = ref('')
const grip = ref('dry')
const refresh = ref(0)
const live = import.meta.env.VITE_ACC_RANKING_SPARK === '1'
const pageVisible = ref(typeof document !== 'undefined' && !document.hidden)
watch(rankingRevision, change => {
  if (live || change.uid !== uid.value) return
  checkedAt = 0
  if (!document.hidden) refresh.value++
})
let checkedAt = 0
function revalidate() {
  if (live) { pageVisible.value = !document.hidden; return }
  if (!document.hidden && Date.now() - checkedAt >= (partial.value ? 30000 : 120000) && !pending.value) refresh.value++
}
onMounted(() => document.addEventListener('visibilitychange', revalidate))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', revalidate))
const times = shallowRef<Time[]>([])
const pending = ref(false)
const failed = ref(false)
const overLimit = ref(false)
const partial = ref(false)
const expanded = ref('')
const cars = computed(() => [...new Set(times.value.map(row => row.car))]
  .filter(id => !category.value || rankingCategory(id) === category.value).sort())
const ranking = computed(() => rankTimes(times.value,category.value,car.value,grip.value))
const detail = computed(() => ranking.value.find(row => row.uid === expanded.value))
const podium = computed(() => {
  const top = ranking.value.slice(0,3)
  if (top.length === 3 && top[0]!.rank !== top[1]!.rank) return [top[1]!, top[0]!, top[2]!]
  return top
})
const visible = computed(() => {
  const rest = ranking.value.slice(3)
  if (!props.preview) return rest
  if (import.meta.env.DEV && props.demoCar) return rest.slice(0,2)
  const extra = rest.find(row => row.uid === uid.value) ?? rest[0]
  return extra ? [extra] : []
})
function logo(carId: string) {
  const key = standingsManufacturerFromModel(carId) || standingsManufacturerFromModel(formatCarName(carId))
  return key ? standingsManufacturerLogo(key).src.replace('/manufacturers/', '/podium/').replace('.png','.webp') : ''
}
function driver(row: Time) {
  return row.name || (row.uid === uid.value ? currentUser.value?.displayName || t('overview.hub.you') : t('overview.hub.driver'))
}
function detailControls(id: string) {
  if (props.preview) return {}
  return {
    'aria-expanded': expanded.value === id,
    onClick: () => { expanded.value = expanded.value === id ? '' : id },
  }
}
watch(() => props.initialTrack, id => {
  track.value = ACC_TRACK_OPTIONS.find(x => x.id === id.toLowerCase())?.id || 'monza'
}, { immediate: true })
watch(() => props.initialCategory, value => {
  category.value = CAR_CATEGORIES.find(c => c === value) || 'GT3'
})
watch([category,track], () => { car.value = '' })
watch([category,track,grip,car], () => { expanded.value = '' })
watch([uid,track,refresh,() => props.demoCar, () => props.demoCount, () => live && category.value, pageVisible], async ([viewer,circuit,revision],previous,cleanup) => {
  expanded.value = ''
  times.value = []
  overLimit.value = partial.value = failed.value = pending.value = false
  if (!viewer) { clearRanking(); return }
  if (import.meta.env.DEV && props.preview && props.demoCar) {
    const car = props.demoCar
    const rows = [
      { uid:viewer, name:currentUser.value?.displayName || 'Rico 117', car, ms:87532 },
      { uid:'demo2', name:'Marco Riva', car:'bmw_m4_gt3', ms:87914 },
      { uid:'demo3', name:'Alex Costa', car:'mclaren_720s_gt3_evo', ms:88125 },
      { uid:'demo4', name:'Luca Moretti', car:'audi_r8_lms_evo_ii', ms:88301 },
      { uid:'demo5', name:'Davide Rossi', car:'porsche_992_gt3_r', ms:88729 },
    ]
    times.value = rows.slice(0, props.demoCount ?? 5).map(row => ({
      ...row, car:rankingCategory(car) === 'GT3' ? row.car : car,
      grip:'Optimum', dry:true, fuel:25, road:32, air:23, type:2,
    }))
    return
  }
  const controller = new AbortController()
  cleanup(() => controller.abort())
  pending.value = true
  try {
    if (live) {
      if (!pageVisible.value) { pending.value=false; return }
      const [{db},{listenRanking}] = await Promise.all([
        import('~/config/firebase'),import('~/repositories/sparkRankingRepository')
      ])
      listenRanking(db,circuit,category.value,controller.signal,(rows,incomplete)=>{
        times.value = rows
        partial.value = incomplete
        pending.value = false
        if (!incomplete && !cars.value.includes(car.value)) car.value = ''
      },()=>{
        controller.abort()
        failed.value = true
        pending.value = false
      })
      return
    }
    const data = await readRanking(viewer,circuit,controller.signal,revision !== 0 && revision !== previous?.[2])
    if (controller.signal.aborted) return
    checkedAt = Date.now()
    times.value = data.rows
    if (props.preview && !props.initialCategory) {
      const mine = data.rows.filter(row => row.uid === viewer && row.dry)
      const candidates = mine.length ? mine : data.rows.filter(row => row.dry)
      category.value = candidates.some(row => rankingCategory(row.car) === 'GT3') || !candidates.length
        ? 'GT3' : rankingCategory(candidates[0]!.car)
    }
    partial.value = data.incomplete
    if (!cars.value.includes(car.value)) car.value = ''
    pending.value = false
  } catch (error) {
    if (controller.signal.aborted) return
    // A failed request can still consume the entire read budget.
    checkedAt = Date.now()
    controller.abort()
    overLimit.value = error instanceof RankingCapacityError
    failed.value = true
    pending.value = false
  }
}, { immediate: true })
function gap(ms: number) { return ms ? '+'+(ms/1000).toFixed(3) : '—' }
function metric(value: number, unit: string) { return Number.isFinite(value) ? Math.round(value)+unit : '—' }
const escapeScope = ref<HTMLElement>()
watch(escapeScope,(element,_,cleanup)=>{
  if (!element) return
  const escape = (event:KeyboardEvent)=>{
    if (!['escape','esc'].includes(event.key.toLowerCase())) return
    expanded.value = ''
  }
  element.addEventListener('keydown',escape)
  cleanup(()=>element.removeEventListener('keydown',escape))
},{flush:'post'})
</script>

<template>
  <div class="ranking" ref="escapeScope" :class="{ mini: preview }">
    <div v-if="!preview" class="filters">
      <RcSelect v-model="track" compact :aria-label="t('overview.hub.track')">
        <option v-for="item in ACC_TRACK_OPTIONS" :key="item.id" :value="item.id">{{ item.name }}</option>
      </RcSelect>
      <RcSelect v-model="category" compact :aria-label="t('overview.hub.category')">
        <option value="">{{ t('overview.hub.all') }}</option>
        <option v-for="c in CAR_CATEGORIES" :key="c">{{ c }}</option>
      </RcSelect>
      <RcSelect v-model="car" compact :aria-label="t('overview.hub.car')">
        <option value="">{{ t('overview.hub.car') }} · {{ t('overview.hub.cars') }}</option>
        <option v-for="id in cars" :key="id" :value="id">{{ formatCarName(id) }}</option>
      </RcSelect>
      <RcSelect v-model="grip" compact aria-label="Grip">
        <option value="dry">{{ t('overview.hub.dry') }}</option>
        <option value="">Grip · {{ t('overview.hub.all') }}</option>
        <option v-for="g in grips" :key="g">{{ g }}</option>
      </RcSelect>
    </div>
    <div v-if="preview && uid && pending" class="loading-podium" role="status" :aria-label="t('overview.hub.loading')"><span/><span/><span/></div>
    <p v-else-if="!uid || pending || failed || !ranking.length && !partial" role="status">{{ !uid ? t('overview.races.offline') : pending ? t('overview.hub.loading') : overLimit ? t('overview.hub.capacity') : failed ? t('overview.hub.error') : t('overview.hub.empty') }}</p>
    <template v-else-if="ranking.length">
      <div class="podium" :data-count="podium.length">
        <component :is="preview ? 'div' : 'button'" v-for="row in podium" :key="row.uid" :data-rank="row.rank" :class="{ mine: row.uid === uid }"
          v-bind="detailControls(row.uid)">
          <img v-if="logo(row.car)" class="watermark" :src="logo(row.car)" alt="">
          <b class="position">{{ row.rank }}</b>
          <b class="driver">{{ driver(row) }}</b>
          <strong>{{ formatLapTime(row.ms) }}</strong>
          <small v-if="!preview">{{ row.grip }}<template v-if="row.gap"> · {{ gap(row.gap) }}</template></small>
        </component>
      </div>
      <div v-if="!preview && visible.length" class="line labels"><span>#</span><span>{{ t('overview.hub.driver') }}</span><span class="car">{{ t('overview.hub.car') }}</span><span class="grip">Grip</span><span>{{ t('overview.hub.time') }}</span><span>Gap</span></div>
      <component :is="preview ? 'div' : 'button'" v-for="row in visible" :key="row.uid" class="line" :class="{ mine: row.uid === uid }" v-bind="detailControls(row.uid)">
        <b>{{ row.rank }}</b><b class="driver">{{ driver(row) }}</b>
        <span class="car"><img v-if="logo(row.car)" :src="logo(row.car)" :alt="preview ? formatCarName(row.car) : ''"><span v-if="!preview">{{ formatCarName(row.car) }}</span></span>
        <span v-if="!preview" class="grip">{{ row.grip }}</span>
        <strong>{{ formatLapTime(row.ms) }}</strong><span v-if="!preview">{{ gap(row.gap) }}</span>
      </component>
      <div v-if="!preview && detail" class="detail">
        <button :aria-label="t('common.close')" @click="expanded = ''"><X :size="18"/></button>
        <b>{{ driver(detail) }} · {{ formatLapTime(detail.ms) }}</b>
        <p>{{ formatCarName(detail.car) }} · {{ detail.grip }} · {{ detail.type === 2 ? t('overview.columns.race') : detail.type === 1 ? t('overview.columns.qualify') : detail.type === 0 ? t('overview.hub.practice') : t('overview.hub.other') }} · {{ metric(detail.fuel,' L') }} · {{ t('overview.hub.air') }} {{ metric(detail.air,'°') }} · {{ t('overview.hub.road') }} {{ metric(detail.road,'°') }}</p>
      </div>
    </template>
    <small v-if="partial" role="status">{{ t('overview.hub.partial') }}</small>
  </div>
</template>

<style scoped lang="scss">
.ranking { position:relative; width:100%; max-width:1200px; margin:0 auto; color:var(--rc-ink); container-type:inline-size; font-variant-numeric:tabular-nums; }
button:where(:not(.rc-btn)) { background:none; color:inherit; border:0; cursor:pointer; padding:0; }
b,strong { font:italic 700 16px/1.1 'Racer Display',sans-serif; text-transform:uppercase; }
.filters { display:grid; grid-template-columns:198px 108px 176px 142px; align-items:center; gap:8px; margin-bottom:22px; }
.filters :deep(select) { width:100%; min-width:0; }
.podium { display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:12px; height:184px; align-items:end; margin-bottom:18px; }
.podium > [data-rank] {
  --metal:var(--rc-podium-gold);
  --mark-width:76%;
  --mark-height:117%;
  --x:53%;
  position:relative; isolation:isolate; overflow:hidden; min-width:0; height:100%; padding:12px 18px;
  display:flex; flex-direction:column; justify-content:flex-end; align-items:flex-end; gap:5px;
  background:linear-gradient(0deg,color-mix(in srgb,var(--metal) 22%,var(--rc-overlay-card)),transparent 90%),repeating-linear-gradient(120deg,var(--rc-surface-1) 0 1px,transparent 1px 7px),var(--rc-overlay-card);
  border-bottom:3px solid var(--metal);
}
.podium [data-rank="2"] { --metal:var(--rc-podium-silver); }
.podium [data-rank="3"] { --metal:var(--rc-podium-bronze); }
.podium[data-count="3"] > *:not([data-rank="1"]) { height:90%; }
.podium[data-count="1"] > * { --x:50%; --mark-width:52%; --mark-height:146%; }
.podium[data-count="2"] > * { --x:48%; --mark-width:65%; --mark-height:132%; }
.watermark {
  position:absolute; z-index:-1; left:var(--x); top:41%; width:var(--mark-width); height:var(--mark-height); transform:translate(-50%,-50%); object-fit:contain; opacity:.25; filter:grayscale(1);
  mask-image:linear-gradient(90deg,transparent,var(--rc-overlay-card) 22%,var(--rc-overlay-card) 73%,transparent),linear-gradient(var(--rc-overlay-card) 42%,transparent 93%);
  mask-composite:intersect;
}
.watermark:is([src$="ferrari.webp"],[src$="porsche.webp"],[src$="maserati.webp"],[src$="lamborghini.webp"]) { width:auto; max-width:92%; height:148%; left:50%; top:45%; }
.podium[data-count="3"] .watermark:is([src$="aston_martin.webp"],[src$="audi.webp"],[src$="ford.webp"],[src$="ktm.webp"],[src$="jaguar.webp"]) { top:27%; }
.podium .position { position:absolute; left:clamp(5px,1.3cqi,10px); bottom:17%; z-index:-1; opacity:.43; font-size:clamp(72px,11cqi,128px); line-height:.86; color:var(--metal); }
.podium strong { color:var(--metal); font-size:clamp(21px,3cqi,32px); }
.podium .driver { font-size:clamp(15px,2cqi,21px); }
.podium :is(.driver,strong,small) { text-shadow:0 2px 6px var(--rc-overlay-card); }
.driver,.car span { min-width:0; max-width:100%; text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
.mine .driver { background:var(--rc-red); color:var(--rc-ink); padding:2px 6px; justify-self:start; transform:skew(-4deg); text-shadow:none; }
.podium button:focus { outline:none; }
.podium button:focus-visible .watermark { opacity:.38; }
@media (hover:hover) and (prefers-reduced-motion:no-preference) {
  .watermark { transition:transform 240ms ease-out; }
  .podium > *:hover .watermark { transform:translate(-50%,-50%) scale(1.03); }
}
.line { width:100%; display:grid; grid-template-columns:44px minmax(0,1fr) minmax(0,1.4fr) 12% 15% 11%; align-items:center; text-align:left; gap:6px; }
.line { padding:12px 9px; font-size:14px; border-top:1px solid var(--rc-divider-soft); border-image: var(--rc-rule-x-soft) 1; }
.line > :first-child { text-align:center; border-right:1px solid var(--rc-divider-soft); border-image: var(--rc-rule-y-soft) 1; }
.line > :nth-last-child(-n+2) { text-align:right; }
.car { display:flex; align-items:center; gap:9px; min-width:0; }
.car img { width:32px; height:22px; object-fit:contain; }
.line strong { font-size:19px; }
.line.mine { box-shadow:inset 3px 0 var(--rc-red); background:linear-gradient(90deg,color-mix(in srgb,var(--rc-red) 20%,transparent),transparent); }
button.line:hover { background:linear-gradient(90deg,var(--rc-surface-3),var(--rc-surface-1)); }
.labels { font-size:12px; text-transform:uppercase; background:var(--rc-surface-2); }
p { margin:0; padding-block:8px; }
.detail { position:fixed; z-index:20; bottom:12%; left:50%; transform:translateX(-50%); width:min(440px,90vw); padding:16px; background:var(--rc-overlay-card); border:1px solid var(--rc-section-line); box-shadow:0 10px 40px var(--rc-overlay-shadow); font-size:14px; }
.detail button { float:right; padding:5px; }
.mini { display:flex; flex-direction:column; min-height:0; gap:6px; overflow:auto; }
.mini .podium { flex:1; min-height:109px; margin:0; gap:6px; }
.mini .podium > [data-rank] { padding:6px 9px 10px; gap:3px; }
.mini .podium .position { bottom:26%; font-size:clamp(53px,16.5cqi,90px); }
.mini .podium strong { font-size:clamp(15px,4.4cqi,24px); }
.mini .podium .driver { font-size:clamp(12px,3cqi,16px); }
.mini .podium:not([data-count="3"]) strong { font-size:clamp(20px,5.6cqi,30px); }
.mini .line { grid-template-columns:28px 34px 1fr auto; padding:8px 5px; }
.mini .car { grid-area:1/2; }
.mini .line .driver { grid-area:1/3; justify-self:start; text-align:left; font-size:14px; }
.mini .line strong { font-size:17px; }
@container (max-width:730px) {
  .filters { grid-template-columns:1.2fr 1fr; }
  .podium { gap:5px; height:166px; }
  .podium > [data-rank] { padding:7px 5px; }
  .podium .position { font-size:clamp(52px,15cqi,84px); bottom:42%; }
  .podium .driver { font-size:clamp(11px,3.8cqi,16px); }
  .podium strong { font-size:clamp(15px,5cqi,22px); }
  .podium small { font-size:clamp(10px,2.9cqi,12px); }
  .labels,.grip { display:none; }
  .ranking:not(.mini) .line:not(.labels) { grid-template-columns:30px minmax(0,1fr) auto; padding-block:13px; gap:5px 8px; }
  .ranking:not(.mini) button.line {
    border-top:1px solid transparent;
    border-image:var(--rc-rule-x) 1;
  }
  .line > :first-child { grid-row:1/3; }
  .car { grid-area:2/2; font-size:13px; gap:4px; }
  .car img { width:24px; height:16px; }
  .line strong { grid-area:1/3; }
  .line > :last-child { grid-area:2/3; font-size:13px; }
  .mini .line > :first-child { grid-row:1; }
  .mini .line strong:last-child { grid-area:1/4; font-size:16px; }
}
@container (max-width:380px) {
  .mini .podium > [data-rank] { padding-inline:4px; }
  .mine .driver { padding-inline:3px; }
  .mini .line .driver { font-size:12px; }
}
.loading-podium { display:grid;grid-template-columns:repeat(3,1fr);gap:6px;height:clamp(160px,48vw,212px);align-items:end }
.loading-podium span { height:85%;background:linear-gradient(180deg,var(--rc-surface-1),var(--rc-surface-3));border-bottom:3px solid var(--rc-divider-soft) }
.loading-podium span:nth-child(2) { height:100% }
</style>
