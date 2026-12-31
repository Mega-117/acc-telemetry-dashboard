<script setup lang="ts">
// ============================================
// PistePage - Track grid using the existing overview projection
// Projection-first via telemetry gateway
// ============================================

import RcSelect from '~/components/ui/RcSelect.vue'
import TrackCar from '~/components/cards/TrackCar.vue'
import { getCarCategory, formatCarName } from '~/utils/telemetryFormat'
import { TRACK_CARD_SIZES } from '~/utils/responsiveImage'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { usePilotContext } from '~/composables/usePilotContext'
import { usePublicPath } from '~/composables/usePublicPath'
import { useTelemetryGateway } from '~/composables/useTelemetryGateway'
import type { TrackOverviewProjectionItem } from '~/types/trackProjections'
import { useGameContext } from '~/composables/useGameContext'
import { buildCommonTrackOverview } from '~/services/projections/buildCommonTrackOverview'
import { historyOptions, type HistoryFilter } from '~/services/projections/vehicleHistory'
import type { SessionDocument } from '~/types/telemetry'
import GameContextTransition from '~/components/layout/GameContextTransition.vue'
import TrackImagePlaceholder from '~/components/cards/TrackImagePlaceholder.vue'
import { useI18n } from '~/i18n'
const { consultedGame } = useGameContext()

const { getPublicPath } = usePublicPath()
const { t, intlLocale } = useI18n()

type TrackDisplay = TrackOverviewProjectionItem

function results(track: TrackDisplay) {
  return [
    { kind: 'qualy', label: t('overview.columns.qualify'), short: t('sessions.list.qualifyAbbr'), time: track.bestQualy, car: track.bestQualyCar },
    { kind: 'race', label: t('overview.columns.race'), short: t('sessions.list.raceAbbr'), time: track.bestRace, car: track.bestRaceCar },
  ]
}

const emit = defineEmits<{
  'go-to-track': [trackId: string]
}>()

const targetUserId = usePilotContext()
const props = defineProps<{ initialTracks?: TrackDisplay[]; initialSessions?: SessionDocument[] }>()
const initialTracks = ref<TrackDisplay[]>(props.initialTracks || [])
const sessions = ref<SessionDocument[]>(props.initialSessions || [])
const filters = useState<Record<string, HistoryFilter & { active?: boolean }>>('track-history-filters', () => ({}))
const filterKey = computed(() => `${targetUserId.value || 'self'}:${consultedGame.value}`)
const filter = computed<HistoryFilter>(() => filters.value[filterKey.value] ?? { category: '', car: '' })
const options = computed(() => historyOptions(sessions.value, consultedGame.value))
const cars = computed(() => historyOptions(sessions.value.filter(s => !filter.value.category || getCarCategory(s.meta.car) === filter.value.category), consultedGame.value).cars)
const sortedTracks = computed(() => sessions.value.length || !initialTracks.value.length
  ? buildCommonTrackOverview(sessions.value, consultedGame.value, filter.value) : initialTracks.value)
function changeFilter(field: 'category' | 'car', event: Event) {
  const value = (event.target as HTMLSelectElement).value
  filters.value[filterKey.value] = { ...filter.value, [field]: value as HistoryFilter['category'], ...(field === 'category' ? { car: '' } : {}), active: true }
}
const loading = ref(false)
const failed = ref(false)
let revision = 0


async function loadTracks() {
  const ticket = ++revision
  sessions.value = []
  if (ticket > 1) initialTracks.value = []
  loading.value = true
  failed.value = false
  try {
    const result = await useTelemetryGateway(consultedGame.value).getVehicleHistory(targetUserId.value || undefined)
    if (ticket === revision) { sessions.value = result; initialTracks.value = [] }
  } catch { if (ticket === revision) failed.value = true }
  finally { if (ticket === revision) loading.value = false }
}

function handleCacheInvalidated(event: Event) {
  const detail = (event as CustomEvent<{ uid?: string | null }>).detail || {}
  if (!targetUserId.value || !detail.uid || detail.uid === targetUserId.value) {
    void loadTracks()
  }
}

watch([targetUserId, consultedGame], loadTracks, { immediate: props.initialSessions === undefined, flush: 'sync' })

onMounted(() => {
  window.addEventListener('acc:telemetry-cache-invalidated', handleCacheInvalidated)
})

onBeforeUnmount(() => {
  revision++
  window.removeEventListener('acc:telemetry-cache-invalidated', handleCacheInvalidated)
})

function formatDateDisplay(dateStr?: string): string {
  if (!dateStr) return t('tracks.noSession')
  const date = new Date(dateStr)
  // Italian keeps its own short months; other languages use the browser's.
  if (intlLocale.value !== 'it-IT' && !Number.isNaN(date.getTime())) return date.toLocaleDateString(intlLocale.value, { day: 'numeric', month: 'short', year: 'numeric' })
  const day = date.getDate()
  const months = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic']
  const month = months[date.getMonth()]
  const year = date.getFullYear()
  return `${day} ${month} ${year}`
}

function goToTrack(id: string) {
  emit('go-to-track', id)
}
</script>
<template>
  <LayoutPageContainer>
    <GameContextTransition class="track-catalog" :game-id="consultedGame" :busy="loading">
    <p v-if="failed" role="alert">{{ t('tracks.loadError') }} <button @click="loadTracks">{{ t('common.retry') }}</button></p>
    <p v-else-if="!loading && !sortedTracks.length">{{ t('tracks.empty') }}</p>
    <div class="history-filters">
      <label v-if="consultedGame === 'acc'">{{ t('tracks.category') }}
        <RcSelect compact :model-value="filter.category || ''" @change="changeFilter('category', $event)"><option value="">{{ t('stats.all') }}</option><option v-for="category in options.categories" :key="category" :value="category">{{ category }}</option></RcSelect>
      </label>
      <label>{{ t('overview.races.car') }}
        <RcSelect compact width="car" :model-value="filter.car || ''" @change="changeFilter('car', $event)"><option value="">{{ t('stats.all') }}</option><option v-for="car in cars" :key="car" :value="car">{{ formatCarName(car) }}</option></RcSelect>
      </label>
      <p class="page-subtitle">
        {{ t('tracks.visited', { count: sortedTracks.filter(track => track.sessions > 0).length, total: sortedTracks.length }) }}
      </p>
    </div>
    <div class="tracks-grid">
      <a
        v-for="(track, index) in sortedTracks"
        :key="track.id"
        :href="getPublicPath(`/piste/${encodeURIComponent(track.id)}`)"
        class="track-card"
        :class="{ 'track-card--unplayed': track.sessions === 0 }"
        :aria-label="t('tracks.cardAria', { track: track.name })"
        :aria-describedby="'stats-' + track.id + ' times-' + track.id"
        @click.prevent="goToTrack(track.id)"
      >
        <div class="track-card__surface">
          <div class="card-image-section">
            <UiResponsiveImage
              v-if="track.image && !track.image.endsWith('/track_nordschleife_placeholder.svg')"
              :src="track.image"
              :sizes="TRACK_CARD_SIZES"
              :alt="track.name"
              class="card-track-image"
              :loading="index < 6 ? 'eager' : 'lazy'"
            />
            <TrackImagePlaceholder v-else hide-name :name="track.name" class="card-track-image" />
            <div class="track-caption">
              <h2 class="track-name">{{ track.name }}</h2>
              <div :id="'stats-' + track.id" class="track-stats">
                <span>{{ track.sessions }} {{ track.sessions === 1 ? t('stats.session') : t('stats.sessions') }}</span>
                <template v-if="track.lastSession"><span aria-hidden="true">·</span><span :title="`${t('overview.lastSession')}: ${formatDateDisplay(track.lastSession)}`">{{ formatDateDisplay(track.lastSession) }}</span></template>
              </div>
            </div>
          </div>
          <div class="card-content">
            <div :id="'times-' + track.id" class="track-times">
              <div v-for="result in results(track)" :key="result.kind" class="track-result"
                :class="['track-result--' + result.kind, { 'track-result--empty': !result.time }]">
                <span class="sr-only">{{ result.label }} {{ result.time || t('tracks.na') }}</span>
                <abbr aria-hidden="true" :title="result.label">{{ result.short }}</abbr>
                <span aria-hidden="true" class="track-result__time">{{ result.time || '—:—.---' }}</span>
                <TrackCar v-if="result.time && result.car" :car="result.car" />
              </div>
            </div>
          </div>
        </div>
      </a>
    </div>
    </GameContextTransition>
  </LayoutPageContainer>
</template>

<style scoped lang="scss">
@use '@/assets/scss/phone' as phone;
@use '@/assets/scss/racing-settings' as controls;
// Una riga sola: i filtri a sinistra, il conteggio a destra sulla stessa base.
.history-filters { @include controls.tokens; display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; margin-bottom: 24px; }
.history-filters .racing-select--car { width: 232px; max-width: 100%; }
.history-filters label { display: grid; gap: 6px; font-size: 11px; line-height: 1.2; color: var(--rc-ink-muted); }
.page-subtitle { margin: 0 0 0 auto; color: var(--rc-ink-muted); font-size: 12px; line-height: 34px; }
.track-catalog { container: tracks / inline-size; }
.tracks-grid { display: grid; grid-template-columns: repeat(5,minmax(0,1fr)); gap: 24px; }
.track-card { --card-cut: 12px; --card-border: var(--rc-border); position: relative; display: block; min-width: 0; padding: 1px; background: transparent; color: var(--rc-ink); text-decoration: none; clip-path: polygon(0 0,calc(100% - var(--card-cut)) 0,100% var(--card-cut),100% 100%,0 100%); }
/* A hollow polygon preserves the diagonal border without filling the card. */
.track-card::after { content: ''; position: absolute; inset: 0; pointer-events: none; background: var(--card-border); clip-path: polygon(evenodd,0 0,calc(100% - 12px) 0,100% 12px,100% 100%,0 100%,0 0,1px 1px,1px calc(100% - 1px),calc(100% - 1px) calc(100% - 1px),calc(100% - 1px) 12.414px,calc(100% - 12.414px) 1px,1px 1px); }
.track-card__surface { height: 100%; background: transparent; }
.track-card::after { transition: background-color .18s; }
.track-card:hover { --card-border: #ffffff66; }
.track-card:focus-visible { --card-border: #fff; outline: none; }
.track-card--unplayed:not(:hover, :focus-visible) { --card-border: #ffffff20; }
.track-card--unplayed .card-track-image { opacity: .55; }
.track-card--unplayed .card-content { opacity: .65; }

.card-image-section { position: relative; display: grid; align-items: end; isolation: isolate; aspect-ratio: 1; min-height: min-content; overflow: hidden; background: #090b0e; }
.card-track-image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center; z-index: -1; }
.track-caption { padding: 38px 12px 10px; background: var(--rc-track-shade); color: var(--rc-ink); }
.track-name { margin: 0 0 4px; font: italic 700 clamp(14px, 7.25cqi, 22px)/1.04 var(--rc-font-display); letter-spacing: -.015em; text-transform: uppercase; overflow-wrap: anywhere; text-wrap: balance; text-shadow: 0 1px 5px #000; }
.track-stats { display: flex; flex-wrap: wrap; column-gap: 4px; font: 500 12px/1.35 var(--rc-font-body); color: var(--rc-track-caption); }
.card-content { padding: 7px 12px; background: var(--rc-track-results); }
.track-result { display: grid; min-height: 22px; grid-template-columns: 26px 20px 1fr; gap: 5px; align-items: center; padding: 5px 0; }
.track-result abbr { padding-left: 7px; border-left: 3px solid var(--racing-qualify); font: italic 700 17px/1 var(--rc-font-display); text-decoration: none; }
.track-result--race abbr { border-color: var(--racing-race); }
.track-result__time { grid-area: 1 / 3; text-align: right; font: italic 700 clamp(17px,1.34vw,21px)/1.15 var(--rc-font-display); font-variant-numeric: tabular-nums; white-space: nowrap; }
.track-result .track-car { grid-area: 1 / 2; }
.track-result--empty { color: var(--rc-ink-muted); }
.track-result--empty abbr { border-color: var(--rc-section-line); }
.track-card__surface { container-type: inline-size; }
@container (max-width: 185px) {
  .track-caption { padding: 34px 9px 8px; }
  .track-stats { font-size: 11px; }
  .card-content { padding: 5px 9px; }
  .track-result { grid-template-columns: 22px 18px 1fr; gap: 3px; }
  .track-result abbr { font-size: 15px; padding-left: 5px; }
  .track-result__time { font-size: clamp(14px,10cqi,17px); }
}
@container (max-width: 155px) {
  .track-stats span[aria-hidden] { display: none; }
  .track-stats { flex-direction: column; }
  .track-caption { padding-inline: 6px; }
  .card-content { padding-inline: 6px; }
}
/* Six square photos fit once the available space allows 225px per card. */
@container tracks (min-width: 1450px) { .tracks-grid { grid-template-columns: repeat(6,minmax(0,1fr)); gap: 20px; } }
@container tracks (max-width: 1119px) { .tracks-grid { grid-template-columns: repeat(4,minmax(0,1fr)); gap: 18px; } }
@container tracks (max-width: 759px) { .tracks-grid { grid-template-columns: repeat(3,minmax(0,1fr)); gap: 14px; } }
@container tracks (max-width: 519px) { .tracks-grid { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; } }
@media(prefers-reduced-motion: reduce) { .track-card::after { transition: none; } }
.tracks-grid { @include controls.tokens; }

// PIP-823: the two filters side by side, the count on its own line.
@include phone.phone {
  .history-filters label { flex: 1 1 0; min-width: 0; .racing-select { width: 100%; } }
  .page-subtitle { flex: 1 0 100%; margin: 0; line-height: 1.3; }
}
@include phone.touch {
  .card-image-section { aspect-ratio: auto; height: 128px; }
  .track-result__time { font-size: clamp(15px,11cqi,18px); }
  .track-name { font-size: clamp(16px,10cqi,20px); overflow-wrap: anywhere; }
  .track-stats, .history-filters label, .page-subtitle { font-size: 13px; }
  @media (min-width: 768px) { .card-image-section { height: 176px; } }
  @media (max-height: 500px) { .card-image-section { height: 108px; } }
}
</style>
