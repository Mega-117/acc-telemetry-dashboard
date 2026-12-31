<script setup lang="ts">
import { comparisonClass } from '~/services/session-detail/stintReview'
import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { usePublicPath } from '~/composables/usePublicPath'
import RacingSessionList, { type RacingSessionRow } from '~/components/sessions/RacingSessionList.vue'
import RcButton from '~/components/ui/RcButton.vue'
import { computed, nextTick, ref, watch } from 'vue'
import {
  formatTrackName,
  formatLapTime,
  formatTime,
  formatCarName,
  getSessionTypeLabel
} from '~/utils/telemetryFormat'
import type { SessionDocument } from '~/types/telemetry'
import { useTelemetryGateway } from '~/composables/useTelemetryGateway'
import { useSessionPickerPages } from '~/composables/useSessionPickerPages'
import { onHistoryTrack } from '~/services/projections/vehicleHistory'
import { sessionGame, sessionFilterType } from '~/services/telemetry/gameIdentity'
import { sessionTiming } from '~/services/telemetry/fuelHistorySummary'
import { lapCountLabel } from '~/services/session-detail/sessionPresentation'
import { X } from '@lucide/vue'
import { useI18n } from '~/i18n'

const { t, intlLocale } = useI18n()

const props = defineProps<{
  isOpen: boolean
  category?: string | null
  stintTitle?: string
  showLibrary?: boolean
  currentTrack: string
  currentTrackId?: string
  gameId?: string
  excludeSessionId: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'select', sessionId: string, userId?: string, nickname?: string): void
}>()

const telemetryGateway = useTelemetryGateway()
const pages = useSessionPickerPages(
  (page, pageSize, reset) => telemetryGateway.getSessionsPage(undefined, {}, page, pageSize, reset),
  () => props.isOpen,
  rows => !!props.stintTitle && !rows.some(isComparable),
)
const { sessions: modalSessions, loading: isLoadingSessions, hasMore: hasMoreSessions, loadError: sessionsLoadError } = pages

// Filter sessions by same track, exclude current session
function isComparable(s: SessionDocument): boolean {
  // Exclude current session
  if (s.sessionId === props.excludeSessionId) return false
  if (props.gameId && sessionGame(s) !== props.gameId) return false
  if (props.category !== undefined && (!props.category || comparisonClass(s.meta?.car) !== props.category)) return false
  if (props.currentTrackId) return onHistoryTrack(s, props.currentTrackId)

  // Match track
  const trackNorm = props.currentTrack.toLowerCase().replace(/[^a-z0-9]/g, '_')
  const sessionTrack = (s.meta?.track || '').toLowerCase().replace(/[^a-z0-9]/g, '_')
  return sessionTrack.includes(trackNorm) || trackNorm.includes(sessionTrack)
}

const { getPublicPath } = usePublicPath()
function badge(car:string) {
  const key=standingsManufacturerFromModel(car)
  return key ? standingsManufacturerLogo(key,getPublicPath)?.src : undefined
}
const filteredSessions = computed(() => {
  return modalSessions.value
    .filter(isComparable)
    .map(s => {
      const timing = sessionTiming(s)
      const filterType = sessionFilterType(s)
      return {
        id: s.sessionId,
        day: new Date(s.meta?.date_start || '').toLocaleDateString('sv-SE'),
        kind: filterType === null ? 'unknown' as const : getSessionTypeLabel(filterType),
        date: formatDateShort(s.meta?.date_start || ''),
        time: formatTime(s.meta?.date_start || ''),
        type: filterType === null ? 'sessione' : getSessionTypeLabel(filterType),
        car: formatCarName(s.meta?.car || ''),
        laps: s.summary?.laps || 0,
        stints: s.summary?.stintCount ?? 0,
        bestQualy: timing.qualyMs ? formatLapTime(timing.qualyMs) : null,
        bestRace: timing.raceMs ? formatLapTime(timing.raceMs) : null
      }
    })
})

const groups = computed(() => {
  const days = new Map<string,RacingSessionRow[]>()
  for (const row of filteredSessions.value) {
    const group = days.get(row.day) ?? []
    group.push({...row,type:row.kind,track:props.currentTrack,
      bestRace:row.bestRace ?? undefined,bestQualy:row.bestQualy ?? undefined})
    days.set(row.day,group)
  }
  return Array.from(days,([date,sessions])=>({date,sessions}))
})

function formatDateShort(dateStr: string): string {
  if (!dateStr) return '-'
  const date = new Date(dateStr)
  const day = date.getDate()
  const months = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic']
  // Italian keeps its own short months; other languages use the browser's (same order: day month year).
  if (intlLocale.value === 'it-IT' || Number.isNaN(date.getTime())) return `${day} ${months[date.getMonth()]} ${date.getFullYear()}`
  return date.toLocaleDateString(intlLocale.value, { day: 'numeric', month: 'short', year: 'numeric' })
}

function getTypeLabel(type: string): string {
  const labels: Record<string, string> = { practice: 'PRACTICE', qualify: 'QUALIFY', race: 'RACE', sessione: t('sessions.type.unknown') }
  return labels[type] || type.toUpperCase()
}

function selectSession(sessionId: string) {
  emit('select', sessionId)
  if(!props.stintTitle) emit('close')
}

function closeModal() {
  emit('close')
}

// A real dialog: focus goes to the first session on open, Tab stays inside, Escape closes, and focus goes back
// to the button that opened it.
const modalEl = ref<HTMLElement | null>(null)
let openedFrom: HTMLElement | null = null
function onModalKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); closeModal(); return }
  if (event.key !== 'Tab' || !modalEl.value) return
  const focusable = [...modalEl.value.querySelectorAll<HTMLElement>('button:not([disabled]), input, [href]')]
  const first = focusable[0], last = focusable[focusable.length - 1]
  if (!first || !last) return
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
}

watch(
  () => props.isOpen,
  async (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) {
      openedFrom = document.activeElement as HTMLElement | null
      void nextTick(() => (modalEl.value?.querySelector<HTMLElement>('.session-row') ?? modalEl.value?.querySelector<HTMLElement>('.modal-close'))?.focus())
      if(!props.stintTitle||props.showLibrary) await pages.loadFirst()
    } else {
      pages.reset()
      openedFrom?.focus?.()
      openedFrom = null
    }
  },
  { immediate: true }
)
watch(()=>props.showLibrary, show=>{
  if (props.isOpen) void nextTick(() => {
    const modal = modalEl.value
    if (!modal || modal.contains(document.activeElement)) return
    const activeTab = modal.querySelector<HTMLElement>('[aria-pressed=true]')
    const fallback = modal.querySelector<HTMLElement>('.modal-close')
    ;(activeTab ?? fallback)?.focus()
  })
  if(show && props.isOpen && !isLoadingSessions.value && !modalSessions.value.length) void pages.loadFirst()
})
</script>

<template>
  <Teleport to="body">
    <!-- PIP-653: the same look as "Aggiungi gara" (Panoramica): the page dimmed and blurred behind, a see-through
         panel with the sections' light edge, square fields, one red action. -->
    <Transition name="picker-fade" :css="!!stintTitle">
    <div v-if="isOpen" class="cmp-backdrop" @click.self="closeModal">
      <div ref="modalEl" class="cmp-modal" :class="{'cmp-modal--stints':stintTitle}" role="dialog" aria-modal="true" :aria-label="stintTitle || t('sessions.picker.title')" tabindex="-1" @keydown="onModalKeydown">
        <header>
          <div>
            <span class="eyebrow">{{ t('sessions.picker.eyebrow') }} · {{ formatTrackName(currentTrack) }}</span>
            <h2>{{ stintTitle || t('sessions.picker.title') }}</h2>
          </div>
          <button type="button" class="modal-close" :aria-label="t('common.close')" @click="closeModal"><X :size="20" aria-hidden="true" /></button>
        </header>

        <div class="cmp-body">
          <slot/>
          <section v-if="!stintTitle||showLibrary" class="cmp-sessions">
            <h3 v-if="!stintTitle">{{ t('sessions.picker.yours') }} <small>{{ isLoadingSessions ? t('sessions.picker.loadingLower') : t('sessions.picker.onTrack', { count: filteredSessions.length }) }}</small></h3>
            <div class="cmp-list">
              <RacingSessionList v-if="stintTitle && groups.length" :groups="groups" hide-track @go-to-session="selectSession"/>
              <p v-if="stintTitle && isLoadingSessions && !groups.length" role="status">{{ t('sessions.picker.loadingLower') }}</p>
              <template v-if="!stintTitle">
              <button v-for="session in filteredSessions" :key="session.id" type="button" class="session-row" @click="selectSession(session.id)">
                <span class="row-left">
                  <span :class="['session-chip', `session-chip--${session.type}`]">{{ getTypeLabel(session.type) }}</span>
                  <span class="session-date">{{ session.date }} · {{ session.time }}</span>
                  <span class="session-car"><img v-if="badge(session.car)" :src="badge(session.car)" width="22" height="22" style="object-fit:contain;vertical-align:middle;margin-right:6px" alt="">{{ session.car }}</span>
                </span>
                <span class="row-right">
                  <span class="stat">{{ t('sessions.picker.stat', { laps: lapCountLabel(session.laps), stints: session.stints }) }}</span>
                  <span class="time time--qualy" :class="{ 'is-empty': !session.bestQualy }">{{ t('sessions.list.qualifyAbbr') }} {{ session.bestQualy || '—' }}</span>
                  <span class="time time--race" :class="{ 'is-empty': !session.bestRace }">{{ t('sessions.list.raceAbbr') }} {{ session.bestRace || '—' }}</span>
                </span>
              </button>
              </template>
              <p v-if="filteredSessions.length === 0 && !isLoadingSessions" class="spm-empty">
                {{ hasMoreSessions ? t('sessions.picker.noneRecent') : t('sessions.picker.noneOther') }}
              </p>
              <p v-if="sessionsLoadError" class="spm-empty">{{ t('sessions.picker.listError') }}</p>
              <RcButton v-if="hasMoreSessions" type="button" compact class="spm-load-more" :disabled="isLoadingSessions" @click="pages.loadMore">
                {{ isLoadingSessions ? t('sessions.picker.loading') : t('sessions.picker.loadMore') }}
              </RcButton>
            </div>
          </section>
        </div>
      </div>
    </div>
    </Transition>
  </Teleport>
</template>

<style lang="scss" scoped>
// PIP-653: the look of the Panoramica's "Aggiungi gara" modal (upcoming-races-card-racing.scss).
@media(prefers-reduced-motion:no-preference){
  .picker-fade-enter-active,.picker-fade-leave-active{transition:opacity .18s ease-out}
  .picker-fade-enter-from,.picker-fade-leave-to{opacity:0}
  .picker-fade-leave-active{pointer-events:none}
}
.cmp-backdrop { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 24px; background: #000000a6; backdrop-filter: blur(10px); }
:global(body:has(.electron-titlebar)) .cmp-backdrop { top: 36px; }
.cmp-modal {
  display: flex; flex-direction: column; gap: 20px; width: min(760px, 100%); max-height: calc(100dvh - 84px); padding: 28px; overflow: hidden;
  border: 1px solid var(--rc-section-line); background: #0a0a0da6; color: var(--rc-ink);
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding-bottom: 20px; border-bottom: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
  .eyebrow { display: block; margin-bottom: 7px; color: var(--rc-ink-eyebrow); font-size: 11px; letter-spacing: 1.5px; font-weight: 500; text-transform: uppercase; }
  h2 { margin: 0; font: italic 700 28px/1.2 'Racer Display', sans-serif; text-transform: uppercase; }
  // Hover: the white gets brighter (no red: red is for actions and errors).
  .modal-close { display: grid; place-items: center; width: 40px; height: 40px; flex-shrink: 0; border: 1px solid var(--rc-section-line); background: transparent; color: #ffffffc7; cursor: pointer;
    transition: color 140ms ease, border-color 140ms ease, background-color 140ms ease;
    &:hover { color: var(--rc-ink); border-color: #ffffffa6; background: #ffffff12; } &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -4px; } }
}
.cmp-modal--stints {
  .cmp-list{display:block;overflow:auto;min-width:0}
  .cmp-list :deep(.session-day + .session-day){margin-top:22px}
  .cmp-list :deep(.racing-day-table){min-width:0}
  .cmp-list :deep(.session-times-note){display:none}
  .cmp-list :deep(.session-row){cursor:pointer}
  .cmp-list :deep(.session-row:hover){background:linear-gradient(90deg,transparent,#ffffff0d 12% 88%,transparent)}
  .cmp-list :deep(.session-day){min-width:0}
  .cmp-list :deep(.racing-table-scroll){overflow:visible}
  .cmp-list :deep(.session-car){white-space:normal}
  .cmp-list :deep(.session-stat){white-space:nowrap;padding-inline:4px}
  @media(min-width:961px){
    .cmp-list :deep(.col-car){width:23%}
    .cmp-list :deep(.col-stints){width:11%}
  }

  box-sizing:border-box; width:min(860px,100%);min-width:0;height:min(640px,calc(100dvh - 90px));gap:14px;
  .cmp-sessions{flex:1;overflow:auto}
  :deep(.picker-guide){margin:0;color:var(--rc-ink-check);font:500 14px/1.35 var(--font-primary)}

  @media(max-width:600px){padding:14px;gap:10px;header{padding-bottom:10px}}
  @media(prefers-reduced-motion:reduce){.cmp-sessions{animation:none}}
}
.cmp-sessions { display: flex; flex-direction: column; gap: 12px; min-height: 0;
  h3 { margin: 0; font: italic 700 16px/1.2 'Racer Display', sans-serif; text-transform: uppercase; small { margin-left: 8px; color: var(--rc-ink-placeholder); font: 400 12px var(--font-primary); text-transform: none; } } }
.cmp-list { display: grid; gap: 4px; min-height: 0; overflow-y: auto; padding-right: 2px; }
.session-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 12px 14px; border: 1px solid var(--rc-surface-2); background: #ffffff05; color: #e6e6ea; text-align: left; cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
  &:hover { background: #ffffff10; border-color: var(--rc-divider); } &:focus-visible { outline: 2px solid var(--rc-ink); outline-offset: -2px; } }
.row-left, .row-right { display: flex; align-items: center; gap: 12px; min-width: 0; }
.row-right { flex-shrink: 0; }
.session-chip { padding: 3px 8px; border: 1px solid currentColor; font: 700 10px var(--font-primary); letter-spacing: .06em; text-transform: uppercase;
  &--practice { color: var(--racing-practice); } &--qualify { color: var(--racing-qualify); } &--race { color: var(--racing-race); } &--sessione { color: var(--rc-ink-eyebrow); } }
.session-date { color: var(--rc-ink); font-size: 13px; font-weight: 600; white-space: nowrap; }
.session-car { color: var(--rc-ink-eyebrow); font-size: 13px; overflow: hidden; white-space: nowrap; }
.stat { color: var(--rc-ink-placeholder); font-size: 12px; white-space: nowrap; }
.time { min-width: 92px; font: italic 700 14px 'Racer Display', sans-serif; letter-spacing: .02em; text-align: right;
  &--qualy { color: var(--racing-qualify); } &--race { color: var(--racing-race); } &.is-empty { color: #555; } }
.spm-empty { margin: 8px 0; color: var(--rc-ink-placeholder); font-size: 13px; }
.spm-load-more { justify-self: center; margin-top: 6px; }
@media (max-width: 640px) {
  .cmp-backdrop { padding: 14px; }
  .cmp-modal { max-height: calc(100dvh - 64px); padding: 20px; gap: 16px; h2 { font-size: 24px; } }
  .cmp-link-row { flex-direction: column; input { flex: 0 0 46px; } .rc-btn { min-width: 0; } }
  .session-row { flex-direction: column; align-items: flex-start; gap: 8px; }
  .row-left { flex-wrap: wrap; }
  .time { min-width: 0; text-align: left; }
}
.cmp-modal {
  box-sizing: border-box; min-width: 0;
  header { flex: none; }
  .modal-close { width: 44px; height: 44px; }
}
.cmp-body { display: flex; flex-direction: column; min-height: 0; gap: inherit; overflow-y: auto; overscroll-behavior: contain; }
.cmp-modal--stints .cmp-body { flex: 1; }
@media (max-height: 540px), (max-width: 640px) {
  .cmp-modal { padding: 14px; gap: 10px; max-height: calc(100dvh - 56px); }
  .cmp-modal header { gap: 10px; padding-bottom: 8px; }
  .cmp-modal h2 { font-size: 20px; }
  .cmp-modal .cmp-sessions { flex: none; overflow: visible; }
  .cmp-modal .cmp-list { overflow: visible; }
}
</style>
