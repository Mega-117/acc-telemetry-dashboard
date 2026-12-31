<script setup lang="ts">
// ============================================
// SessioniPage - Sessions list with filters
// Uses server-side pagination + local offline fallback
// ============================================

import SessionFuelKey from '../sessions/SessionFuelKey.vue'
import RcButton from '~/components/ui/RcButton.vue'
import RcSelect from '~/components/ui/RcSelect.vue'
import { useGameContext } from '~/composables/useGameContext'
import { gameLabel } from '~/services/telemetry/gameCatalog'
import GameContextTransition from '~/components/layout/GameContextTransition.vue'
import { sessionGame, sessionFilterType, sessionCarCategory } from '~/services/telemetry/gameIdentity'
import RacingSessionList from '~/components/sessions/RacingSessionList.vue'
import RcSegmented from '~/components/ui/RcSegmented.vue'
import { useI18n } from '~/i18n'
import { sessionTiming } from '~/services/telemetry/fuelHistorySummary'
import { ref, computed, onBeforeUnmount, onMounted, shallowRef, watch, nextTick } from 'vue'
import { 
  formatLapTime, 
  formatTime,
  getSessionTypeLabel,
  CAR_CATEGORIES,
  type CarCategory
} from '~/utils/telemetryFormat'
import { usePilotContext } from '~/composables/usePilotContext'
import { useTelemetryGateway } from '~/composables/useTelemetryGateway'
import { positionOf, useListEnd } from '~/composables/useListEnd'
import { useTouchLayout } from '~/composables/usePhoneLayout'
import { joinSessionPages, keepSessionList, takeSessionList } from '~/services/ui/sessionListMemory'
import type { SessionDocument } from '~/types/telemetry'
import { iracingFacets, type SessionPagerFilters } from '~/composables/useSessionPager'
import { simulatorById } from '~/simulators/registry'
import { ACC_CAR_OPTIONS, ACC_TRACK_OPTIONS } from '~/constants/accCatalog'

// Emit to parent for navigation
const { t } = useI18n()
const emit = defineEmits<{
  'go-to-session': [sessionId: string]
}>()

// Types
type SessionType = 'practice' | 'qualify' | 'race'
type DisplaySessionType = SessionType | 'unknown'
const { consultedGame } = useGameContext()
const filterGame = consultedGame

interface DisplaySession {
  id: string
  date: string
  time: string
  type: DisplaySessionType
  game?: string
  track: string
  trackRaw: string
  car: string
  carRaw: string
  carCategory: CarCategory | null
  laps: number
  lapsValid: number
  stints: number
  bestQualy?: string
  bestRace?: string
  bestLap?: string
  source?: 'cloud' | 'local'
  syncState?: 'synced' | 'pending_sync' | 'local_only' | 'sync_failed'
}

const props = defineProps<{ initiallyPrepared?: boolean, /** The coach's page shows a session in place of the list: the one just left. */ returnedFrom?: string }>()
const ITEMS_PER_PAGE = 25

// Get pilot context (will be set when coach views a pilot)
const targetUserId = usePilotContext()

// === PAGED DATA SOURCE ===
const telemetryGateway = useTelemetryGateway()
const {
  pagerSessions: rawSessions,
  pagerState,
  pagerError,
  pagerIsOnline: isOnline
} = telemetryGateway

// PIP-823 (rule T5): on a phone the pages add up while scrolling. `earlier` holds those before the pager's current one:
// it is filled BEFORE asking for the next page (same rows, no jump) and emptied before any restart, so an answer that
// arrives late or fails can never mix two pilots, games or filters.
const isTouch = useTouchLayout()
const earlier = shallowRef<SessionDocument[]>([])
const listOwner = () => `${targetUserId.value || ''}|${filterGame.value}`
const restored = isTouch.value && typeof window !== 'undefined' ? takeSessionList(listOwner(), props.returnedFrom ? encodeURIComponent(props.returnedFrom) : window.history.state?.forward) : null
if (restored) earlier.value = restored.earlier
// Between two pilots (or games) the pager still holds the rows of the one before: they are not shown as the new one's.
const rowsOwner = ref(listOwner())
const shownSessions = computed(() => !isTouch.value ? rawSessions.value
  : rowsOwner.value === listOwner() ? joinSessionPages(earlier.value, rawSessions.value) : [])

const isLoading = computed(() => pagerState.value.loading)
const currentPage = ref(1)

const filterTypeToNumeric: Record<SessionType, number> = {
  practice: 0,
  qualify: 1,
  race: 2
}

function formatDateKey(date: Date): string {
  const year = date.getFullYear()
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getRangeStartKey(range: 'today' | '7d' | '30d' | 'all'): string | null {
  if (range === 'all') return null
  const now = new Date()
  const start = new Date(now)
  if (range === 'today') {
    return formatDateKey(start)
  }
  const days = range === '7d' ? 7 : 30
  start.setDate(now.getDate() - days)
  return formatDateKey(start)
}

function getRangeStartIso(range: 'today' | '7d' | '30d' | 'all'): string | null {
  if (range === 'all') return null
  const now = new Date()
  const start = new Date(now)
  if (range === 'today') {
    start.setHours(0, 0, 0, 0)
    return start.toISOString()
  }
  const days = range === '7d' ? 7 : 30
  start.setDate(now.getDate() - days)
  start.setHours(0, 0, 0, 0)
  return start.toISOString()
}

function normalizeFilterToken(input?: string | null): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function matchesFilterToken(filterValue: string, candidates: string[]): boolean {
  if (filterValue === 'all') return true
  const normalizedFilter = normalizeFilterToken(filterValue)
  return candidates.some(candidate => normalizeFilterToken(candidate) === normalizedFilter)
}

function normalizeCatalogCategory(category: string): CarCategory {
  const upper = category.toUpperCase()
  return upper === 'CUP' ? 'CUP' : upper as CarCategory
}

function buildServerFilters(): SessionPagerFilters {
  return {
    gameId: filterGame.value === 'all' ? null : filterGame.value,
    sessionTypes: filterType.value === 'all' ? [] : [filterTypeToNumeric[filterType.value]],
    fromDateIso: getRangeStartIso(filterTimeRange.value),
    toDateIso: filterTimeRange.value === 'all' ? null : new Date().toISOString(),
    track: filterTrack.value === 'all' ? null : filterTrack.value,
    car: filterCar.value === 'all' ? null : filterCar.value,
    carCategory: filterCarCategory.value === 'all' ? null : filterCarCategory.value,
    hideEmpty: true
  }
}

// The filters of the list on screen. "Oggi" holds the time of the click: a new time for page 2 would be, for the pager,
// another list to start again.
let listFilters: SessionPagerFilters | null = restored?.serverFilters ?? null

async function reloadFirstPage(forceReset = false) {
  earlier.value = []
  autoLoad.value = true
  // A new list starts from its first row, wherever the old one had been left.
  if (isTouch.value) positionOf(sessionsRef.value)?.scrollTo({ top: 0, behavior: 'instant' })
  const owner = listOwner()
  listFilters = buildServerFilters()
  await telemetryGateway.getSessionsPage(
    targetUserId.value || undefined,
    listFilters,
    1,
    ITEMS_PER_PAGE,
    forceReset
  )
  if (owner === listOwner() && !pagerError.value) rowsOwner.value = owner
  currentPage.value = pagerState.value.currentPage
}

// Asks for the next page. The rows are already on screen if it fails: "Carica altre" asks for the same page again.
const autoLoad = ref(true)
async function loadMore() {
  if (isLoading.value || !pagerState.value.hasNext) return
  const before = shownSessions.value.length
  const page = pagerState.value.currentPage + 1
  const filters = listFilters ??= buildServerFilters()
  earlier.value = shownSessions.value
  await telemetryGateway.getSessionsPage(targetUserId.value || undefined, filters, page, ITEMS_PER_PAGE, false)
  // Another list meanwhile: that one has its own answer. Same list, page not read (error, no network): only the button asks again.
  if (filters !== listFilters) return
  if (pagerState.value.currentPage !== page) { autoLoad.value = false; return }
  currentPage.value = page
  autoLoad.value = !pagerError.value && shownSessions.value.length > before
}
const listEnd = ref<HTMLElement | null>(null)
useListEnd(listEnd, () => shownSessions.value.length, isLoading, () => { if (autoLoad.value) void loadMore() })

onMounted(async () => {
  if (restored) {
    await telemetryGateway.getSessionsPage(targetUserId.value || undefined, listFilters ??= buildServerFilters(), restored.page, ITEMS_PER_PAGE, false)
    currentPage.value = pagerState.value.currentPage
    await nextTick()
    positionOf(sessionsRef.value)?.scrollTo({ top: restored.scrollTop, behavior: 'instant' })
    return
  }
  if (!props.initiallyPrepared) await reloadFirstPage()
})

function handleCacheInvalidated(event: Event) {
  const detail = (event as CustomEvent<{ uid?: string | null }>).detail || {}
  if (!targetUserId.value || !detail.uid || detail.uid === targetUserId.value) {
    void reloadFirstPage(true)
  }
}

onMounted(() => {
  window.addEventListener('acc:telemetry-cache-invalidated', handleCacheInvalidated)
})

onBeforeUnmount(() => {
  window.removeEventListener('acc:telemetry-cache-invalidated', handleCacheInvalidated)
})

watch(
  () => targetUserId.value,
  async () => {
    await reloadFirstPage()
  }
)

// PIP-794: each game writes its track and car its own way (its module); a session of a game the registry does not
// know shows its names as recorded, never through ACC's catalog (Sol 13/12).
const RAW_PRESENTATION = { track: (m: { track?: string | null }) => m.track ?? '', car: (m: { car?: string | null }) => m.car ?? '', bestWithoutValidLaps: false }
const presentationOf = (s: Parameters<typeof sessionGame>[0]) => simulatorById(sessionGame(s))?.presentation ?? RAW_PRESENTATION

// Transform Firebase sessions to display format
const sessions = computed<DisplaySession[]>(() => {
  return shownSessions.value.filter(s => sessionGame(s) === filterGame.value).map(s => {
    const filterType = sessionFilterType(s)
    const sessionType = filterType === null ? 'unknown' : getSessionTypeLabel(filterType)
    const dateStr = s.meta.date_start?.split('T')[0] || ''
    const timing = sessionTiming(s)
    
    return {
      id: s.sessionId,
      game: gameLabel(sessionGame(s)),
      date: dateStr,
      time: formatTime(s.meta.date_start),
      type: sessionType,
      track: presentationOf(s).track(s.meta),
      trackRaw: s.meta.track || '',
      car: presentationOf(s).car(s.meta),
      carRaw: s.meta.car || '',
      carCategory: sessionCarCategory(s),
      laps: s.summary.laps || 0,
      lapsValid: s.summary.lapsValid || 0,
      stints: s.summary.stintCount ?? 0,
      // Use stint-based best times (fuel-band classified)
      bestQualy: timing.qualyMs
        ? formatLapTime(timing.qualyMs)
        : undefined,
      bestRace: timing.raceMs
        ? formatLapTime(timing.raceMs)
        : undefined,
      // PIP-793: iRacing has no lap validity: its fastest lap is shown as it is.
      bestLap: (s.summary.lapsValid > 0 || presentationOf(s).bestWithoutValidLaps) && s.summary.bestLap != null && s.summary.bestLap > 0 ? formatLapTime(s.summary.bestLap) : undefined,
      source: s.source as 'cloud' | 'local' | undefined,
      syncState: s.syncState as 'synced' | 'pending_sync' | 'local_only' | 'sync_failed' | undefined
    }
  })
})

// === FILTER STATE ===
const filterType = ref((restored?.filters.type ?? 'all') as 'all' | SessionType)
const filterTrack = ref(restored?.filters.track ?? 'all')
const filterCarCategory = ref((restored?.filters.category ?? 'all') as 'all' | CarCategory)
const filterCar = ref(restored?.filters.car ?? 'all')
const filterTimeRange = ref((restored?.filters.range ?? 'all') as 'today' | '7d' | '30d' | 'all')
// 01/11: on a phone the four selects fold behind a "Filtri" button (with how many are set), as usual on mobile.

const filtersOpen = ref(false)
const typeOptions = computed(() => (['all', 'practice', 'qualify', 'race'] as const).map(value => ({
  value, label: value === 'all' ? t('sessions.filters.all') : getTypeLabel(value),
})))
const filterBar = ref<HTMLElement>()
async function resetFilters() {
  filterType.value = 'all'
  filterTrack.value = 'all'
  filterCarCategory.value = 'all'
  filterCar.value = 'all'
  filterTimeRange.value = 'all'
  await nextTick()
  const bar = filterBar.value
  const tab = bar?.querySelector<HTMLButtonElement>('.racing-filter-tabs [aria-pressed="true"]')
  const target = !filtersOpen.value && bar?.querySelector<HTMLElement>('.filters-toggle')?.offsetWidth
    ? bar.querySelector<HTMLButtonElement>('.filters-toggle') : tab
  target?.focus({ preventScroll: true })
}
const activeFilters = computed(() => [filterType.value, filterTrack.value, filterCarCategory.value, filterCar.value, filterTimeRange.value].filter(v => v !== 'all').length)
// PIP-728 (owner 21/12: a click answers within 100 ms, the page within 300): the filters are buttons and drop-downs,
// not typing - the list reloads at once (the 300 ms wait made every filter click at least that slow). Two quick
// changes are safe: the pager keeps only the answer of the latest request (isCurrent).
watch(
  [filterGame, filterType, filterTrack, filterCarCategory, filterCar, filterTimeRange],
  () => { void reloadFirstPage(true) },
  { flush: 'post' },
)

watch(filterCarCategory, () => {
  if (filterCar.value !== 'all' && !carOptions.value.some(car => car.id === filterCar.value)) {
    filterCar.value = 'all'
  }
})

watch(filterGame, () => { filterTrack.value = 'all'; filterCar.value = 'all'; filterCarCategory.value = 'all'; filterType.value = 'all' })
const trackOptions = computed(() => filterGame.value === 'acc' ? ACC_TRACK_OPTIONS
  : (simulatorById(filterGame.value)?.sessionSource === 'local' ? iracingFacets.value.tracks : [...new Set(shownSessions.value.map(s => s.meta.track))]).map(id => ({ id, name: id })))
const carOptions = computed(() => {
  if (simulatorById(filterGame.value)?.sessionSource === 'local') return iracingFacets.value.cars.map(id => ({ id, name: id }))
  if (filterGame.value !== 'acc') return [...new Set(shownSessions.value.map(s => s.meta.car))].map(id => ({ id, name: id }))
  return ACC_CAR_OPTIONS
    .filter(car => filterCarCategory.value === 'all' || normalizeCatalogCategory(car.category) === filterCarCategory.value)
    .sort((a, b) => a.name.localeCompare(b.name))
})
const carAllLabel = computed(() => filterCarCategory.value === 'all'
  ? t('sessions.filters.allCars')
  : t('sessions.filters.allCarsOf', { category: filterCarCategory.value })
)

// Filtered sessions
const filteredSessions = computed(() => {
  return sessions.value.filter(session => {
    // Hide empty sessions (0 total laps)
    if (session.laps === 0) return false
    
    // Type filter
    if (filterType.value !== 'all' && session.type !== filterType.value) return false
    
    // Track filter
    if (!matchesFilterToken(filterTrack.value, [session.trackRaw, session.track])) return false

    // Car category filter
    if (filterCarCategory.value !== 'all' && session.carCategory !== filterCarCategory.value) return false
    
    // Car filter
    if (!matchesFilterToken(filterCar.value, [session.carRaw, session.car])) return false
    
    // Time range filter
    if (filterTimeRange.value !== 'all') {
      const sessionDateKey = session.date
      const todayKey = formatDateKey(new Date())
      const fromKey = getRangeStartKey(filterTimeRange.value)

      if (filterTimeRange.value === 'today' && sessionDateKey !== todayKey) return false
      if (fromKey && sessionDateKey < fromKey) return false
      if (sessionDateKey > todayKey) return false
    }
    
    return true
  })
})

// === PAGINATION ===
// Total filtered sessions count
const totalFilteredSessions = computed(() => {
  if (pagerState.value.totalItems !== null) {
    return pagerState.value.totalItems
  }
  return filteredSessions.value.length
})

// Total pages
const totalPages = computed(() => {
  if (pagerState.value.totalItems !== null) {
    return Math.max(1, Math.ceil(pagerState.value.totalItems / ITEMS_PER_PAGE))
  }
  return Math.max(1, pagerState.value.currentPage + (pagerState.value.hasNext ? 1 : 0))
})

// Group sessions by day (server page already loaded)
const paginatedSessionsByDay = computed(() => {
  const groups: Record<string, DisplaySession[]> = {}
  for (const session of filteredSessions.value) {
    if (!groups[session.date]) {
      groups[session.date] = []
    }
    groups[session.date]!.push(session)
  }
  
  return Object.entries(groups)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, sessions]) => ({ date, sessions }))
})

// Smooth page change animation
const sessionsRef = ref<HTMLElement | null>(null)
const isChangingPage = ref(false)

async function onPageChange(page: number) {
  isChangingPage.value = true
  await telemetryGateway.getSessionsPage(
    targetUserId.value || undefined,
    buildServerFilters(),
    page,
    ITEMS_PER_PAGE,
    false
  )
  currentPage.value = pagerState.value.currentPage
  // Reset fading state after data load - don't rely only on transitionend
  await nextTick()
  isChangingPage.value = false
}

// Get session type label
function getTypeLabel(type: SessionType): string {
  return t(`sessions.type.${type}`)
}

// Navigate to session detail via emit
function goToSession(id: string) {
  if (isTouch.value) {
    keepSessionList({
      owner: listOwner(), sessionId: id, earlier: earlier.value, page: pagerState.value.currentPage, serverFilters: listFilters ?? buildServerFilters(),
      filters: { type: filterType.value, track: filterTrack.value, category: filterCarCategory.value, car: filterCar.value, range: filterTimeRange.value },
      scrollTop: positionOf(sessionsRef.value)?.scrollTop ?? 0,
    })
  }
  emit('go-to-session', id)
}
</script>

<template>
  <LayoutPageContainer class="sessions-page racing-data">
    <GameContextTransition :game-id="consultedGame" :busy="isLoading">
    <h1 class="racing-sr-only">
      {{ t('sessions.title') }}
    </h1>
    <p
      v-if="!isOnline"
      class="sessions-notice"
      role="status"
    >
      {{ t('sessions.offline') }}
    </p>

    <section
      ref="filterBar" class="session-filters" :class="{ 'is-open': filtersOpen }"
      :aria-label="t('sessions.filters.aria')"
    >
      <RcSegmented v-model="filterType" id="session-filter-types" class="racing-filter-tabs"
        :options="typeOptions" :aria-label="t('sessions.filters.type')" />
      <RcButton compact class="filters-toggle" :aria-expanded="filtersOpen" aria-controls="session-filter-types session-filter-selects" @click="filtersOpen = !filtersOpen">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
        {{ t('sessions.filters.toggle') }}<span v-if="activeFilters" class="filters-toggle__count">{{ activeFilters }}</span>
      </RcButton>
      <SessionFuelKey v-if="['acc','evo'].includes(filterGame)" />
      <div id="session-filter-selects" class="racing-filter-selects" :class="{ 'is-open': filtersOpen }">
        <RcSelect
          v-model="filterTrack" compact
          :aria-label="t('sessions.filters.track')"
        >
          <option value="all">{{ t('sessions.filters.allTracks') }}</option>
          <option
            v-for="track in trackOptions"
            :key="track.id"
            :value="track.id"
          >
            {{ track.name }}
          </option>
        </RcSelect>
        <RcSelect
          v-model="filterCarCategory"
          :disabled="filterGame !== 'acc'" compact
          :aria-label="t('sessions.filters.category')"
        >
          <option value="all">{{ t('sessions.filters.allCategories') }}</option>
          <option
            v-for="category in CAR_CATEGORIES"
            :key="category"
            :value="category"
          >
            {{ category }}
          </option>
        </RcSelect>
        <RcSelect
          v-model="filterCar" compact width="car"
          :aria-label="t('sessions.filters.car')"
        >
          <option value="all">{{ carAllLabel }}</option>
          <option
            v-for="car in carOptions"
            :key="car.id"
            :value="car.id"
          >
            {{ car.name }}
          </option>
        </RcSelect>
        <RcSelect
          v-model="filterTimeRange" compact
          :aria-label="t('sessions.filters.period')"
        >
          <option value="all">{{ t('sessions.filters.anyTime') }}</option>
          <option value="today">{{ t('sessions.filters.today') }}</option>
          <option value="7d">{{ t('sessions.filters.last7') }}</option>
          <option value="30d">{{ t('sessions.filters.last30') }}</option>
        </RcSelect>
      </div>
      <RcButton compact v-if="activeFilters" class="filters-reset" @click="resetFilters">
        {{ t('sessions.filters.reset') }}
      </RcButton>
    </section>

    <UiScrollArea
      class="sessions-scroll"
      :label="t('sessions.listAria')"
    >
      <p
        v-if="pagerError"
        class="sessions-notice sessions-notice--error"
        role="alert"
      >
        {{ t('sessions.loadError') }}
        <button
          type="button"
          class="racing-text-action"
          :disabled="isLoading"
          @click="isTouch && earlier.length && pagerState.hasNext ? loadMore() : reloadFirstPage(true)"
        >
          {{ t('common.retry') }}
        </button>
      </p>
      <p
        v-if="isLoading && !paginatedSessionsByDay.length"
        class="sessions-status"
        role="status"
      >
        {{ t('sessions.loading') }}
      </p>
      <p
        v-else-if="!pagerError && !paginatedSessionsByDay.length"
        class="sessions-status"
        role="status"
      >
        {{ t('sessions.empty') }}
      </p>

      <div
        ref="sessionsRef"
        class="session-days"
        :aria-busy="(isLoading && !(isTouch && earlier.length)) || isChangingPage"
      >
        <RacingSessionList :groups="paginatedSessionsByDay" @go-to-session="goToSession" />
      </div>
      <div v-if="isTouch && paginatedSessionsByDay.length" ref="listEnd" class="sessions-more">
        <RcButton v-if="pagerState.hasNext" :disabled="isLoading" @click="loadMore">
          {{ isLoading ? t('sessions.loading') : t('sessions.loadMore') }}
        </RcButton>
        <span role="status">{{ t('sessions.shownOf', { shown: paginatedSessionsByDay.reduce((n, day) => n + day.sessions.length, 0), total: totalFilteredSessions }) }}</span>
      </div>
    </UiScrollArea>
    <UiPaginationControls
      v-if="!isTouch"
      v-model:current-page="currentPage"
      class="sessions-pagination"
      variant="racing"
      :disabled="isLoading || isChangingPage"
      :total-pages="totalPages"
      :total-items="totalFilteredSessions"
      :scroll-target="sessionsRef"
      :item-label="t('sessions.itemLabel')"
      @page-change="onPageChange"
    />
    </GameContextTransition>
  </LayoutPageContainer>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/racing-settings' as controls;
@use '@/assets/scss/phone' as phone;
.sessions-page { width: 100%; padding-top: var(--app-content-top-space); padding-bottom: 0; flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.sessions-page :deep(.game-context), .sessions-page :deep(.game-context__content) { flex: 1 1 0%; min-height: 0; }
// 01/11: the type switcher and the selects on one row (they wrap on a narrow window).
.session-filters { display: flex; flex-wrap: wrap; align-items: stretch; gap: 12px 16px; margin-bottom: 24px; flex: 0 0 auto; }
// 01/11: the selects as tall as the type switcher beside them.
.session-filters > .racing-filter-selects { align-items: stretch; select { height: auto; align-self: stretch; } }
// Tipo di sessione: switcher del tema con la selezione che scorre.
.racing-filter-tabs { margin-bottom: 0; }
.filters-toggle { display: none; }
@include phone.phone {
  .filters-toggle { display: inline-flex; align-items: center; gap: 6px; }
  .filters-toggle__count { display: inline-grid; place-items: center; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 0; background: var(--racing-accent); color: var(--rc-ink); font: 700 11px var(--font-primary); }
  .racing-filter-selects { display: none; flex: 1 1 100%; &.is-open { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; } select { width: 100%; min-height: 44px; } }
}
.sessions-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden;
  overscroll-behavior-y: contain; scrollbar-gutter: stable;
  padding: var(--app-scroll-fade-size) 0 12px; mask-image: var(--app-scroll-fade-mask); }
.sessions-pagination { flex: 0 0 auto; margin-top: 16px; padding-bottom: 24px; }
.session-days { scroll-margin-top: 24px; }
.session-days[aria-busy="true"] { opacity: .55; pointer-events: none; }
// PIP-823: end of the list on a phone.
.sessions-more { display: grid; justify-items: center; gap: 12px; padding: 24px 0 12px; color: var(--racing-data-muted); font-size: 12px; :deep(.rc-btn) { min-width: 200px; min-height: 44px; } }
.sessions-status { padding: 40px 0; color: var(--racing-data-muted); }
.sessions-notice { padding: 12px 0; color: var(--racing-qualify); font-size: var(--racing-data-text-size); }
.sessions-notice--error { color: #ff8999; }
@include phone.phone { .sessions-page { padding: var(--app-content-top-space) 16px 0; } }
// Phone: one disclosure for session type and the four detailed filters.
@include phone.phone {
  .session-filters { gap: 8px; margin-bottom: 8px; }
  .filters-toggle, .filters-reset { min-height: 44px; }
}
@include phone.touch { .sessions-scroll { margin-right: 0; scrollbar-gutter: auto; } }
// On its side a phone has room for all the filters on one line.
@include phone.phone-side {
  .sessions-page { padding-top: 8px; }
  .racing-filter-selects.is-open { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}
.sessions-page { @include controls.tokens; }
@include phone.phone {
  .session-filters .racing-filter-tabs { order: 2; flex: 1 1 100%; }
  .session-filters:not(.is-open) .racing-filter-tabs { display: none; }
  .session-filters .racing-filter-selects { order: 3; }
  .session-filters :deep(.fuel-key) { margin-left: auto; order: 1; }
  .session-filters :deep(.fuel-key-note) { order: 1; }
}
/* Keep offline status when the global local-profile banner is absent. */
:global(body:has(.local-profile-status [role=status]) .sessions-notice:not(.sessions-notice--error)) { display: none; }
</style>
