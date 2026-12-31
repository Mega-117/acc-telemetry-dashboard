<script setup lang="ts">
// ============================================
// TrackDetailPage - Track detail with projection-first data
// ============================================

import RcSelect from '~/components/ui/RcSelect.vue'
import RcButton from '~/components/ui/RcButton.vue'
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useGameContext } from '~/composables/useGameContext'
import { historyOptions, vehicleTrackDetail, HISTORY_GRIPS, type HistoryFilter } from '~/services/projections/vehicleHistory'
import type { SessionDocument } from '~/types/telemetry'
import { formatCarName, getCarCategory } from '~/utils/telemetryFormat'
import { usePhoneLayout } from '~/composables/usePhoneLayout'
import SessionFuelKey from '../sessions/SessionFuelKey.vue'
import RacingSessionList from '~/components/sessions/RacingSessionList.vue'
import PaginationControls from '~/components/ui/PaginationControls.vue'
import TrackTimesChart from '~/components/charts/TrackTimesChart.vue'
import type { CarCategory } from '~/utils/telemetryFormat'
import { usePilotContext } from '~/composables/usePilotContext'
import { useHeaderBack } from '~/composables/useHeaderBack'
import { useTelemetryGateway } from '~/composables/useTelemetryGateway'
import { RACE_FUEL_BUCKETS } from '~/services/telemetry/raceFuelClassification'
import type { TrackDetailProjection, TrackFuelBucketReference } from '~/types/trackProjections'
import { useI18n } from '~/i18n'


const props = defineProps<{
  trackId: string
  fromSession?: string
}>()

const emit = defineEmits<{
  back: []
  'go-to-session': [sessionId: string, routePath: string]
}>()

const phoneList = usePhoneLayout()
const { consultedGame } = useGameContext()
const { t, intlLocale } = useI18n()
const headerBack = useHeaderBack(() => emit('back'), () => props.fromSession ? t('tracks.backSession') : t('tracks.back'))
const targetUserId = usePilotContext()

function formatShortDate(isoDate: string | null): string {
  if (!isoDate) return ''
  const dateStr = isoDate.split('T')[0] ?? isoDate
  const [year = '0', month = '0', day = '0'] = dateStr.split('-')
  // Italian keeps its own short months; other languages use the browser's.
  if (intlLocale.value !== 'it-IT') return new Date(Number(year), Number(month) - 1, Number(day)).toLocaleDateString(intlLocale.value, { day: 'numeric', month: 'short', year: 'numeric' })
  const months = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
  return `${parseInt(day, 10)} ${months[parseInt(month, 10) - 1] ?? ''} ${year}`
}

const gripConditions = HISTORY_GRIPS
const RACE_FUEL_BUCKET_FILTERS = RACE_FUEL_BUCKETS
const selectedGrip = ref('Optimum')
const selectedCategory = ref<CarCategory | ''>('')
const selectedCar = ref('')
const ALL_FUELS = 'all'
const selectedRaceReferenceBucket = ref(ALL_FUELS)
const history = ref<SessionDocument[]>([])
const isProjectionLoading = ref(false)
const loadError = ref(false)
const savedFilters = useState<Record<string, HistoryFilter & { active?: boolean }>>('track-history-filters', () => ({}))
const options = computed(() => historyOptions(history.value, consultedGame.value, props.trackId))
const cars = computed(() => historyOptions(history.value.filter(s => !selectedCategory.value || getCarCategory(s.meta.car) === selectedCategory.value), consultedGame.value).cars)
const trackProjection = computed<TrackDetailProjection | null>(() => vehicleTrackDetail(history.value, consultedGame.value, props.trackId,
  { category: selectedCategory.value, car: selectedCar.value }, selectedGrip.value))
let revision = 0
async function loadTrackProjection() {
  const ticket = ++revision
  history.value = []
  isProjectionLoading.value = true
  loadError.value = false
  try {
    const data = await useTelemetryGateway(consultedGame.value).getVehicleHistory(targetUserId.value || undefined, props.trackId, true)
    if (ticket !== revision) return
    history.value = data
    const saved = savedFilters.value[`${targetUserId.value || 'self'}:${consultedGame.value}`]
    selectedCategory.value = consultedGame.value === 'acc' && saved?.active ? saved.category || '' : ''
    selectedCar.value = saved?.active ? saved.car || '' : consultedGame.value === 'acc' ? '' : options.value.defaultCar
    const availableGrips = [...new Set(data.flatMap(s => Object.entries(s.summary.best_by_grip || {}).filter(([, g]) => g.bestQualy || g.bestRace || g.bestAvgRace).map(([g]) => g)))]
    selectedGrip.value = availableGrips.includes('Optimum') ? 'Optimum' : availableGrips[0] || (consultedGame.value === 'acc' ? 'Optimum' : 'Unknown')
  } catch { if (ticket === revision) loadError.value = true }
  finally { if (ticket === revision) isProjectionLoading.value = false }
}
onMounted(loadTrackProjection)
watch(() => [props.trackId, targetUserId.value, consultedGame.value], loadTrackProjection)
watch(selectedCategory, () => { if (selectedCar.value && !cars.value.includes(selectedCar.value)) selectedCar.value = '' })
onBeforeUnmount(() => { revision++ })

const emptyTrack = {
  id: props.trackId,
  name: props.trackId.toUpperCase(),
  fullName: props.trackId,
  country: '-',
  countryCode: '??',
  length: '-',
  turns: 0,
  image: '/tracks/track_default.png',
  sessions: 0,
  lastSession: '-',
  bestQualy: null,
  bestRace: null,
  bestAvgRace: null,
  bestQualyConditions: null,
  bestRaceConditions: null,
  bestAvgRaceConditions: null,
  bestQualySessionId: null,
  bestRaceSessionId: null,
  bestAvgRaceSessionId: null,
  bestQualyDate: null,
  bestRaceDate: null,
  bestAvgRaceDate: null,
  bestQualyFuel: null,
  bestRaceFuel: null,
  bestAvgRaceFuel: null,
  bestRaceFuelBucket: null,
  bestAvgRaceFuelBucket: null,
  bestRaceSampleCount: null,
  bestAvgRaceSampleCount: null,
  bestRaceConfidence: null,
  bestAvgRaceConfidence: null,
  raceFuelBuckets: [],
  hasGripData: false
}

const track = computed(() => trackProjection.value?.track || emptyTrack)
const recentSessions = computed(() => (trackProjection.value?.recentSessions || [])
  .filter(session => session.laps > 0)
  .slice()
  .sort((a, b) => {
    const timestamp = (session: typeof a) => Date.parse(session.dateStart || `${session.date}T${session.time || '00:00'}`) || 0
    return timestamp(b) - timestamp(a)
  }))
const lastVisit = computed(() => recentSessions.value[0])
const activityStats = computed(() => trackProjection.value?.activity || {
  totalLaps: 0,
  validLaps: 0,
  validPercent: 0,
  totalTimeMs: 0,
  totalTimeFormatted: '0m',
  sessionCount: 0
})
const historicalTimes = computed(() => trackProjection.value?.historicalTimes || [])
const raceFuelBuckets = computed<TrackFuelBucketReference[]>(() => {
  const buckets = track.value.raceFuelBuckets || []
  return RACE_FUEL_BUCKET_FILTERS.map((bucket) => (
    buckets.find((item) => item.bucket === bucket) || createEmptyRaceFuelBucket(bucket)
  ))
})
const hasRaceFuelBucketData = computed(() => raceFuelBuckets.value.some((bucket) => bucket.hasData))
// PIP-829: every fuel load together, the same records the track list shows.
const allRaceFuels = computed<TrackFuelBucketReference>(() => {
  const best = track.value
  return {
    ...createEmptyRaceFuelBucket(ALL_FUELS),
    bestRace: best.bestRace, bestRaceFuel: best.bestRaceFuel, bestRaceDate: best.bestRaceDate, bestRaceSessionId: best.bestRaceSessionId,
    avgRace: best.bestAvgRace, avgRaceFuel: best.bestAvgRaceFuel ?? null, avgRaceDate: best.bestAvgRaceDate, avgRaceSessionId: best.bestAvgRaceSessionId,
    // The projection writes a temperature it does not have as 0.
    bestRaceAirTemp: best.bestRaceConditions?.airTemp || null, avgRaceAirTemp: best.bestAvgRaceConditions?.airTemp || null,
    hasData: !!(best.bestRace || best.bestAvgRace),
  }
})
const selectedRaceReference = computed(() => raceFuelBuckets.value
  .find(bucket => bucket.bucket === selectedRaceReferenceBucket.value) ?? allRaceFuels.value)

const currentPage = ref(1)
const itemsPerPage = 25
const totalPages = computed(() => Math.max(1, Math.ceil(recentSessions.value.length / itemsPerPage)))
const paginatedSessions = computed(() => {
  const start = (currentPage.value - 1) * itemsPerPage
  return recentSessions.value.slice(start, start + itemsPerPage)
})

const sessionGroups = computed(() => {
  const groups = new Map<string, typeof paginatedSessions.value>()
  for (const session of paginatedSessions.value) {
    const rows = groups.get(session.date) || []
    rows.push(session)
    groups.set(session.date, rows)
  }
  return [...groups].map(([date, sessions]) => ({
    date, sessions: sessions.map(session => ({ ...session, track: track.value.name }))
  }))
})

watch(() => [props.trackId, targetUserId.value, selectedCategory.value, selectedCar.value], () => { currentPage.value = 1 })

watch(totalPages, (pages) => {
  if (currentPage.value > pages) {
    currentPage.value = 1
  }
})

watch(selectedRaceReference, (reference) => {
  if (!reference.hasData) selectedRaceReferenceBucket.value = ALL_FUELS
})

function goToPage(page: number) {
  if (page >= 1 && page <= totalPages.value) {
    currentPage.value = page
  }
}

function createEmptyRaceFuelBucket(bucket: string): TrackFuelBucketReference {
  return {
    bucket,
    bestRace: null,
    bestRaceFuel: null,
    bestRaceAirTemp: null,
    bestRaceDate: null,
    bestRaceSessionId: null,
    bestRaceSampleCount: null,
    bestRaceConfidence: null,
    avgRace: null,
    avgRaceFuel: null,
    avgRaceAirTemp: null,
    avgRaceDate: null,
    avgRaceSessionId: null,
    avgRaceSampleCount: null,
    avgRaceConfidence: null,
    hasData: false
  }
}

const sessionsRef = ref<HTMLElement | null>(null)
async function onPageChange(page: number) {
  goToPage(page)
  await nextTick()
  const target = sessionsRef.value
  const container = target?.closest<HTMLElement>('[data-page-scroll]')
  if (target && container) {
    const top = container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top - 24
    container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }
}

function sessionRoute(id: string) {
  return targetUserId.value
    ? `/sessioni/${id}?userId=${encodeURIComponent(targetUserId.value)}`
    : `/sessioni/${id}`
}

function goToSession(id: string) {
  emit('go-to-session', id, sessionRoute(id))
}
</script>
<template>
  <LayoutPageContainer class="track-detail racing-data">
    <!-- Back button -->
    <RcButton v-if="!headerBack" class="back-button" @click="emit('back')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M19 12H5M12 19l-7-7 7-7"/>
      </svg>
      {{ props.fromSession ? t('tracks.backSession') : t('tracks.back') }}
    </RcButton>

    <!-- Track Header -->
    <div class="track-header">
      <div class="track-header-image">
        <UiResponsiveImage :src="track.image" :alt="track.name" sizes="(max-width: 760px) 88px, 104px" loading="eager" />
      </div>
      <div class="track-header-info">
        <div class="track-title-row">
          <h1 class="track-title">{{ track.name }}</h1>
          <span class="track-country-badge" :title="track.country">{{ track.countryCode }}</span>
        </div>
        <p v-if="!track.name.toLowerCase().includes(track.fullName.toLowerCase())" class="track-fullname">{{ track.fullName }}</p>
        <div class="track-meta">
          <span class="meta-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 2L2 7l10 5 10-5-10-5z"/>
              <path d="M2 17l10 5 10-5"/>
              <path d="M2 12l10 5 10-5"/>
            </svg>
            {{ track.length }}
          </span>
          <span class="meta-item">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
              <path d="M9 12l2 2 4-4"/>
            </svg>
            {{ t('tracks.turns', { n: track.turns }) }}
          </span>

        </div>
      </div>
    </div>
    <div class="track-history-filters">
      <div v-if="consultedGame === 'acc'" class="track-filter track-filter--category">
        <label for="track-category">{{ t('tracks.category') }}</label>
        <RcSelect compact id="track-category" v-model="selectedCategory">
          <option value="">{{ t('stats.all') }}</option>
          <option v-for="cat in options.categories" :key="cat" :value="cat">{{ cat }}</option>
        </RcSelect>
      </div>
      <div class="track-filter track-filter--car">
        <label for="track-car">{{ t('overview.races.car') }}</label>
        <RcSelect compact id="track-car" v-model="selectedCar">
          <option value="">{{ t('stats.all') }}</option>
          <option v-for="car in cars" :key="car" :value="car">{{ formatCarName(car) }}</option>
        </RcSelect>
      </div>
    </div>
    <!-- 2-Column Layout -->
    <div class="page-layout">
      <div class="track-summary">
        <button v-if="lastVisit && !isProjectionLoading && !loadError" type="button" class="last-visit" @click="goToSession(lastVisit.id)">
          <span class="last-visit__title">{{ t('overview.lastVisit') }}</span>
          <span>{{ formatShortDate(lastVisit.date) }} · {{ lastVisit.time }}</span>
          <span>{{ lastVisit.car }}</span>
          <strong v-if="lastVisit.bestQualy">Q {{ lastVisit.bestQualy }}</strong>
          <strong v-if="lastVisit.bestRace">G {{ lastVisit.bestRace }}</strong>
          <UiRacingIcon name="chevron" :size="16" aria-hidden="true" />
        </button>
        <div class="track-header-activity" :aria-label="t('tracks.activityAria')">
            <div class="activity-summary-item">
              <span class="activity-summary-label">{{ t('stats.trend.sessions') }}</span>
              <span class="activity-summary-value">{{ activityStats.sessionCount }}</span>
            </div>
            <div class="activity-summary-item">
              <span class="activity-summary-label">{{ t('stats.trend.laps') }}</span>
              <span class="activity-summary-value">{{ activityStats.totalLaps }}</span>
            </div>
            <div class="activity-summary-item">
              <span class="activity-summary-label">{{ t('tracks.validPct', { pct: activityStats.validPercent }) }}</span>
              <span class="activity-summary-value">{{ activityStats.validLaps }}</span>
            </div>
            <div class="activity-summary-item">
              <span class="activity-summary-label">{{ t('stats.trend.time') }}</span>
              <span class="activity-summary-value">{{ activityStats.totalTimeFormatted }}</span>
            </div>
          </div>
      </div>
      <div class="main-content">
        <TrackTimesChart :key="`${trackId}-${targetUserId}-${selectedCategory}-${selectedCar}`" :history="historicalTimes" :loading="isProjectionLoading" />
      </div>
      <!-- /main-content -->

      <!-- Sidebar (right - 35%) -->
      <aside class="sidebar">
        <!-- Best Times Section -->
        <div class="sidebar-section">
          <div class="section-header-row section-header-row--stacked">
            <div>
              <h2 class="section-title">{{ t('tracks.bestTimes') }}</h2>
            </div>
          </div>
          <div class="track-filter track-filter--grip">
            <label for="track-grip">Grip</label>
            <RcSelect compact id="track-grip" v-model="selectedGrip">
              <option v-for="grip in gripConditions" :key="grip" :value="grip">{{ grip === 'Unknown' ? t('common.notAvailable') : grip }}</option>
            </RcSelect>
          </div>

          <p v-if="consultedGame === 'evo' && selectedGrip === 'Unknown'" class="reference-empty-note">
            {{ t('tracks.noGrip') }}
          </p>

          <div class="best-reference-stack">
            <button
              type="button"
              :class="['best-reference-card best-reference-card--qualy', { 'best-reference-card--clickable': track.bestQualySessionId }]"
              :disabled="!track.bestQualySessionId"
              :title="t('tracks.goQualy')"
              @click="track.bestQualySessionId && goToSession(track.bestQualySessionId)"
            >
              <span class="reference-card-title">{{ t('stats.best.qualy') }}</span>
              <span class="reference-card-time">{{ track.bestQualy || '--:--.---' }}</span>
              <span class="reference-card-meta">
                <template v-if="track.bestQualyDate">{{ formatShortDate(track.bestQualyDate) }}</template>
                <template v-if="track.bestQualyFuel != null"> • {{ Math.round(track.bestQualyFuel) }}L</template>
                <template v-if="track.bestQualyConditions && Number.isFinite(track.bestQualyConditions.airTemp)"> • {{ track.bestQualyConditions.airTemp }}°C</template>
              </span>
              <span v-if="track.bestQualySessionId" class="fuel-cell-action" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 2 6 6-6 6"/></svg></span>
            </button>

            <div :class="['race-reference-card', { 'race-reference-card--empty': !selectedRaceReference.hasData }]">
              <div class="race-reference-card__head">
                <div>
                  <span class="reference-card-kicker">{{ t('sessionDetail.conditions.startFuel') }}</span>
                </div>
                <RcSelect compact v-model="selectedRaceReferenceBucket" class="race-reference-card__select" :aria-label="t('tracks.fuelAria')">
                  <option :value="ALL_FUELS">{{ t('tracks.allFuels') }}</option>
                  <option v-for="bucket in raceFuelBuckets" :key="bucket.bucket" :value="bucket.bucket" :disabled="!bucket.hasData">
                    {{ bucket.bucket }}L
                  </option>
                </RcSelect>
              </div>
              <div class="race-reference-card__metrics">
                <button
                  type="button"
                  :class="['race-reference-metric race-reference-metric--best', { 'race-reference-metric--clickable': selectedRaceReference.bestRaceSessionId }]"
                  :disabled="!selectedRaceReference.bestRaceSessionId"
                  :title="t('tracks.goRace')"
                  @click="selectedRaceReference.bestRaceSessionId && goToSession(selectedRaceReference.bestRaceSessionId)"
                >
                  <span class="reference-card-title">{{ t('stats.best.race') }}</span>
                  <span class="reference-card-time">{{ selectedRaceReference.bestRace || '--:--.---' }}</span>
                  <span class="reference-card-meta">
                    <template v-if="selectedRaceReference.bestRaceDate">{{ formatShortDate(selectedRaceReference.bestRaceDate) }}</template>
                    <template v-if="selectedRaceReference.bestRaceFuel != null"> • {{ Math.round(selectedRaceReference.bestRaceFuel) }}L</template>
                    <template v-if="selectedRaceReference.bestRaceAirTemp != null"> • {{ selectedRaceReference.bestRaceAirTemp }}°C</template>
                  </span>
                  <span v-if="selectedRaceReference.bestRaceSessionId" class="fuel-cell-action" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 2 6 6-6 6"/></svg></span>
                </button>
                <button
                  type="button"
                  :class="['race-reference-metric race-reference-metric--avg', { 'race-reference-metric--clickable': selectedRaceReference.avgRaceSessionId }]"
                  :disabled="!selectedRaceReference.avgRaceSessionId"
                  :title="t('tracks.goAvg')"
                  @click="selectedRaceReference.avgRaceSessionId && goToSession(selectedRaceReference.avgRaceSessionId)"
                >
                  <span class="reference-card-title">{{ t('stats.best.avgRace') }}</span>
                  <span class="reference-card-time">{{ selectedRaceReference.avgRace || '--:--.---' }}</span>
                  <span class="reference-card-meta">
                    <template v-if="selectedRaceReference.avgRaceDate">{{ formatShortDate(selectedRaceReference.avgRaceDate) }}</template>
                    <template v-if="selectedRaceReference.avgRaceFuel != null"> • {{ Math.round(selectedRaceReference.avgRaceFuel) }}L</template>
                    <template v-if="selectedRaceReference.avgRaceAirTemp != null"> • {{ selectedRaceReference.avgRaceAirTemp }}°C</template>
                  </span>
                  <span v-if="selectedRaceReference.avgRaceSessionId" class="fuel-cell-action" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2"><path d="m5 2 6 6-6 6"/></svg></span>
                </button>
              </div>
            </div>
          </div>
          <p v-if="!hasRaceFuelBucketData && !selectedRaceReference.hasData" class="no-data-hint no-data-hint--block">
            {{ t('tracks.noRaceRef', { what: selectedCar || selectedCategory || t('tracks.thisSelection'), grip: selectedGrip }) }}
          </p>
        </div>

      </aside>
    <section ref="sessionsRef" class="track-sessions" :aria-label="t('tracks.recent')">
      <div class="track-sessions__head">
        <h2 class="section-title">{{ t('tracks.recent') }}</h2>
        <SessionFuelKey v-if="phoneList && recentSessions.length && ['acc','evo'].includes(consultedGame)" />
      </div>
      <p v-if="isProjectionLoading" class="sessions-status sessions-status--late" role="status">{{ t('sessions.loading') }}</p>
      <p v-else-if="!recentSessions.length" class="sessions-status" role="status">{{ t('tracks.noSessions') }}</p>
      <RacingSessionList v-else class="sessions-list" :hide-track="!phoneList" :groups="sessionGroups" :session-href="sessionRoute" @go-to-session="goToSession" />
      <PaginationControls
        v-model:current-page="currentPage"
        variant="racing"
        :disabled="isProjectionLoading"
        :total-pages="totalPages"
        :total-items="recentSessions.length"
        :item-label="t('sessions.itemLabel')"
        @page-change="onPageChange"
      />
    </section>
    </div>
  </LayoutPageContainer>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/racing-settings' as controls;
.reference-empty-note { color: #999; font-size: 12px; line-height: 1.5; margin: 10px 0; }

.track-detail { @include controls.tokens; --rc-control-height: 34px; }
// Aspetto dal bottone comune .rc-btn: qui solo la spaziatura sotto.
.back-button { margin-bottom: 24px; }
.back-button svg { width: 16px; height: 16px; }
.track-header { display: flex; align-items: center; gap: 24px; margin-bottom: var(--rc-space-lg); }
.track-header-image { width: 104px; flex: 0 0 104px; aspect-ratio: 1; }
.track-header-image img { width: 100%; height: 100%; display: block; object-fit: cover; }
.track-header-info { flex: 1; min-width: 0; }
.track-title-row { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.track-title { @include controls.title; margin: 0; }
.track-country-badge { border: 1px solid var(--rc-line); padding: 4px 8px; color: var(--rc-muted); font-size: 11px; }
.track-fullname { margin: 0 0 12px; color: var(--rc-muted); font-size: 13px; }
.track-meta { display: flex; gap: 20px; flex-wrap: wrap; }
.meta-item { display: inline-flex; align-items: center; gap: 8px; color: var(--rc-muted); font-size: 12px; }
.meta-item svg { width: 14px; height: 14px; }
.track-header-activity { display: flex; flex-wrap: wrap; gap: 16px 32px; padding: 0 0 24px; margin-bottom: var(--rc-space-lg); border-bottom: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; }
.activity-summary-item + .activity-summary-item { border-left: 1px solid var(--rc-line); border-image: var(--rc-rule-y-soft) 1; padding-left: 32px; }
.activity-summary-item { display: flex; flex-direction: row-reverse; align-items: baseline; gap: 8px; }
.activity-summary-label { color: var(--rc-muted); font-size: 11px; }
.activity-summary-value { font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; }
.last-visit {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; width: 100%; padding: 14px 16px;
  margin-bottom: 20px; text-align: left; cursor: pointer; background: var(--rc-panel-veil);
  color: var(--rc-ink-soft); border: 0; border-left: 3px solid var(--rc-red); font: 500 14px/1.4 var(--rc-font-body);
  &__title, strong { color: var(--rc-ink); font: italic 700 18px/1.2 var(--rc-font-display); text-transform: uppercase; }
  strong { white-space: nowrap; }
  svg { margin-left: auto; }
  &:hover { background: var(--rc-surface-2); }
  &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: 3px; }
}
@media (max-width: 600px) {
  .last-visit { display: grid; grid-template-columns: 1fr auto; gap: 6px; }
  .last-visit span { grid-column: 1 / -1; overflow-wrap: anywhere; }
  .last-visit .last-visit__title { grid-area: 1 / 1; }
  .last-visit svg { grid-area: 1 / 2; }
}
.track-filter { display: flex; flex-direction: column; gap: 6px; }
.track-filter label { font-size: 11px; color: var(--rc-muted); }
.track-filter select, .race-reference-card__select { background-color: var(--rc-data-field); width: 148px; }
.track-history-filters { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 24px; }
.track-filter--car select { width: min(260px, 65vw); }
.track-filter--category select { width: 144px; }
.track-filter--grip { flex-direction: row; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.page-layout { display: grid; grid-template-columns: minmax(0, 1fr) 290px; gap: 28px; align-items: start; grid-template-areas: "summary summary" "chart references" "sessions references"; }
.track-summary { grid-area: summary; min-width: 0; }
.track-summary .track-header-activity { margin-bottom: 0; }
.main-content, .sidebar { min-width: 0; }
.main-content { grid-area: chart; }
.sidebar { grid-area: references; }
@media (min-width: 1201px) and (min-height: 850px) {
  .sidebar { position: sticky; top: 24px; }
}
.section-title { @include controls.section-title; margin: 0 0 20px; }
.sidebar .section-title { margin-bottom: 16px; }
.best-reference-stack { display: flex; flex-direction: column; gap: 16px; }
.race-reference-card { border-top: 1px solid var(--rc-line); border-image: var(--rc-rule-x-soft) 1; padding-top: 20px; margin-top: 4px; }
.best-reference-card, .race-reference-metric { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; width: 100%; padding: 14px 18px; border: 1px solid color-mix(in srgb, var(--reference-color) 36%, transparent); background: color-mix(in srgb, var(--reference-color) 10%, var(--rc-reference-base)); color: inherit; font: inherit; text-align: center; }
.best-reference-card--qualy { --reference-color: var(--racing-qualify); }
.race-reference-metric--best { --reference-color: var(--racing-race); }
.race-reference-metric--avg { --reference-color: var(--racing-practice); }
.best-reference-card:not(:disabled), .race-reference-metric:not(:disabled) { cursor: pointer; }
.best-reference-card:hover:not(:disabled), .race-reference-metric:hover:not(:disabled) { background: color-mix(in srgb, var(--reference-color) 16%, var(--rc-reference-base)); border-color: color-mix(in srgb, var(--reference-color) 60%, transparent); }
.best-reference-card:focus-visible, .race-reference-metric:focus-visible { outline: 2px solid white; outline-offset: 3px; }
.reference-card-title { font-size: 11px; color: var(--rc-muted); }
.reference-card-time { font-size: 23px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--reference-color); }
.reference-card-meta { min-height: 15px; font-size: 11px; line-height: 1.4; color: var(--rc-muted); }
.race-reference-card__head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.reference-card-kicker { font-size: 11px; color: var(--rc-muted); }
.race-reference-card__select { width: 112px; }
.race-reference-card__metrics { display: grid; gap: 12px; }
.fuel-cell-action { position: absolute; right: 12px; top: 12px; color: var(--rc-muted); font-size: 13px; }
.no-data-hint, .sessions-status { color: var(--rc-muted); font-size: 12px; line-height: 1.6; }
.sessions-status--late { animation: rc-status-late 200ms 400ms both; }
@keyframes rc-status-late { from { opacity: 0; } }
.track-sessions { grid-area: sessions; min-width: 0; margin-top: 12px; scroll-margin-top: 24px; }
.track-sessions__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: var(--rc-space-lg); }
.track-sessions__head .section-title { margin: 0; }
.track-sessions :deep(.pagination) { margin-top: 28px; }
@media (max-width: 1200px) {
  .track-header { flex-wrap: wrap; }
  .page-layout { grid-template-columns: 1fr; grid-template-areas: "references" "summary" "chart" "sessions"; }
  .best-reference-stack { display: grid; grid-template-columns: 1fr 2fr; align-items: start; }
  .race-reference-card__metrics { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 600px) {
  .track-header-image { width: 88px; flex-basis: 88px; }
  .track-header { gap: 16px; }
  .track-header-activity { display: grid; grid-template-columns: repeat(2, max-content); gap: 16px 24px; }
  .activity-summary-item { justify-content: flex-end; }
  .activity-summary-item + .activity-summary-item { border: 0; padding: 0; }
  .track-filter--category { flex-basis: 100%; margin-left: 0; }
  .best-reference-stack, .race-reference-card__metrics { grid-template-columns: 1fr; }
}
// PIP-823: the two filters side by side on a phone.
@media (max-width: 700px) {
  .track-history-filters .track-filter { flex: 1 1 0; min-width: 0; margin-left: 0; select { width: 100%; } }
}
@media(max-width:700px) {
  .sidebar-section:has(.best-reference-stack) {
    .section-header-row {margin-bottom:10px}
    .track-filter--grip,.race-reference-card__head {margin:0}
    label,.reference-card-kicker,.reference-card-meta {font-size:13px}
    .best-reference-stack,.race-reference-card__metrics {gap:0}
    .race-reference-card {margin:0;padding-top:12px}
    .best-reference-card,.race-reference-metric {
      display:grid;grid-template-columns:1fr auto;gap:4px 8px;padding:16px 21px 16px 0;
      border:0;background:transparent;text-align:left;
      &:active {background:var(--rc-surface-2)}
    }
    .race-reference-metric + .race-reference-metric {border-top:1px solid;border-image:var(--rc-rule-x-soft) 1}
    .reference-card-title,.reference-card-time {font:italic 700 16px/1.2 var(--rc-font-display);text-transform:uppercase}
    .reference-card-title {color:var(--rc-ink)}
    .reference-card-time {font-size:21px}
    .reference-card-meta {grid-column:1/-1}
    .fuel-cell-action {right:0;top:50%;transform:translateY(-50%);display:flex}
  }
}
@media (max-width: 1200px) {
  .page-layout { grid-template-columns: minmax(0,1fr); gap: 20px; }
  .last-visit__title, .reference-card-meta { font-size: 13px; line-height: 1.35; }
}
</style>

