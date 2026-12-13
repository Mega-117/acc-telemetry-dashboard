<script setup lang="ts">
// PIP-793: an iRacing session imported from the game's .ibt file on this PC. Owner 13/12: only the Telemetria
// (the same panel as ACC: traces, map with the track edges and the line coloured by brake and throttle); the
// Sessione view stays empty for iRacing.
import { computed, onMounted, ref } from 'vue'
import SessionAnalysisPanel from '~/components/session-detail/analysis/SessionAnalysisPanel.vue'
import { iracingLapSource, type IracingBridge, type IracingSession } from '~/services/telemetry/lapSources'
import { formatLapTime } from '~/utils/telemetryFormat'
import { useI18n } from '~/i18n'

const { t, intlLocale } = useI18n()

const props = defineProps<{ sessionId: string }>()
const emit = defineEmits<{ back: [] }>()

type Tab = 'sessione' | 'telemetria'
const tab = ref<Tab>('telemetria')
const session = ref<IracingSession | null>(null)
const state = ref<'loading' | 'ready' | 'missing' | 'desktop-only'>('loading')

const bridge = (): IracingBridge | null =>
  typeof window === 'undefined' ? null : ((window as Window & { electronAPI?: IracingBridge }).electronAPI ?? null)

onMounted(async () => {
  const b = bridge()
  if (typeof b?.iracingListSessions !== 'function' || typeof b.iracingReadLap !== 'function') { state.value = 'desktop-only'; return }
  const all = (await b.iracingListSessions()) ?? []
  session.value = all.find(s => s.sessionId === props.sessionId) ?? null
  state.value = session.value ? 'ready' : 'missing'
})

const lapSource = computed(() => { const b = bridge(); return b ? iracingLapSource(b, session.value) : null })
const meta = computed(() => (session.value?.meta ?? {}) as Record<string, string | number | null>)
const laps = computed(() => (session.value?.laps ?? []).map(lap => ({ lap_number: lap.lap_number, lap_time_ms: lap.lap_time_ms, is_valid: null, has_pit_stop: lap.pit ?? null })))
const when = computed(() => {
  const start = String(meta.value.date_start || '')
  const d = new Date(start)
  return Number.isNaN(d.getTime()) ? start : d.toLocaleString(intlLocale.value, { dateStyle: 'medium', timeStyle: 'short' })
})
const best = computed(() => { const b = Number(session.value?.summary?.bestLap); return b > 0 ? formatLapTime(b) : null })
const sessionType = computed(() => ({ 0: 'practice', 1: 'qualify', 2: 'race' } as Record<number, string>)[Number(meta.value.session_type)] ?? null)
</script>

<template>
  <div class="iracing-detail">
    <div v-if="state === 'loading'" class="iracing-state">{{ t('sessionDetail.iracing.loading') }}</div>
    <div v-else-if="state === 'desktop-only'" class="iracing-state">
      {{ t('sessionDetail.iracing.desktopOnly') }}
      <button type="button" class="nav-btn" @click="emit('back')">{{ t('sessionDetail.back') }}</button>
    </div>
    <div v-else-if="state === 'missing'" class="iracing-state">
      {{ t('sessionDetail.iracing.missing') }}
      <button type="button" class="nav-btn" @click="emit('back')">{{ t('sessionDetail.back') }}</button>
    </div>
    <template v-else-if="session">
      <header class="iracing-head">
        <button type="button" class="back" :aria-label="t('sessionDetail.back')" @click="emit('back')">‹</button>
        <div class="id">
          <h1>{{ String(meta.track || '').toUpperCase() }}<span v-if="meta.trackVariant" class="variant">{{ meta.trackVariant }}</span></h1>
          <p class="sub">
            <img src="/images/games/iracing.svg" alt="iRacing" class="game">
            {{ meta.car }} <span class="sep">•</span> {{ when }}
            <template v-if="meta.sessionKinds"><span class="sep">•</span> {{ meta.sessionKinds }}</template>
            <template v-if="best"><span class="sep">•</span> {{ t('sessionDetail.iracing.bestLap', { time: best }) }}</template>
          </p>
        </div>
        <div v-rc-switch class="detail-tabs rc-switch" role="tablist" :aria-label="t('sessionDetail.iracing.viewAria')">
          <button type="button" role="tab" :aria-selected="tab === 'sessione'" :class="{ active: tab === 'sessione' }" @click="tab = 'sessione'">{{ t('sessionDetail.iracing.tabSession') }}</button>
          <button type="button" role="tab" :aria-selected="tab === 'telemetria'" :class="{ active: tab === 'telemetria' }" @click="tab = 'telemetria'">{{ t('sessionDetail.iracing.tabTelemetry') }}</button>
        </div>
      </header>
      <section v-show="tab === 'sessione'" class="iracing-empty" data-testid="iracing-session-empty">
        {{ t('sessionDetail.iracing.sessionEmpty') }}
      </section>
      <SessionAnalysisPanel v-show="tab === 'telemetria'" :active="tab === 'telemetria'" :session-token="session.sessionToken"
        :laps="laps" :session-type="sessionType" :lap-source="lapSource" />
      <p v-show="tab === 'telemetria'" class="iracing-note">
        {{ t('sessionDetail.iracing.edgesNote') }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.iracing-detail { padding: 16px 24px 32px; }
.iracing-state { padding: 48px 0; color: var(--text-muted, #9aa); display: flex; flex-direction: column; gap: 16px; align-items: flex-start; }
.iracing-head { display: flex; align-items: center; gap: 16px; margin-bottom: 16px; flex-wrap: wrap; }
.back { background: none; border: 0; color: inherit; font-size: 28px; line-height: 1; cursor: pointer; padding: 0 6px; }
.id { flex: 1; min-width: 240px; }
.id h1 { margin: 0; font-size: 22px; letter-spacing: 0.04em; }
.variant { margin-left: 10px; font-size: 14px; font-weight: 500; opacity: 0.7; letter-spacing: 0; }
.sub { margin: 4px 0 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; opacity: 0.8; font-size: 13px; }
.game { height: 14px; width: auto; }
.sep { opacity: 0.5; }
.iracing-empty { padding: 64px 0; text-align: center; opacity: 0.7; }
.iracing-note { margin-top: 12px; font-size: 12px; opacity: 0.6; }
</style>
