<script setup lang="ts">
// ============================================
// PilotiPage - paginated pilot directory for coaches and admins
// ============================================

import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue'
import { endFirebaseScenario, startFirebaseScenario } from '~/composables/useFirebaseTracker'
import { loadAdminActivityIndexes, summarizeAdminActivity, type ActivityIndex } from '~/repositories/adminActivityRepository'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { useI18n } from '~/i18n'
import { formatShortDate } from '~/utils/telemetryFormat'
import {
  PILOT_PAGE_SIZE,
  countPilotDirectory,
  loadPilotDirectoryPage,
  type PilotDirectoryItem
} from '~/repositories/pilotDirectoryRepository'

definePageMeta({
  layout: 'coach',
  middleware: ['coach-or-admin']
})

const { currentUser, isAdmin, userRole, isLoading: authLoading } = useFirebaseAuth()
const { t } = useI18n()

type Pilot = PilotDirectoryItem

const pilots = ref<Pilot[]>([])
const activityIndexes = ref(new Map<string, ActivityIndex | null>())
const activityNow = ref(Date.now())
let activityClock: ReturnType<typeof setInterval> | null = null
onMounted(() => { activityClock = setInterval(() => { activityNow.value = Date.now() }, 60_000) })
onBeforeUnmount(() => {
  if (activityClock) clearInterval(activityClock)
  if (searchDebounce) clearTimeout(searchDebounce)
})
function activityLabel(pilot: Pilot) {
  if (!isAdmin.value) return pilot.totalSessions == null ? '—' : String(pilot.totalSessions)
  const activity = summarizeAdminActivity(activityIndexes.value.get(pilot.uid) || null, activityNow.value)
  return activity.count === null ? '—' : `${activity.count}${activity.partial ? '+' : ''}`
}
function activityHint(pilot: Pilot) {
  if (!isAdmin.value) return t('coach.list.countHintCoach')
  const activity = summarizeAdminActivity(activityIndexes.value.get(pilot.uid) || null, activityNow.value)
  return activity.count === null ? t('coach.list.indexUnavailable')
    : t('coach.list.dataUpdated', { scope: activity.partial ? t('coach.list.partialCount') : t('coach.list.syncedLastWeek'), date: activity.updatedAt ? formatDate(activity.updatedAt) : t('coach.list.dateUnavailable') })
}
let fetchRevision = 0
const isLoading = ref(true)
const loadFailed = ref(false)
const searchQuery = ref('')
const totalItems = ref<number | null>(null)
const currentPage = ref(1)
const nextCursor = ref<any | null>(null)
const cursorStack = ref<any[]>([])
let searchDebounce: ReturnType<typeof setTimeout> | null = null

const pageRole = computed<'admin' | 'coach'>(() => isAdmin.value ? 'admin' : 'coach')
const hasPreviousPage = computed(() => currentPage.value > 1)
const hasNextPage = computed(() => !!nextCursor.value)
const visibleTotalLabel = computed(() => totalItems.value === null ? pilots.value.length : totalItems.value)

const fetchPilots = async (options: { reset?: boolean; direction?: 'next' | 'prev' } = {}) => {
  const revision = ++fetchRevision
  const viewerUid = currentUser.value?.uid
  loadFailed.value = false
  if (!currentUser.value) {
    isLoading.value = false
    return
  }
  if (options.reset) {
    currentPage.value = 1
    cursorStack.value = []
    nextCursor.value = null
  }

  const scenarioId = startFirebaseScenario(isAdmin.value ? 'admin.piloti.list' : 'coach.piloti.list', {
    userId: currentUser.value.uid,
    role: userRole.value,
    page: currentPage.value,
    pageSize: PILOT_PAGE_SIZE,
    search: searchQuery.value || null,
    reset: !!options.reset,
    direction: options.direction || 'current'
  })

  isLoading.value = true

  try {
    const cursor = cursorStack.value[currentPage.value - 2] || null
    const [page, count] = await Promise.all([
      loadPilotDirectoryPage({
        role: pageRole.value,
        currentUserId: currentUser.value.uid,
        pageSize: PILOT_PAGE_SIZE,
        cursor,
        searchTerm: searchQuery.value
      }),
      countPilotDirectory({
        role: pageRole.value,
        currentUserId: currentUser.value.uid,
        searchTerm: searchQuery.value
      })
    ])

    let indexes = new Map<string, ActivityIndex | null>()
    if (isAdmin.value && viewerUid) {
      try { indexes = await loadAdminActivityIndexes(viewerUid, page.pilots.map(pilot => pilot.uid)) }
      catch (error) { console.warn('[ADMIN] Activity index unavailable', error) }
    }
    if (revision !== fetchRevision || currentUser.value?.uid !== viewerUid) return
    activityIndexes.value = indexes
    activityNow.value = Date.now()
    pilots.value = page.pilots
    nextCursor.value = page.hasNext ? page.nextCursor : null
    totalItems.value = count
  } catch (e) {
    if (revision !== fetchRevision || currentUser.value?.uid !== viewerUid) return
    loadFailed.value = true
    console.error('Error fetching pilots:', e)
  } finally {
    if (revision === fetchRevision) isLoading.value = false
    endFirebaseScenario(scenarioId)
  }
}

function goNextPage() {
  if (!nextCursor.value || isLoading.value) return
  cursorStack.value[currentPage.value - 1] = nextCursor.value
  currentPage.value += 1
  fetchPilots({ direction: 'next' })
}

function goPreviousPage() {
  if (!hasPreviousPage.value || isLoading.value) return
  currentPage.value = Math.max(1, currentPage.value - 1)
  fetchPilots({ direction: 'prev' })
}

// Get display name (firstName + lastName, fallback to nickname)
function getDisplayName(pilot: Pilot): string {
  if (pilot.firstName && pilot.lastName) {
    return `${pilot.firstName} ${pilot.lastName}`
  }
  return pilot.nickname
}

// Get initials from first/last name or nickname
function getInitials(pilot: Pilot): string {
  if (pilot.firstName && pilot.lastName) {
    return `${pilot.firstName[0]}${pilot.lastName[0]}`.toUpperCase()
  }
  return pilot.nickname.slice(0, 2).toUpperCase()
}

function getVersionClass(pilot: Pilot): string {
  return pilot.clientUpdateState === 'pending' ? 'version-badge--outdated' : 'version-badge--reported'
}

function getFirebaseHealthLabel(status?: string): string {
  if (status === 'healthy') return t('coach.list.health.healthy')
  if (status === 'repairing') return t('coach.list.health.repairing')
  if (status === 'partial') return t('coach.list.health.partial')
  if (status === 'blocked') return t('coach.list.health.blocked')
  if (status === 'future_schema') return t('coach.list.health.future')
  return t('coach.list.health.unknown')
}

function getFirebaseHealthClass(status?: string): string {
  if (status === 'healthy') return 'firebase-health--healthy'
  if (status === 'repairing') return 'firebase-health--repairing'
  if (status === 'partial') return 'firebase-health--partial'
  if (status === 'blocked') return 'firebase-health--blocked'
  if (status === 'future_schema') return 'firebase-health--future'
  return 'firebase-health--unknown'
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return t('coach.list.noSessionReceived')
  const date = new Date(dateStr)
  if (!Number.isFinite(date.getTime())) return t('coach.list.dateInvalid')
  return formatShortDate(date)
}

watch(() => currentUser.value?.uid, () => {
  if (searchDebounce) clearTimeout(searchDebounce)
  pilots.value = []
  totalItems.value = null
  fetchPilots({ reset: true })
}, { immediate: true })

watch(searchQuery, () => {
  if (searchDebounce) clearTimeout(searchDebounce)
  searchDebounce = setTimeout(() => {
    fetchPilots({ reset: true })
  }, 300)
})
</script>

<template>
  <div class="piloti-page">
    <h1 class="page-title">{{ isAdmin ? t('coach.list.titleAdmin') : t('coach.list.titleCoach') }}</h1>
    
    <div class="page-header">
      <p v-if="currentUser && !loadFailed" class="page-subtitle">
        {{ visibleTotalLabel }} {{ isAdmin ? t('coach.list.countAdmin') : t('coach.list.countCoach') }}
        <span v-if="visibleTotalLabel > PILOT_PAGE_SIZE" class="page-subtitle__page">{{ t('coach.list.page', { page: currentPage }) }}</span>
      </p>
      
      <!-- Search Bar -->
      <div class="search-box">
        <svg class="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="8"/>
          <path d="M21 21l-4.35-4.35"/>
        </svg>
        <input 
          v-model="searchQuery"
          :aria-label="t('coach.list.search')"
          type="text" 
          :placeholder="t('coach.list.search')"
          class="search-input"
        />
      </div>
    </div>

    <p v-if="isAdmin" class="page-subtitle">
      {{ t('coach.list.adminLegend') }}
    </p>

    <!-- Loading State -->
    <div v-if="isLoading || authLoading" class="state-box">
      {{ t('coach.list.loading') }}
    </div>

    <div v-else-if="!currentUser" class="state-box" role="status">
      {{ t('coach.list.connect') }}
    </div>
    <div v-else-if="loadFailed" class="state-box" role="alert">
      <p>{{ t('coach.list.unavailable') }}</p>
      <button type="button" class="pilot-pagination__button" @click="fetchPilots()">{{ t('common.retry') }}</button>
    </div>
    <div v-else-if="pilots.length === 0" class="state-box state-box--empty">
      <p v-if="searchQuery">{{ t('coach.list.noResults', { query: searchQuery }) }}</p>
      <p v-else-if="isAdmin">{{ t('coach.list.noUsers') }}</p>
      <template v-else>
        <p>{{ t('coach.list.noPilots') }}</p>
        <small>{{ t('coach.list.assignment') }}</small>
      </template>
    </div>

    <!-- Pilots List -->
    <div v-else class="pilots-list">
      <div class="list-header" :class="{ 'list-header--admin': isAdmin }">
        <span class="lh-name">{{ t('coach.list.colPilot') }}</span>
        <span class="lh-nickname">{{ t('coach.list.colNickname') }}</span>
        <span class="lh-sessions">{{ isAdmin ? t('coach.list.colSessionsAdmin') : t('coach.list.colSessionsCoach') }}</span>
        <span class="lh-last">{{ t('coach.list.colLast') }}</span>
        <span v-if="isAdmin" class="lh-version" :title="t('coach.list.colVersionTitle')">{{ t('coach.list.colVersion') }}</span>
        <span class="lh-cta"></span>
      </div>
      
      <NuxtLink 
        v-for="pilot in pilots" 
        :key="pilot.uid"
        :to="`/piloti/${pilot.uid}`"
        class="list-row"
        :class="{ 'list-row--admin': isAdmin }"
      >
        <span class="lr-name">
          <span class="pilot-avatar">{{ getInitials(pilot) }}</span>
          <span>{{ getDisplayName(pilot) }}</span>
          <span v-if="isAdmin && pilot.role" class="role-badge" :class="`role-badge--${pilot.role}`">
            {{ pilot.role === 'coach' ? 'COACH' : 'PILOT' }}
          </span>
        </span>
        <span class="lr-nickname">{{ pilot.nickname }}</span>
        <span class="lr-sessions" :data-label="isAdmin ? t('coach.list.colSessionsAdmin') : t('coach.list.colSessionsCoach')" :title="activityHint(pilot)">{{ activityLabel(pilot) }}</span>
        <span class="lr-last" :data-label="t('coach.list.colLast')">{{ formatDate(pilot.lastSession) }}</span>
        <span v-if="isAdmin" class="lr-version">
          <span v-if="pilot.suiteVersion" class="version-badge" :class="getVersionClass(pilot)">v{{ pilot.suiteVersion }}</span>
          <span v-else class="version-badge version-badge--unknown">—</span>
          <small class="version-meta">
            {{ pilot.clientChannel || t('coach.list.unknownChannel') }} · {{ t('coach.list.versionReported', { date: pilot.suiteVersionUpdatedAt ? formatDate(pilot.suiteVersionUpdatedAt) : t('coach.list.noDate') }) }}
          </small>
          <small v-if="pilot.clientUpdateState === 'pending'" class="version-pending">{{ t('coach.list.updating') }}</small>
          <small
            class="firebase-health"
            :class="getFirebaseHealthClass(pilot.firebaseHealthStatus)"
            :title="pilot.firebaseHealthCode || t('coach.list.healthNotRun')"
          >
            {{ getFirebaseHealthLabel(pilot.firebaseHealthStatus) }} · {{ pilot.firebaseHealthCheckedAt ? formatDate(pilot.firebaseHealthCheckedAt) : t('coach.list.dateUnavailable') }}
          </small>
        </span>
        <span class="lr-cta">
          {{ t('coach.list.view') }}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 18l6-6-6-6"/>
          </svg>
        </span>
      </NuxtLink>

      <div class="pilot-pagination">
        <button class="pilot-pagination__button" :disabled="!hasPreviousPage || isLoading" @click="goPreviousPage">
          {{ t('coach.list.prev') }}
        </button>
        <span class="pilot-pagination__status">{{ t('coach.list.pageOf', { page: currentPage }) }}</span>
        <button class="pilot-pagination__button" :disabled="!hasNextPage || isLoading" @click="goNextPage">
          {{ t('coach.list.next') }}
        </button>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/variables' as *;

.page-title {
  font-family: var(--rc-font-display);
  font-size: 24px;
  font-weight: 700;
  color: #fff;
  margin-bottom: 8px;
  letter-spacing: 1px;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 24px;
  flex-wrap: wrap;
  gap: 16px;
}

.page-subtitle {
  font-family: $font-primary;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.5);

  &__page {
    margin-left: 8px;
    color: rgba(255, 255, 255, 0.35);
  }
}

// === SEARCH BOX ===
.search-box {
  position: relative;
  width: 280px;
}

.search-icon {
  position: absolute;
  left: 14px;
  top: 50%;
  transform: translateY(-50%);
  width: 18px;
  height: 18px;
  color: rgba(255, 255, 255, 0.4);
  pointer-events: none;
}

.search-input {
  width: 100%;
  padding: 12px 16px 12px 44px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 0;
  color: #fff;
  font-family: $font-primary;
  font-size: 14px;
  transition: all 0.2s ease;

  &::placeholder {
    color: rgba(255, 255, 255, 0.4);
  }

  &:focus {
    outline: none;
    border-color: rgba(#fff, 0.5);
    background: rgba(255, 255, 255, 0.08);
  }
}

// === LIST ===
.pilots-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pilot-pagination {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 12px;
  margin-top: 18px;
}

.pilot-pagination__status {
  font-family: $font-primary;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.5);
}

.pilot-pagination__button {
  padding: 9px 14px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 0;
  color: rgba(255, 255, 255, 0.75);
  font-family: $font-primary;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover:not(:disabled) {
    border-color: rgba(#fff, 0.4);
    color: #fff;
  }

  &:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
}

.list-header {
  display: grid;
  grid-template-columns: 1.2fr 1fr 100px 140px 120px;
  align-items: center;
  padding: 12px 16px;
  background: rgba(255, 255, 255, 0.04);
  border-radius: 0;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: rgba(255, 255, 255, 0.5);
  margin-bottom: 4px;
}

.lh-sessions, .lh-last, .lh-version { text-align: center; }

.list-header--admin {
  grid-template-columns: 1.2fr 1fr 100px 140px 160px 120px;
}

.list-row {
  display: grid;
  grid-template-columns: 1.2fr 1fr 100px 140px 120px;
  align-items: center;
  padding: 14px 16px;
  background: #121218;
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 0;
  cursor: pointer;
  text-decoration: none;
  transition: all 0.2s ease;

  &:hover {
    border-color: rgba(#fff, 0.4);
    background: var(--rc-surface-2);

    .lr-cta {
      background: rgba(#fff, 0.15);
      border-color: rgba(#fff, 0.3);
      color: #fff;
      
      svg { transform: translateX(2px); }
    }
  }
}

.lr-name {
  font-family: $font-primary;
  font-size: 14px;
  font-weight: 600;
  color: #fff;
  display: flex;
  align-items: center;
  gap: 12px;
}

.pilot-avatar {
  width: 36px;
  height: 36px;
  border-radius: 0;
  background: var(--rc-red);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  flex-shrink: 0;
}

.lr-nickname {
  font-family: $font-primary;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.5);
}

// Role badge for admin view
.role-badge {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 0;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  
  &--pilot {
    background: rgba(#fff, 0.15);
    color: #fff;
  }
  
  &--coach {
    border: 1px solid var(--rc-section-line);
    color: var(--rc-ink);
  }
}

.lr-sessions {
  font-family: $font-primary;
  font-size: 14px;
  font-weight: 600;
  color: var(--rc-telemetry);
  text-align: center;
}

.lr-last {
  font-family: $font-primary;
  font-size: 13px;
  color: rgba(255, 255, 255, 0.6);
  text-align: center;
}

.list-row--admin {
  grid-template-columns: 1.2fr 1fr 100px 140px 160px 120px;
}

.lr-version {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  text-align: center;
}

.version-meta,
.version-pending {
  font-family: $font-primary;
  font-size: 11px;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.45);
}

.version-pending {
  color: var(--rc-attention);
}

.firebase-health {
  font-family: $font-primary;
  font-size: 11px;
  line-height: 1.2;

  &--healthy {
    color: var(--rc-success-text);
  }

  &--repairing,
  &--partial {
    color: var(--rc-attention);
  }

  &--blocked {
    color: var(--rc-danger-text);
  }

  &--future {
    color: var(--rc-attention);
  }

  &--unknown {
    color: rgba(255, 255, 255, 0.55);
  }
}

.version-badge {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 0;
  letter-spacing: 0.3px;

  &--reported {
    background: rgba(255, 255, 255, 0.08);
    color: rgba(255, 255, 255, 0.85);
  }

  &--outdated {
    background: color-mix(in srgb, var(--rc-attention) 12%, transparent);
    color: var(--rc-attention);
  }

  &--unknown {
    color: rgba(255, 255, 255, 0.3);
  }
}

.lr-cta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-family: $font-primary;
  font-size: 11px;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.6);
  padding: 6px 14px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 0;
  transition: all 0.15s ease;

  svg {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    transition: transform 0.15s ease;
  }
}

.state-box {
  padding: 40px 18px;
  line-height: 1.5;
  button { margin-top: 12px; }
  &[role] { color: var(--rc-ink-muted); }
  text-align: center;
  color: rgba(255, 255, 255, 0.5);
  background: rgba(255, 255, 255, 0.02);
  border: 1px solid rgba(255, 255, 255, 0.06);
  border-radius: 0;

  &--empty {
    p {
      font-size: 18px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.7);
      margin-bottom: 8px;
    }

    small {
      display: block;
      font-size: 13px;
      color: rgba(255, 255, 255, 0.4);
      max-width: 500px;
      margin: 0 auto;
      line-height: 1.5;
    }

    code {
      background: rgba(255, 255, 255, 0.1);
      padding: 2px 6px;
      border-radius: 0;
      font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
    }
  }
}

@media (max-width: 900px) {
  .list-header, .list-row {
    grid-template-columns: 1fr 100px 100px 100px;
  }
  
  .lh-nickname, .lr-nickname {
    display: none;
  }

  .search-box {
    width: 100%;
  }
}


.lr-name, .lr-name > span, .lr-version, .lr-nickname { min-width: 0; overflow-wrap: anywhere; }
.list-row:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -2px; }
@media (max-width: 600px) {
  .list-header { display: none; }
  .list-row, .list-row--admin {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 10px;
    padding: 14px;
  }
  .lr-name { grid-column: 1 / -1; gap: 8px; }
  .lr-sessions, .lr-last { text-align: left; grid-column: 1 / -1; }
  .lr-sessions::before, .lr-last::before { content: attr(data-label) ' '; color: var(--rc-ink-eyebrow); }
  .lr-version { align-items: flex-start; text-align: left; }
  .lr-cta { grid-column: 2; justify-self: end; }
  .pilot-pagination { flex-wrap: wrap; }
}

/* PIP-588: admin rows have one cell more (version): keep "Visualizza" on the same line.
   Placed after the generic rules so the admin grids win at the same specificity. */
@media (max-width: 900px) and (min-width: 601px) {
  .list-header--admin, .list-row--admin {
    grid-template-columns: minmax(0, 1fr) 72px 100px 140px 96px;
  }
}
</style>
