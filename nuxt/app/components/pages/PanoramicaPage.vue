<script setup lang="ts">
import { useTouchLayout } from '~/composables/usePhoneLayout'
// ============================================
// PanoramicaPage - latest drive and racing overview
// ============================================

import type { FullSession } from '~/types/telemetry'
import { overviewDrive } from '~/services/projections/overviewDrive'
import OverviewTools from '~/components/overview/OverviewTools.vue'
import RcButton from '~/components/ui/RcButton.vue'
import GameContextTransition from '~/components/layout/GameContextTransition.vue'
import GameLogo from '~/components/layout/GameLogo.vue'
import { getCarCategory } from '~/utils/telemetryFormat'
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useTelemetryGateway } from '~/composables/useTelemetryGateway'
import { usePilotContext, useTargetUserId } from '~/composables/usePilotContext'
import { useOverviewProjection } from '~/composables/useOverviewProjection'
import { useGameContext } from '~/composables/useGameContext'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { OVERVIEW_CAR_SIZES } from '~/utils/responsiveImage'
import { getOverviewCarImage } from '~/utils/overviewCarImage'
import { overviewEntryKey } from '~/services/auth/overviewEntryPreparation'
import { rememberPage } from '~/services/ui/pagePreparation'
import { noteFeatureUse } from '~/services/usage/featureUseNote'
import { pickLastSessionTarget } from '~/services/projections/overviewLastSession'
import type { OverviewProjection } from '~/types/overviewProjections'
import type { RaceCalendarEvent } from '~/repositories/raceCalendarRepository'
import { useI18n, type TranslationKey } from '~/i18n'
import { parseTelemetryDate } from '~/utils/telemetryFormat'
import { simulatorById } from '~/simulators/registry'
import { localGameOverview } from '~/services/projections/localGameOverview'

// PIP-555: `pending` = prepared before the cloud with nothing to show; the page stays
// "in caricamento" and loads at the cloud-ready event.
const props = defineProps<{ prepared?: { uid: string; projection: OverviewProjection | null; events: RaceCalendarEvent[]; pending?: boolean; stale?: boolean } }>()

const { t, locale, intlLocale } = useI18n()
const pilotContext = usePilotContext()
const targetUserId = useTargetUserId()
const { consultedGame } = useGameContext()
const { cloudSessionReady } = useFirebaseAuth()
// The legacy projection is ACC-only; common requests carry their explicit game.
const telemetryGateway = useTelemetryGateway('acc')
const entry = inject(overviewEntryKey, null)
const preparedForThisOwner = consultedGame.value === 'acc' && props.prepared?.uid === targetUserId.value
const overview = useOverviewProjection(uid => {
  // PIP-797: a game whose sessions live on this PC builds its overview from them (same shape as EVO's).
  const game = simulatorById(consultedGame.value)
  // Own data only: a coach looking at a pilot never sees this PC's sessions as the pilot's (Astra 13/12).
  if (game?.sessionSource === 'local') return pilotContext.value ? localGameOverview(game, null) : localGameOverview(game)
  if (consultedGame.value !== 'acc') return telemetryGateway.getCommonOverviewProjection(uid, consultedGame.value)
  return entry?.value?.takeProjection(uid) || telemetryGateway.getOverviewProjection(uid)
}, preparedForThisOwner && !props.prepared?.pending ? props.prepared : undefined)
// Whether what is on screen was computed with the cloud: a cloud-ready event then changes nothing.
let loadedWithCloud = preparedForThisOwner && !props.prepared?.pending && cloudSessionReady.value
const { projection: overviewProjection, status: overviewStatus } = overview
// 06/11: what is on screen is remembered for an instant next visit (pages/panoramica.vue); entered with the last visit's
// projection (`stale`), the page reloads it through its own load, which keeps the content and drops late answers.
watch(overviewProjection, (projection) => {
  if (projection && consultedGame.value === 'acc' && targetUserId.value)
    rememberPage(`panoramica:${targetUserId.value}`, { uid: targetUserId.value, projection, events: props.prepared?.events ?? [], pending: false })
})
onMounted(async () => {
  if (!props.prepared?.stale || !preparedForThisOwner) return
  const before = props.prepared.projection?.lastSession?.id ?? ''
  await loadOverview()
  const after = overviewProjection.value?.lastSession?.id ?? ''
  // PIP-737 spy: the reload behind replaced the remembered page (changed) and never with an older session (KO).
  noteFeatureUse({ event: 'overview.remembered', changed: after !== before ? 1 : 0, older: before && after && after.slice(0, 19) < before.slice(0, 19) ? 1 : 0 })
})
const calendarBusy = ref(false)
const isOverviewPlaceholder = computed(() => !overviewProjection.value && overviewStatus.value !== 'empty')
const emptyActivityTotals = {
  practice: { minutes: 0, sessions: 0 },
  qualify: { minutes: 0, sessions: 0 },
  race: { minutes: 0, sessions: 0 }
}


async function loadOverview() {
  loadedWithCloud = cloudSessionReady.value
  await overview.load(targetUserId.value)
}


function handleCacheInvalidated(event: Event) {
  const detail = (event as CustomEvent<{ uid?: string | null; scope?: string }>).detail || {}
  if (!targetUserId.value) return
  if (detail.uid && detail.uid !== targetUserId.value) return
  // PIP-555: the cloud arrived after the entry: reload only what was computed without it.
  if (detail.scope === 'cloud-ready' && loadedWithCloud) return

  void loadOverview()

}

let initial = true
watch(
  () => [targetUserId.value, consultedGame.value],
  async () => {
    if (initial && consultedGame.value === 'acc' && props.prepared?.uid === targetUserId.value) {
      initial = false
      return
    }
    initial = false
    overviewProjection.value = null
    await loadOverview()
  },
  { immediate: true, flush: 'sync' }
)

// PIP-555: the cloud may become ready before this page listens to the cloud-ready event
// (dashboard entry and page preparation take a couple of seconds): follow the state itself.
watch(cloudSessionReady, (ready) => {
  if (ready && !loadedWithCloud && targetUserId.value) void loadOverview()
}, { immediate: true })

onMounted(() => {
  window.addEventListener('acc:telemetry-cache-invalidated', handleCacheInvalidated)
})

onBeforeUnmount(() => {
  overview.dispose()
  window.removeEventListener('acc:telemetry-cache-invalidated', handleCacheInvalidated)
})

// PIP-797 (owner 13/12): ACC shows hours; every other game the number of sessions per day.
const countSessions = computed(() => consultedGame.value !== 'acc')
const activityData = computed(() => (countSessions.value ? overviewProjection.value?.activitySessions7d : null) ?? overviewProjection.value?.activity7d ?? [])
// The "Dettaglio pista" button only for a game that has the Piste pages (not iRacing).
const hasTrackPages = computed(() => simulatorById(consultedGame.value)?.sections.includes('piste') ?? true)
const activityTotals = computed(() => overviewProjection.value?.activityTotals || emptyActivityTotals)

const lastCarImage = computed(() => getOverviewCarImage(overviewProjection.value?.lastCar.rawName, consultedGame.value))

// PIP-665: the projection is cached with Italian placeholders and dates: Italian shows them as stored,
// other languages rebuild them at display time from the raw values (the cache is never rewritten).
const STORED_NO_CAR = ['Nessuna auto', 'NESSUNA AUTO']
const lastCarName = computed(() => {
  const stored = overviewProjection.value?.lastCar.displayName
  if (!stored || (locale.value !== 'it' && STORED_NO_CAR.includes(stored))) return t('overview.noCar')
  return stored
})
const lastCarDate = computed(() => {
  const stored = overviewProjection.value?.lastCar.lastUsedDate
  if (!stored || stored === 'Nessuna sessione registrata') return t('overview.noSession')
  const raw = overviewProjection.value?.lastSession?.date
  const date = locale.value === 'it' || !raw ? null : parseTelemetryDate(raw)
  return date ? date.toLocaleDateString(intlLocale.value, { day: 'numeric', month: 'short', year: 'numeric' }) : stored
})
const lastTrack = computed(() => overviewProjection.value?.lastTrack || null)
const lastTrackName = computed(() => lastTrack.value?.name || t('overview.nextTrack'))
const lastSession = computed(() => overviewProjection.value?.lastSession || null)
// Avoid showing setup instructions to the coach or while data is still loading.
const driveDetail = shallowRef<FullSession | null>(null)
const driveSession = computed(() => consultedGame.value === 'acc' ? lastSession.value : null)
watch([driveSession, targetUserId, pilotContext, cloudSessionReady], async ([session, uid, pilot], previous, cleanup) => {
  const [last, owner, context] = previous
  if (!session || session.id !== last?.id || uid !== owner || pilot !== context || session.laps !== last?.laps)
    driveDetail.value = null
  if (!session?.id || !uid) return
  let active = true
  cleanup(() => { active = false })
  try {
    const detail = await telemetryGateway.getSessionDetail(session.id, uid, {
      isCoachAccess: !!pilot, warmupSessions: false,
    })
    if (!active || !detail?.session_info || (detail.ownerId && detail.ownerId !== uid)
      || (detail.game_id && detail.game_id !== 'acc')) return
    driveDetail.value = detail
  } catch {
    // The projected times remain usable offline.
  }
}, { immediate: true })
const drive = computed(() => driveSession.value ? overviewDrive(driveSession.value, driveDetail.value) : null)
function lapCount(count: number) {
  return t(count === 1 ? 'overview.drive.one' : 'overview.drive.many', { count })
}
const lapNote = computed(() => {
  const { lap, fuel } = drive.value ?? {}
  return [lap && lap > 0 ? t('overview.drive.lap', { lap }) : null,
    fuel && fuel > 0 && Number.isFinite(fuel) ? Math.round(fuel) + ' L' : null].filter(Boolean).join(' · ')
})
const paceNote = computed(() => {
  const data = drive.value
  if (data?.kind === 'qualify') return data.second ? t('overview.drive.sectors') : ''
  if (data?.isAverage) return t('overview.drive.whole')
  if (!data?.sample) return ''
  if (data.sample.fuel == null || data.sample.fuel <= 0) return lapCount(data.sample.sampleLapCount)
  return lapCount(data.sample.sampleLapCount) + ' · ' + t('overview.drive.start', { fuel: Math.round(data.sample.fuel) })
})

const firstVisit = computed(() => !pilotContext.value && !lastSession.value && !lastTrack.value
  && (overviewStatus.value === 'empty' || overviewStatus.value === 'ready'))
// Column labels are stored in Italian in the cached projection: shown through their key.
const COLUMN_KEYS: Record<string, TranslationKey> = { Qualifica: 'overview.columns.qualify', Gara: 'overview.columns.race', 'Media gara': 'overview.columns.avgRace', 'Giro migliore': 'overview.columns.bestLap' }
const columnLabel = (label: string) => COLUMN_KEYS[label] ? t(COLUMN_KEYS[label]) : label
const performanceColumns = computed(() => overviewProjection.value?.performanceColumns ?? [
  { label: 'Qualifica', best: lastTrack.value?.bestQualy, grip: lastTrack.value?.bestQualyGrip, session: lastSession.value?.bestQualy },
  { label: 'Gara', best: lastTrack.value?.bestRace, grip: lastTrack.value?.bestRaceGrip, session: lastSession.value?.bestRace },
  { label: 'Media gara', best: lastTrack.value?.bestAvgRace, grip: lastTrack.value?.bestAvgRaceGrip, session: lastSession.value?.bestAvgRace },
])
// PIP-829: the last session first, then the history; only times that exist, each still under its own column.
const performanceRows = computed(() => {
  // The projection already writes a missing time as dashes.
  const known = (time?: string | null) => (time && !time.startsWith('--') ? time : null)
  const columns = performanceColumns.value.map(c => ({ ...c, session: known(c.session), best: known(c.best) })).filter(c => c.session || c.best)
  const history = consultedGame.value === 'acc'
    ? t('overview.historyCategory', { category: getCarCategory(overviewProjection.value?.lastCar.rawName || '') }) : t('overview.historyCar')
  return [
    { id: 'latest', label: t('overview.latest'), cells: columns.map(c => ({ label: c.label, time: c.session, grip: undefined })) },
    { id: 'history', label: history, cells: columns.map(c => ({ label: c.label, time: c.best, grip: c.grip })) },
  ].filter(row => row.cells.some(cell => cell.time))
})
const emit = defineEmits<{
  'go-to-track': [trackId: string]
  'go-to-session': [sessionId: string]
  'go-to-stats': []
}>()
const router = useRouter()
function goToTrack() {
  if (!lastTrack.value?.id) return
  if (pilotContext.value) emit('go-to-track', lastTrack.value.id)
  else router.push(`/piste/${encodeURIComponent(lastTrack.value.id)}`)
}
// PIP-767: own data in the program: the destination is decided at the click, not when the page was
// built (Marik 12/11: page open at 08:48, 9 laps driven, the click at 09:05 opened yesterday's race).
const checksLocalSessions = computed(() => !pilotContext.value && typeof window !== 'undefined' && !!(window as Window & { electronAPI?: unknown }).electronAPI)
let sessionClick = 0
let unmounted = false
onBeforeUnmount(() => { unmounted = true })
const openingSession = ref(false)
async function goToSession() {
  if (pilotContext.value) {
    if (lastSession.value?.id) emit('go-to-session', lastSession.value.id)
    return
  }
  if (openingSession.value) return
  openingSession.value = true
  const click = ++sessionClick
  const owner = targetUserId.value
  const game = consultedGame.value
  const shown = lastSession.value?.id ? { id: lastSession.value.id, date: lastSession.value.date } : null
  try {
    const found = checksLocalSessions.value
      ? await telemetryGateway.findNewestOwnSession(owner, game)
      : { local: null, newestStart: null, checked: false }
    // A late answer for another owner, game or page is dropped.
    if (unmounted || click !== sessionClick || owner !== targetUserId.value || game !== consultedGame.value) return
    const target = pickLastSessionTarget(shown, found.local)
    if (checksLocalSessions.value) {
      // KO measured against the program's own lap counters, not against the choice just made.
      const newest = found.newestStart ? parseTelemetryDate(found.newestStart)?.getTime() : undefined
      const opened = target?.date ? parseTelemetryDate(target.date)?.getTime() : undefined
      const behind = newest !== undefined && Number.isFinite(newest) && (opened === undefined || !Number.isFinite(opened) || newest > opened)
      noteFeatureUse({ event: 'overview.last_session', newer: target && target.id !== shown?.id ? 1 : 0, behind: behind ? 1 : 0, fallback: found.checked ? 0 : 1 })
    }
    if (target?.id) await router.push(`/sessioni/${encodeURIComponent(target.id)}`)
    else await router.push('/sessioni')
  } finally {
    openingSession.value = false
  }
}
// PIP-619: the coach stays inside the pilot page (explicit pilot context), the pilot gets the route.
function goToStats() {
  if (pilotContext.value) emit('go-to-stats')
  else router.push('/statistiche')
}
const touchLayout = useTouchLayout()
</script>

<template>
  <LayoutPageContainer>
    <OverviewTools v-if="!pilotContext && !touchLayout" :show-guide="consultedGame === 'acc'" />
    <GameContextTransition :game-id="consultedGame" :busy="overviewStatus === 'pending' || calendarBusy">
    <p v-if="overviewStatus === 'error'" class="overview-error" role="status">
      {{ t('overview.dataUnavailable') }} <button type="button" @click="loadOverview">{{ t('common.retry') }}</button>
    </p>
    <div class="racing-overview" :aria-busy="overviewStatus === 'pending'">
      <section class="last-drive racing-panel" :class="{ 'last-drive--acc': !!drive, 'overview-placeholder': isOverviewPlaceholder }" :inert="isOverviewPlaceholder" :aria-label="t('overview.lastDriveAria')">
        <div class="last-drive__hero">
          <UiResponsiveImage :src="lastCarImage" :alt="lastCarName" :sizes="OVERVIEW_CAR_SIZES" loading="eager" fetchpriority="high" class="last-drive__image" />
          <div v-if="drive" class="drive-tag">
            <span v-if="drive.kind" :class="drive.kind">{{ t(drive.kind === 'practice' ? 'overview.drive.practice' : drive.kind === 'race' ? 'overview.columns.race' : 'overview.columns.qualify') }}</span>
            <span v-if="drive.laps && drive.laps > 0">{{ lapCount(drive.laps) }}</span>
          </div>
          <div class="last-drive__game"><GameLogo :game-id="consultedGame" /></div>
          <div class="last-drive__identity">
            <h1>{{ firstVisit ? t('overview.firstLap') : lastTrackName }}</h1>
            <h2 v-if="!firstVisit">{{ lastCarName }}</h2>
            <div v-if="drive" class="drive-weather">
              <span v-if="drive.weather">
                <svg v-if="drive.weather === 'dry'" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 0v4m0 16v4M0 12h4m16 0h4M3 3l3 3m12 12 3 3M3 21l3-3M18 6l3-3"/></svg>
                <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15a4 4 0 0 1 0-8 7 7 0 0 1 13 1 4 4 0 0 1 1 8M9 14l-2 6m6-6-2 8m6-8-2 6"/></svg>
                {{ t(drive.weather === 'dry' ? 'overview.drive.dry' : 'overview.drive.wet') }}
              </span>
              <span v-if="drive.road !== null">{{ t('overview.drive.track') }} {{ drive.road }} °C</span>
              <span v-if="drive.air !== null">{{ t('overview.drive.air') }} {{ drive.air }} °C</span>
            </div>
            <p v-else-if="!firstVisit">{{ lastCarDate }}</p>
          </div>
        </div>
        <div class="last-drive__results">
          <div v-if="firstVisit" class="first-lap">
            <p>{{ t(checksLocalSessions ? 'overview.firstLapDesktop' : 'overview.firstLapWeb') }}</p>
            <RcButton v-if="consultedGame === 'acc'" to="/spotter">{{ t('overview.guide.spotter') }}</RcButton>
          </div>
          <div v-else-if="drive" class="drive-times">
            <div>
              <h3><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="14" r="8"/><path d="M9 2h6m-3 8v4l3 2m3-8 2-2"/></svg>{{ t('overview.columns.bestLap') }}</h3>
              <strong>{{ drive.fastest || '—' }}</strong>
              <span>{{ lapNote }}</span>
            </div>
            <div :class="{ ideal: drive.kind === 'qualify' }">
              <h3><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 13h6l3-10 5 18 3-10 2 2h3"/></svg>{{ t(drive.kind === 'qualify' ? 'overview.drive.ideal' : drive.isAverage ? 'sessionDetail.summary.pace' : 'overview.drive.pace') }}</h3>
              <strong>{{ drive.second || '—' }}</strong>
              <span>{{ paceNote }}</span>
            </div>
          </div>
          <table v-else-if="performanceRows.length" class="performance-table" :aria-label="t('overview.performanceAria')">
            <thead>
              <tr>
                <td />
                <th v-for="cell in performanceRows[0]?.cells" :key="cell.label" scope="col">{{ columnLabel(cell.label) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in performanceRows" :key="row.id" class="performance-row">
                <th scope="row">{{ row.label }}</th>
                <td v-for="cell in row.cells" :key="cell.label">
                  <div v-if="cell.time" class="performance-time">
                    <strong>{{ cell.time }}</strong>
                    <abbr v-if="cell.grip" class="grip-badge" :title="cell.grip">{{ cell.grip.slice(0, 3).toUpperCase() }}</abbr>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div v-if="!firstVisit || checksLocalSessions" class="last-drive__actions">
            <RcButton v-if="hasTrackPages && !firstVisit" :compact="!!drive" arrow :disabled="!lastTrack" @click="goToTrack">{{ t('overview.trackDetail') }}</RcButton>
            <RcButton variant="primary" :compact="!!drive" arrow :disabled="(!lastSession?.id && !checksLocalSessions) || openingSession" @click="goToSession">{{ t(drive ? 'overview.drive.analyse' : 'overview.lastSession') }}</RcButton>
          </div>
        </div>
        <span v-if="isOverviewPlaceholder" class="overview-loading-label" role="status">{{ t('common.loadingData') }}</span>
      </section>

      <aside class="racing-overview__side">
        <OverviewUpcomingRacesCard :session-car="overviewProjection?.lastCar.rawName || lastCarName" :board-track="!pilotContext && consultedGame === 'acc' ? lastTrack?.id || 'monza' : undefined" :user-id="targetUserId" :game-id="consultedGame" @loading="calendarBusy = $event" :initial-events="prepared?.events" :initial-user-id="prepared?.uid" racing />
        <OverviewTools v-if="!pilotContext && touchLayout" :show-guide="consultedGame === 'acc'" />
        <CardsActivityCard class="overview-activity" :data="activityData" :practice-total="activityTotals.practice" :qualify-total="activityTotals.qualify" :race-total="activityTotals.race" :other-total="overviewProjection?.otherActivity" racing :aria-busy="isOverviewPlaceholder" :stats-link="consultedGame === 'acc'" :count-sessions="countSessions" @open-stats="goToStats" />
      </aside>
    </div>
    </GameContextTransition>
  </LayoutPageContainer>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-settings' as controls;
@use '@/assets/scss/phone';
.racing-overview { display: grid; grid-template-columns: minmax(0, 1.42fr) minmax(0, 1fr); gap: 16px; color: #f5f5f5; }
.racing-panel { border: 1px solid var(--rc-section-line); background: transparent; min-width: 0; }
.last-drive { display: flex; flex-direction: column; position: relative; }
// The image fades onto black, not onto the animated background behind the card.
.last-drive__hero { position: relative; isolation: isolate; background: #020202; flex: 1; min-height: 340px; }
.last-drive__image { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center; mask-image: linear-gradient(#000 55%, #000b 74%, transparent 100%); }
.last-drive__hero::after { content: ''; position: absolute; top: 0; right: 0; width: 320px; max-width: 80%; height: 210px; pointer-events: none; clip-path: polygon(0 0, 100% 0, 100% 100%); background: linear-gradient(to bottom left, #000b, #0007 24%, #0003 40%, transparent 50%); }
.last-drive__game { position: absolute; top: 12px; right: 12px; width: clamp(120px, 13vw, 180px); padding: 14px 16px; z-index: 1; }
.last-drive__identity { position: absolute; bottom: 20px; left: 24px; right: 24px; text-shadow: 0 2px 12px #000; }
.last-drive__identity h1, .last-drive__identity h2 { margin: 0; font-family: 'Racer Display', sans-serif; font-style: italic; font-weight: 700; text-transform: uppercase; line-height: 1.13; }
.last-drive__identity h1 { font-size: clamp(28px, 3vw, 48px); letter-spacing: -.025em; }
.last-drive__identity h2 { font-size: clamp(20px, 2vw, 31px); margin-top: 3px; }
.last-drive__identity p { margin: 8px 0 0; font-size: 13px; text-transform: uppercase; letter-spacing: 2px; }
.last-drive__results { padding: 0 22px 18px; }
// One shared set of headings keeps missing times in their own column.
.performance-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  background: transparent;
  tr { background: var(--rc-rule-x) bottom / 100% 1px no-repeat; }
  th, td { padding: 10px 0; text-align: center; vertical-align: baseline; }
  th {
    font: 600 clamp(10px, 3vw, 12px)/1.3 var(--rc-font-body);
    color: var(--rc-ink-label);
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }
  th[scope='row'] { color: var(--rc-ink); text-align: left; }
  thead td { width: clamp(58px, 22%, 134px); }
  strong {
    font: italic 700 clamp(18px, 1.6vw, 25px)/1.2 var(--rc-font-display);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
}
.grip-badge { display: inline-block; font-size: 10px; color: var(--rc-ink-label); margin-left: 6px; text-decoration: none; }
.last-drive__actions { display: flex; justify-content: center; gap: 24px; padding-top: 18px; }
.last-drive__actions button { flex: 0 1 auto; min-width: 150px; }
// 07/11 (user): the 1fr/2fr split of 06/11 made the column three times the calendar, so with two races the standard
// window scrolled. Prossima gara now takes the spare height (never under its content) and Attività keeps its own
// size: the bars follow the window height between their minimum and 280 px, so they fit a normal window and do not
// grow into towers on a large screen.
.racing-overview__side { display: grid; grid-template-rows: 1fr auto; gap: 12px; min-width: 0; }
.racing-overview__side :deep(.activity-card--racing) { min-height: 0; }
.racing-overview__side :deep(.activity-card--racing .chart-area) {
  flex: none; width: 100%;
  height: clamp(var(--overview-chart-min-height, 165px), calc(var(--dashboard-viewport-height, 100dvh) - var(--overview-reserved-height, 640px)), 280px);
}
.first-lap {
  p { color: var(--rc-ink-soft); line-height: 1.5; max-width: 57ch; margin: 8px 0 16px; }
  a { text-decoration: none; }
}
.overview-error { color: #ffafba; padding: 12px; }
.overview-error button { color: var(--rc-ink); background: transparent; border: 1px solid var(--rc-ink-eyebrow); padding: 6px 12px; }
.overview-placeholder > :not(.overview-loading-label) { visibility: hidden; }
.overview-placeholder::after { content: ''; position: absolute; inset: 16px; background: var(--rc-surface-1); animation: loading-pulse 1.5s ease-in-out infinite alternate; }
.overview-loading-label { position: absolute; left: 24px; top: 24px; color: var(--rc-ink-label); }
@keyframes loading-pulse { to { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { .overview-placeholder::after { animation: none; } }
@media (min-width: 1500px) { .last-drive__hero { min-height: 440px; } }
// Reserve the calendar, toolbar and controls before sizing the bars. The race
// card switches to its compact layout at 900px (upcoming-races-card-racing).
@media (min-width: 1051px) and (min-height: 901px) {
  .racing-overview { --overview-reserved-height: 732px; }
}
@media (min-width: 1051px) and (max-height: 900px) {
  .racing-overview { --overview-reserved-height: 684px; --overview-race-min-height: 154px; --overview-chart-min-height: 140px; --overview-chart-title-gap: 18px; }
  .last-drive__hero { min-height: 300px; }
}
@media (max-width: 1050px) { .racing-overview { grid-template-columns: 1.2fr 1fr; gap: 12px; } .last-drive__results { padding-inline: 12px; } .last-drive__actions { gap: 12px; } }
// PIP-639: tablet in verticale e telefono: una colonna (due colonne strette tagliavano testi e bottoni).
@media (max-width: 900px) { .racing-overview { grid-template-columns: 1fr; } .racing-overview__side { grid-template-rows: auto auto; } .last-drive__hero { min-height: 340px; } }
// Tablet in orizzontale, schermo basso (barre del browser comprese): tutto in una schermata, foto piu' bassa.
@media (min-width: 1051px) and (max-height: 815px) {
  .last-drive__hero { min-height: 220px; }
  .performance-table :is(th, td) { padding-block: 7px; }
  .last-drive__actions { padding-top: 10px; }

  .racing-overview__side :deep(.activity-card--racing) { min-height: 0; padding-block: 14px; }
  .racing-overview__side :deep(.legend-dot) { height: 44px; }
  .racing-overview { --overview-race-min-height: 130px; --overview-chart-min-height: 92px; --overview-chart-title-gap: 8px; }
  .racing-overview__side :deep(.race-countdown__value) { font-size: 46px; }
}
@media (max-width: 480px) {
  .last-drive__hero { min-height: clamp(220px, 100svh - 530px, 310px); }
  .last-drive__identity { left: 16px; }
  // A full 10:00.000 must fit even with three comparison columns at 320px.
  .performance-time { container-type: inline-size; }
  .performance-table strong { font-size: clamp(13px, 19.5cqi, 18px); }
  .grip-badge { display: block; margin: 3px 0 0; }
  .last-drive__actions { flex-direction: column; gap: 10px; }
  .last-drive__actions button { width: 100%; min-width: 0; }
}
.racing-overview { @include controls.tokens; }
.last-drive--acc {
  container-type: inline-size;
  .last-drive__hero { min-height: clamp(275px, 98cqi, 54svh); }
  @media (min-width: 901px) {
    .last-drive__hero { min-height: clamp(260px, 100svh - 494px, 78cqi); }
  }
  --drive-divider-gap: 14px;
  .last-drive__identity { inset: auto 4.5cqi var(--drive-divider-gap); }
  .last-drive__identity h1 { font-size: clamp(24px, 8.5cqi, 48px); overflow-wrap: anywhere; }
  .last-drive__identity h2 { font-size: clamp(16px, 4.8cqi, 29px); }
  .last-drive__game { padding: 0; top: 5cqi; right: 5cqi; width: min(24cqi, 144px); }
  .last-drive__results { padding: 0 4.5cqi var(--drive-divider-gap); }
  .last-drive__actions { padding-top: var(--drive-divider-gap); }
  @media (max-width: 1050px) {
    .last-drive__actions { flex-direction: row; gap: 2cqi; padding-top: 12px; }
    @container (max-width: 400px) {
      .last-drive__actions :deep(.rc-btn__arrow) { display:none; }
    }
    .last-drive__actions button { flex: 1; min-width: 0; min-height: 44px; padding-inline: 1cqi; font-size: clamp(12px, 3.2cqi, 15px); }
  }
  svg { width: 1.15em; height: 1.15em; stroke: currentColor; fill: none; stroke-width: 1.8; }
}
.drive-tag, .drive-times h3, .drive-times strong {
  font: italic 700 clamp(12px, 3.6cqi, 18px)/1.15 'Racer Display', sans-serif;
  text-transform: uppercase;
}
.drive-tag {
  position: absolute; top: 5cqi; left: 4.5cqi; display: flex;
  filter: drop-shadow(0 2px 4px rgb(0 0 0 / 45%));
  span:last-child { clip-path: polygon(0 0, calc(100% - 9px) 0, 100% 9px, 100% 100%, 0 100%); }
  span { color: var(--rc-ink); background: var(--rc-badge-dark); padding: .6em 1em; }
  .race { background: var(--rc-badge-race); }
  .qualify { background: var(--rc-qualify); color: #08090d; }
  .practice { background: var(--rc-practice); }
}
.drive-weather {
  display: flex; margin-top: 12px; font-size: clamp(12px, 3.3cqi, 16px);
  &:empty { display: none; }
  span { display: flex; align-items: center; gap: .35em; }
  span + span { margin-left: .65em; padding-left: .65em; border-left: 1px solid #fff5; border-image: var(--rc-rule-y) 1; }
}
.drive-times {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
  padding-block: clamp(13px, 4cqi, 22px); border-block: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1;
  > div + div { border-left: 1px solid var(--rc-section-line); border-image: var(--rc-rule-y) 1; padding-left: 4cqi; }
  h3 { margin: 0; display: flex; align-items: center; gap: .35em; font-size: clamp(12px, 3.4cqi, 17px); }
  svg { color: var(--rc-race); }
  div + div svg { color: var(--rc-info); }
  .ideal svg { color: var(--rc-qualify); }
  strong { display: block; font-size: clamp(19px, 7cqi, 42px); margin-block: .28em; }
  span { display: block; min-height: 1.3em; font-size: clamp(12px, 3.3cqi, 15px); line-height: 1.3; }
}
@media (min-width: 1051px) {
  .racing-overview:has(.last-drive--acc) { max-width: 1580px; margin-inline: auto; width: 100%; grid-template-columns: minmax(0, 14fr) minmax(0, 11fr);
    container: acc-overview / inline-size;
    @media (pointer:fine) and (min-width:1160px) {
      // Only split a fixed height when the hub has room for a side-by-side calendar.
      @container acc-overview (min-width: 1110px) {
        .last-drive--acc .last-drive__hero { min-height: 300px; }
        .racing-overview__side:has(.calendar-panel) {
          --calendar-control-gap: 18px;
          @media (max-height: 900px) { --calendar-control-gap: 14px; }
          // Reserve six weeks and the next event on short screens.
          grid-template-rows: max(352px, calc((100% - 12px) * .45 + var(--calendar-control-gap))) minmax(0, 1fr);
          height: clamp(682px, 100dvh - 222px, 830px);
          :deep(.activity-card--racing .chart-area) { flex: 1; height: auto; max-height: clamp(195px, 46cqi, 280px); }
        }
      }
    }
    --overview-chart-min-height: 160px;
    --overview-reserved-height: 710px;
    --overview-chart-title-gap: 12px;
    :deep(.activity-card--racing) { padding-block: 12px; }
    :deep(.activity-card--racing .card-content) { gap: 10px; }
    :deep(.activity-card--racing .bar-stack) { width: min(57%, 35px); }
    :deep(.activity-card--racing .legend) { padding-top: 10px; }
  }
  .last-drive--acc { --drive-divider-gap: 16px; }
  .last-drive--acc .last-drive__hero { min-height: clamp(300px, 100svh - 440px, 86cqi); }
  .last-drive--acc .last-drive__game { width: clamp(144px, 27cqi, 190px); top: 24px; right: 4.5cqi; }
  .last-drive--acc .last-drive__identity h1 { font-size: clamp(30px, 6cqi, 40px); }
  .last-drive--acc .last-drive__identity h2 { font-size: clamp(18px, 3.4cqi, 22px); margin-top: 2px; }
  .drive-weather { margin-top: 10px; font-size: 15px; }
  .drive-tag { top: 26px; font-size: 15px; }
  .last-drive--acc .last-drive__actions { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; width: fit-content; margin-inline: auto; }
  .drive-times { padding-block: 18px; text-align: center; }
  .drive-times > div + div { padding-left: 0; }
  .drive-times h3 { justify-content: center; font-size: 14px; }
  .drive-times strong { font-size: clamp(26px, 5cqi, 32px); margin-block: 6px 4px; }
  .drive-times span { font-size: 14px; }
}
@media (max-width: 375px) {
  .racing-overview:has(.last-drive--acc) .racing-overview__side {
    :deep(.calendar-panel), :deep(.activity-card--racing) { padding-inline: 10px; }
  }
}
.racing-overview:has(.last-drive--acc) .overview-activity {
  container: weekly / inline-size;
  :deep(.chart-area) { max-height: clamp(165px, 52cqi, 280px); }
  :deep(.y-axis span), :deep(.day-label), :deep(.day-label small),
  :deep(.legend-label), :deep(.bar-total) { font-size: 12px; }
  @container weekly (max-width: 440px) {
    :deep(.bars-container) { gap: 1.5cqi; }
    :deep(.legend), :deep(.legend-item) { gap: 1.5cqi; }
    :deep(.legend-item + .legend-item) { padding-left: 1.5cqi; }
    :deep(.legend-dot) { width: 4px; flex-shrink: 0; }
    :deep(.legend-value) { font-size: clamp(16px, 5cqi, 21px); }
    :deep(.card-title) { font-size: clamp(16px, 4.5cqi, 19px); text-wrap: balance; }
    :deep(.stats-link:focus-visible) { padding-inline: 8px; gap: 5px; }
  }
  @container weekly (max-width: 310px) {
    :deep(.stats-link .rc-btn__arrow) { display: none; }
  }
}
@container (max-width: 340px) {
  .last-drive--acc .last-drive__actions { flex-direction: column; }
  .last-drive--acc .last-drive__actions button { font-size: 13px; flex: auto; }
}

.overview-activity :deep(.stats-link:not(:focus-visible)) {
  position: absolute;
  width: 1px;
  height: 1px;
  min-height: 0;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
}

@include phone.touch {
  .racing-overview__side:has(.overview-tools) { grid-template-rows: auto auto auto; }
  .last-drive .last-drive__hero { flex: none; min-height: 0; height: 240px; }
  .last-drive__game, .last-drive__hero::after { display: none; }
  .last-drive__image { object-position: center 60%; }
  .last-drive .drive-times strong { font-size: clamp(20px,7cqi,24px); }
  .last-drive__actions :is(button,a) { min-height: 48px; }
  @media (min-width: 768px) {
    .last-drive .last-drive__hero { height: 360px; }
    .last-drive .drive-times strong { font-size: min(8cqi,30px); }
  }
  @media (max-height: 500px) { .last-drive .last-drive__hero { height: 170px; } }
}
</style>
