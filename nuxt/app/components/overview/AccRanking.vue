<script setup lang="ts">
import { onMounted, onBeforeUnmount, computed, ref, shallowRef, watch } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useI18n } from '~/i18n'
import { ACC_TRACK_OPTIONS } from '~/constants/accCatalog'
import { RankingCapacityError, readRanking, clearRanking } from '~/repositories/accRankingRepository'
import { grips, rankTimes, type Time } from '~/services/telemetry/accRanking'
import { formatCarName, formatLapTime, getCarCategory } from '~/utils/telemetryFormat'
import RcSelect from '~/components/ui/RcSelect.vue'
import RcButton from '~/components/ui/RcButton.vue'

const props = defineProps<{ initialTrack: string, preview?: boolean }>()
const { t } = useI18n()
const { currentUser, cloudSessionReady } = useFirebaseAuth()
const uid = computed(() => cloudSessionReady.value ? currentUser.value?.uid : '')
const track = ref('')
const category = ref('GT3')
const car = ref('')
const grip = ref('dry')
const refresh = ref(0)
let checkedAt = 0
function revalidate() {
  if (!document.hidden && Date.now() - checkedAt > 120000 && !pending.value) refresh.value++
}
onMounted(() => document.addEventListener('visibilitychange', revalidate))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', revalidate))
const times = shallowRef<Time[]>([])
const pending = ref(false)
const failed = ref(false)
const overLimit = ref(false)
const partial = ref(false)
const expanded = ref('')
const selected = computed(() => ACC_TRACK_OPTIONS.find(item => item.id === track.value))
const cars = computed(() => [...new Set(times.value.map(row => row.car))]
  .filter(id => !category.value || getCarCategory(id) === category.value).sort())
const ranking = computed(() => rankTimes(times.value,category.value,car.value,grip.value))
const mine = computed(() => ranking.value.find(row => row.uid === uid.value))
const visible = computed(() => props.preview
  ? ranking.value.filter((row,i) => i < 3 || row.uid === uid.value) : ranking.value)
watch(() => props.initialTrack, id => {
  track.value = ACC_TRACK_OPTIONS.find(x => x.id === id.toLowerCase())?.id || 'monza'
}, { immediate: true })
watch([category,track], () => { car.value = '' })
watch([category,track,grip,car], () => { expanded.value = '' })
watch([uid,track,refresh], async ([viewer,circuit,revision],previous,cleanup) => {
  times.value = []
  overLimit.value = partial.value = failed.value = pending.value = false
  if (!viewer) { clearRanking(); return }
  const controller = new AbortController()
  cleanup(() => controller.abort())
  pending.value = true
  try {
    const data = await readRanking(viewer,circuit,controller.signal,revision !== 0 && revision !== previous?.[2])
    checkedAt = Date.now()
    if (controller.signal.aborted) return
    times.value = data.rows
    partial.value = data.incomplete
    if (!cars.value.includes(car.value)) car.value = ''
    pending.value = false
  } catch (error) {
    if (controller.signal.aborted) return
    controller.abort()
    overLimit.value = error instanceof RankingCapacityError
    failed.value = true
    pending.value = false
  }
}, { immediate: true })
function gap(ms: number) { return ms ? '+'+(ms/1000).toFixed(3) : '—' }
function metric(value: number, unit: string) { return Number.isFinite(value) ? Math.round(value)+unit : '—' }
</script>

<template>
  <div class="ranking" :class="{ mini: preview }">
    <div v-if="!preview" class="filters">
      <label>{{ t('overview.hub.track') }}<RcSelect v-model="track"><option v-for="item in ACC_TRACK_OPTIONS" :key="item.id" :value="item.id">{{ item.name }}</option></RcSelect></label>
      <label>{{ t('overview.hub.category') }}<RcSelect v-model="category"><option value="">{{ t('overview.hub.cars') }}</option><option v-for="c in ['GT3','GT4','GT2','CUP','ST','TCX']" :key="c">{{ c }}</option></RcSelect></label>
      <label>{{ t('overview.hub.car') }}<RcSelect v-model="car"><option value="">{{ t('overview.hub.cars') }}</option><option v-for="id in cars" :key="id" :value="id">{{ formatCarName(id) }}</option></RcSelect></label>
      <label>Grip<RcSelect v-model="grip"><option value="dry">{{ t('overview.hub.dry') }}</option><option value="">{{ t('overview.hub.all') }}</option><option v-for="g in grips" :key="g">{{ g }}</option></RcSelect></label>
    </div>
    <header>
      <strong>{{ selected?.name }}</strong>
      <small v-if="preview">GT3 · {{ t('overview.hub.dry') }}</small>
      <button :disabled="pending || !uid" :aria-label="t('overview.hub.refresh')" @click="refresh++"><RefreshCw :size="16" /></button>
    </header>
    <p v-if="!uid || pending || failed || !ranking.length && !partial" role="status">{{ !uid ? t('overview.races.offline') : pending ? t('overview.hub.loading') : overLimit ? t('overview.hub.capacity') : failed ? t('overview.hub.error') : t('overview.hub.empty') }}</p>
    <template v-else>
      <p v-if="mine && !partial" class="result">P{{ mine.rank }} / {{ ranking.length }} · {{ mine.next ? gap(mine.next)+' '+t('overview.hub.next') : t('overview.hub.lead') }}</p>
      <div v-if="!preview" class="line labels"><span>#</span><span>{{ t('overview.hub.driver') }}</span><span class="car">{{ t('overview.hub.car') }}</span><span class="grip">Grip</span><span>{{ t('overview.hub.time') }}</span><span>Gap</span></div>
      <template v-for="row in visible" :key="row.uid">
        <button class="line" :class="{ mine: row.uid === uid }" :aria-expanded="expanded === row.uid" @click="expanded = expanded === row.uid ? '' : row.uid">
          <b>{{ row.rank }}</b><span>{{ row.uid === uid ? t('overview.hub.you') : row.name || t('overview.hub.driver') }}</span>
          <span v-if="!preview" class="car">{{ formatCarName(row.car) }}</span><span v-if="!preview" class="grip">{{ row.grip }}</span>
          <strong>{{ formatLapTime(row.ms) }}</strong><span>{{ gap(row.gap) }}</span>
        </button>
        <p v-if="expanded === row.uid" class="detail">
          {{ formatCarName(row.car) }} · {{ row.grip }} · {{ row.type === 2 ? t('overview.columns.race') : row.type === 1 ? t('overview.columns.qualify') : row.type === 0 ? t('overview.hub.practice') : t('overview.hub.other') }} · {{ metric(row.fuel,' L') }} · {{ t('overview.hub.air') }} {{ metric(row.air,'°') }} · {{ t('overview.hub.road') }} {{ metric(row.road,'°') }}
        </p>
      </template>
    </template>
    <small v-if="partial" role="status">{{ t('overview.hub.partial') }}</small>
    <RcButton v-if="preview" compact arrow :to="'/classifica?track='+track">{{ t('overview.hub.full') }}</RcButton>
  </div>
</template>

<style scoped lang="scss">
.ranking { width: 100%; max-width: 1200px; margin: 0 auto; color: var(--rc-ink); font-variant-numeric: tabular-nums; container-type: inline-size; }
.filters { display: grid; grid-template-columns: 2fr 1fr 2fr 1fr; gap: 12px; }
label, small, .labels, .detail, .line span:last-child { color: var(--rc-ink-check); font-size: 13px; }
label { min-width: 0; }
label :deep(select) { width: 100%; margin-top: 6px; }
header { display: flex; align-items: center; gap: 10px; margin: 24px 0 8px; }
strong, b { font-family: 'Racer Display', sans-serif; font-style: italic; }
header strong { font-size: clamp(18px, 5cqi, 32px); text-transform: uppercase; }
button:not(.rc-btn) { background: transparent; border: 0; color: inherit; cursor: pointer; }
header button { margin-left: auto; padding: 8px; }
.line { width: 100%; display: grid; grid-template-columns: 5% 1fr 1.4fr 12% 15% 11%; align-items: center; text-align: left; padding: 13px 10px; gap: 6px; }
button.line { border-top: 1px solid var(--rc-divider-soft); font-size: 15px; }
.line span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.line > :nth-last-child(-n+2) { text-align: right; }
button.line.mine { box-shadow: inset 3px 0 var(--rc-red); background: var(--rc-danger-fill); }
button.line:hover, .labels, .detail { background: var(--rc-surface-2); }
.line strong { font-size: 21px; }
p { margin: 0; padding: 12px 8px; }
.result { padding: 0 0 12px; font-size: 14px; }
.mini header { margin-top: 8px; }
.mini :deep(.rc-btn) { margin: 8px auto 0; display: flex; width: fit-content; }
@container (max-width: 760px) {
  .filters { grid-template-columns: 1.4fr 1fr; }
  .car, .grip { display: none; }
}
@mixin tight {
  grid-template-columns: 24px minmax(0,1fr) 84px 58px; font-size: 13px; gap: 3px; padding: 7px 5px;
  strong { font-size: 16px; }
}
.mini .line { @include tight; }
@container (max-width: 760px) { .ranking .line { @include tight; } }
</style>
