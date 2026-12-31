<script setup lang="ts">
import RcNew from '~/components/ui/RcNew.vue'
import { useVoiceLabFirst } from '~/composables/useVoiceLabFirst'
import { hasReferencesPage } from '~/services/voice/referencesPage'
import { computed, onMounted, ref, watch } from 'vue'
import { useGameContext } from '~/composables/useGameContext'
import { gameLabel, gameUiSupport } from '~/services/telemetry/gameCatalog'
import { useFirebaseAuth } from '~/composables/useFirebaseAuth'
import { ADAPTIVE_COACH_AVAILABLE, spotterVoiceOptions, useSpotterVoiceSettings, type SpotterVoiceId } from '~/composables/useSpotterVoiceSettings'
import { useVoiceLabRuntime } from '~/composables/useVoiceLabRuntime'
import { referenceMatchesContext, resolvePlayableReferenceAudioPath } from '~/services/spotter/trackVoiceReferences'
import { presentVoiceRuntimeMessage } from '~/services/spotter/voiceRuntimePresentation'
import SessionModePicker from '~/components/spotter/SessionModePicker.vue'
import { useI18n } from '~/i18n'

definePageMeta({ layout: 'dashboard' })

type VoiceId = SpotterVoiceId
type RuntimeState = 'checking' | 'online' | 'starting' | 'offline' | 'error'

interface TrackVoicePoint {
  id: string
  game_id?: string
  track_variant?: string | null
  track: string
  type?: string
  normalized_car_position: number
  label?: string
  text?: string
  audio_path?: string
  audio_voice?: string
  audio_paths?: Partial<Record<VoiceId | string, string>>
  speed?: number
  enabled?: boolean
}

interface TrackVoicePointCatalog {
  tracks: string[]
  points: TrackVoicePoint[]
}

const { isAdmin } = useFirebaseAuth()
// Screen texts only: the spoken phrases stay Italian, engine messages arrive as they are.
const { t } = useI18n()
const { consultedGame } = useGameContext()
const support = computed(() => gameUiSupport(consultedGame.value))
const selectedVariant = ref('')
const voiceLabRuntime = useVoiceLabRuntime()
const labOpened = useVoiceLabFirst().opened
const {
  selectedVoice,
  pressureWarningSessionModes,
  setPressureWarningSessionModes,
  spotterRadioEnabled,
  setSpotterRadioEnabled,
  voiceLabel,
  adaptiveCoachSessionModes,
  adaptiveCoachMode,
  setAdaptiveCoachSessionModes,
  setAdaptiveCoachMode,
  referenceSessionModes,
  lapTimeSessionModes,
  targetLapSessionModes,
  setTargetLapSessionModes,
  selectVoice,
  setReferenceSessionModes,
  setLapTimeSessionModes,
} = useSpotterVoiceSettings()
const selectedTrack = ref('Spa')
const catalog = ref<TrackVoicePointCatalog>({ tracks: ['Spa'], points: [] })
const catalogBusy = ref(false)
const catalogError = ref('')
const runtimeState = ref<RuntimeState>('checking')
const runtimeMessage = ref(t('spotter.engineChecking'))


const availableVariants = computed(() => [...new Set(['', ...catalog.value.points
  .filter(point => (point.game_id ?? 'acc') === consultedGame.value)
  .map(point => point.track_variant ?? '')])])
const scopedPoints = computed(() => catalog.value.points.filter(point =>
  referenceMatchesContext(point, consultedGame.value, point.track, selectedVariant.value || null)))
const availableTracks = computed(() => [...new Set([
  ...(consultedGame.value === 'acc' && !selectedVariant.value ? catalog.value.tracks : []),
  ...scopedPoints.value.map(point => point.track),
])].sort())
watch(consultedGame, () => { selectedVariant.value = '' }, { flush: 'sync' })
watch(availableTracks, tracks => {
  if (!tracks.includes(selectedTrack.value)) selectedTrack.value = tracks[0] ?? ''
}, { flush: 'sync' })
const selectedTrackPoints = computed(() => catalog.value.points
  .filter(point => referenceMatchesContext(point, consultedGame.value, selectedTrack.value, selectedVariant.value || null) && point.type === 'braking_reference')
)
const activeReferences = computed(() => selectedTrackPoints.value.filter(point => point.enabled !== false))
const readyReferences = computed(() => activeReferences.value.filter(point => resolvePlayableReferenceAudioPath(point, selectedVoice.value)))
const missingReferences = computed(() => Math.max(0, activeReferences.value.length - readyReferences.value.length))
const disabledReferences = computed(() => selectedTrackPoints.value.filter(point => point.enabled === false).length)
const referenceStatusLabel = computed(() => {
  if (!selectedTrackPoints.value.length) return t('spotter.noReferences')
  if (!activeReferences.value.length) return t('spotter.allDisabled')
  if (missingReferences.value === 0) return t('spotter.audioReady')
  return t('spotter.audioToRegenerate')
})
// PIP-817 (owner 23/12): references are for every driver; the training script and the engine's state stay on the dev server
const labAvailable = hasReferencesPage()
const labTools = import.meta.env.DEV
const referenceVoiceLabLink = computed(() => `/dev-voice-lab?section=references&game=${encodeURIComponent(consultedGame.value)}&variant=${encodeURIComponent(selectedVariant.value)}&track=${encodeURIComponent(selectedTrack.value)}`)


async function loadCatalog() {
  catalogBusy.value = true
  catalogError.value = ''
  try {
    catalog.value = await voiceLabRuntime.readVoicePoints<TrackVoicePointCatalog>()
    if (!availableTracks.value.includes(selectedTrack.value)) selectedTrack.value = availableTracks.value[0] ?? ''
  } catch (error: any) {
    catalogError.value = error?.data?.statusMessage || error?.message || t('spotter.referencesUnavailable')
  } finally {
    catalogBusy.value = false
  }
}

async function checkRuntime() {
  runtimeState.value = 'checking'
  try {
    const data = await voiceLabRuntime.kokoroReady() as { state: RuntimeState; message?: string }
    runtimeState.value = data.state
    runtimeMessage.value = presentVoiceRuntimeMessage(
      data.message,
      data.state === 'online' ? t('spotter.engineOnline') : t('spotter.engineNotReady'),
    )
  } catch (error: any) {
    runtimeState.value = 'offline'
    runtimeMessage.value = presentVoiceRuntimeMessage(
      error?.data?.statusMessage || error?.message,
      t('spotter.engineUnavailable'),
    )
  }
}

onMounted(() => {
  void loadCatalog()
  if (labTools) void checkRuntime()
})
</script>

<template>
  <LayoutPageContainer>
    <section class="spotter-page">
      <header class="spotter-hero">
        <h1>{{ t('spotter.title') }}</h1>
      </header>
      <div class="spotter-grid">
        <div class="spotter-main racing-panel">
          <section
            class="voice-profile"
            :aria-label="t('spotter.voiceAria')"
          >
            <div
              class="voice-options"
              role="group"
              :aria-label="t('spotter.defaultVoiceAria')"
            >
              <button
                v-for="voice in spotterVoiceOptions"
                :key="voice.id"
                type="button"
                class="voice-card"
                :class="{ 'is-active': selectedVoice === voice.id }"
                :aria-pressed="selectedVoice === voice.id"
                @click="selectVoice(voice.id)"
              >
                <UiResponsiveImage
                  sizes="(max-width: 800px) calc(50vw - 48px), 352px"
                  :src="voice.image"
                  alt=""
                />
                <span class="voice-name">{{ voice.label }}</span>
                <span class="voice-wave" aria-hidden="true"><i v-for="(height, index) in [6,14,24,38,22,12,18,10,8,25,40,28,18,12,16,8]" :key="index" :style="{ height: `${height}px` }"></i></span>
              </button>
            </div>
          </section>
          <section
            class="features"
            :aria-label="t('spotter.featuresAria')"
          >
            <div class="feature-head">
              <span>{{ t('spotter.features') }}</span><span>{{ t('spotter.enabledSessions') }}</span>
            </div>
            <div class="feature-row">
              <h3>{{ t('spotter.trackReferences') }}</h3>
              <div class="feature-control" />
              <SessionModePicker
                :model-value="referenceSessionModes"
                :label="t('spotter.trackReferencesSessions')"
                @update:model-value="setReferenceSessionModes"
              />
            </div>
            <!-- 06/11 (user): Feedback coach switched off and hidden (ADAPTIVE_COACH_AVAILABLE). -->
            <div v-if="ADAPTIVE_COACH_AVAILABLE && support.adaptiveCoach" class="feature-row">
              <h3>{{ t('spotter.coachFeedback') }}</h3>
              <div class="feature-control">
                <div class="select-shell"><select
                  class="racing-select"
                  :aria-label="t('spotter.coachModeAria')"
                  :value="adaptiveCoachMode"
                  :disabled="!adaptiveCoachSessionModes.length"
                  @change="setAdaptiveCoachMode(($event.target as HTMLSelectElement).value as 'focus' | 'all')"
                >
                  <option value="focus">
                    {{ t('spotter.coachFocus') }}
                  </option><option value="all">
                    {{ t('spotter.coachAll') }}
                  </option>
                </select></div>
              </div>
              <SessionModePicker
                :model-value="adaptiveCoachSessionModes"
                :label="t('spotter.coachSessions')"
                @update:model-value="setAdaptiveCoachSessionModes"
              />
            </div>
            <div class="feature-row">
              <h3>{{ t('spotter.lapAlerts') }}</h3>
              <div class="feature-control" />
              <SessionModePicker
                :model-value="lapTimeSessionModes"
                :label="t('spotter.lapAlertsSessions')"
                @update:model-value="setLapTimeSessionModes"
              />
            </div>
            <div v-if="support.pressureAdvice" class="feature-row">
              <h3 :title="t('spotter.pressureAlertsTitle')">
                {{ t('spotter.pressureAlerts') }}
              </h3>
              <div class="feature-control" />
              <SessionModePicker
                :model-value="pressureWarningSessionModes"
                :label="t('spotter.pressureAlertsSessions')"
                @update:model-value="setPressureWarningSessionModes"
              />
            </div>
            <!-- PIP-533: the target lap voice follows sessions like the other alerts. -->
            <div class="feature-row">
              <h3>{{ t('spotter.targetVoice') }}</h3>
              <div class="feature-control" />
              <SessionModePicker
                :model-value="targetLapSessionModes"
                :label="t('spotter.targetVoiceSessions')"
                @update:model-value="setTargetLapSessionModes"
              />
            </div>
            <!-- PIP-774: the race/qualifying spotter; a session switched off is the mute, the diary records either way. -->
            <div v-if="consultedGame === 'acc'" class="feature-row">
              <h3 :title="t('spotter.radioTitle')">
                {{ t('spotter.radio') }}
              </h3>
              <div class="feature-control">
                <UiRacingSwitch
                  :model-value="spotterRadioEnabled"
                  :label="t('spotter.radio')"
                  @update:model-value="setSpotterRadioEnabled"
                />
              </div>
              <p class="feature-note">{{ t('spotter.radioSessions') }}</p>
            </div>
          </section>
        </div>
        <section class="reference-panel racing-panel">
          <h2>{{ t('spotter.trackReferences') }}</h2>
          <p>{{ gameLabel(consultedGame) }}</p>
          <div v-if="availableVariants.length > 1" class="select-shell"><select v-model="selectedVariant" class="racing-select" :aria-label="t('spotter.variantAria')">
            <option v-for="variant in availableVariants" :key="variant" :value="variant">{{ variant || t('spotter.noVariant') }}</option>
          </select></div>
          <div class="select-shell"><select
            v-model="selectedTrack"
            :disabled="!availableTracks.length"
            class="racing-select"
            :aria-label="t('spotter.trackAria')"
          >
            <option
              v-for="track in availableTracks"
              :key="track"
              :value="track"
            >
              {{ track }}
            </option>
          </select></div>
          <dl class="reference-metrics">
            <div><dt>{{ t('spotter.active') }}</dt><dd>{{ activeReferences.length }}</dd></div>
            <div><dt>{{ t('spotter.readyWith', { voice: voiceLabel }) }}</dt><dd>{{ readyReferences.length }}</dd></div>
            <div :class="{ 'is-warning': missingReferences > 0 }">
              <dt>{{ t('spotter.toRegenerate') }}</dt><dd>{{ missingReferences }}</dd>
            </div>
            <div><dt>{{ t('spotter.disabled') }}</dt><dd>{{ disabledReferences }}</dd></div>
          </dl>
          <p
            v-if="catalogError"
            class="panel-error"
            role="alert"
          >
            {{ catalogError }}
          </p>
          <div class="reference-status">
            <span>{{ catalogBusy ? t('spotter.loading') : referenceStatusLabel }}</span><button
              type="button"
              :disabled="catalogBusy"
              @click="loadCatalog"
            >
              {{ t('spotter.refresh') }}
            </button>
          </div>
          <p v-if="labAvailable && !labOpened" class="lab-new"><RcNew />{{ t('spotter.makeYours') }}</p>
          <NuxtLink
            class="rc-btn rc-btn--primary"
            v-if="labAvailable"
            :to="referenceVoiceLabLink"
          >
            {{ t('spotter.manageVoiceLab') }}<UiRacingIcon name="chevron" :size="16" class="rc-btn__arrow" />
          </NuxtLink>
        </section>
      </div>
          <p
            v-if="labTools && isAdmin"
            class="runtime-status"
            role="status"
            :class="{ 'is-warning': runtimeState !== 'online' }"
          >
            {{ runtimeMessage }}
          </p>
          <nav
            v-if="labTools && isAdmin"
            class="admin-links"
            :aria-label="t('spotter.toolsAria')"
          >
            <NuxtLink to="/dev-voice-lab?section=script">
              {{ t('spotter.trainingScript') }}
            </NuxtLink>
            <NuxtLink to="/dev-voice-lab?section=script&scenario=pressureAdjustmentNeeded">
              {{ t('spotter.customizePressure') }}
            </NuxtLink>
          </nav>
    </section>
  </LayoutPageContainer>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/racing-settings' as controls;
@use '@/assets/scss/phone' as phone;
.spotter-page { color: #eee; padding-bottom: 32px; }
.spotter-page .racing-select { width: 100%; }
.spotter-hero h1 { margin: 0 0 26px; font-size: 34px; font-weight: 650; }
.spotter-grid { display: grid; grid-template-columns: minmax(0,1fr) 300px; gap: 22px; align-items: stretch; }
.spotter-main { min-width: 0; display: flex; flex-direction: column; }.racing-panel { border: 1px solid var(--rc-divider); @include controls.veil; }
h2 { @include controls.section-title; }
.voice-profile { display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; margin: 0; min-width: 0; padding: 16px 16px 28px; }
.feature-row::before { content: ''; position: absolute; left: 16px; right: 16px; height: 1px; background: var(--rc-rule-x-soft); pointer-events: none; }
.feature-row::before { top: 0; }
.voice-options { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; width: 100%; max-width: 720px; }
.voice-card { position: relative; height: 120px; overflow: hidden; padding: 1px; border: 0; background: #777; clip-path: polygon(0 0,calc(100% - 10px) 0,100% 10px,100% 100%,0 100%); color: var(--rc-ink); cursor: pointer; }
.voice-card img { width: 100%; height: 100%; object-fit: cover; filter: grayscale(1) brightness(.65); clip-path: inherit; }
.voice-card .voice-name { position: absolute; top: 20px; left: 20px; font: italic 700 22px 'Racer Display',sans-serif; text-transform: uppercase; text-shadow: 0 2px 8px #000; }
.voice-card.is-active { background: #00ec9d; }.voice-card.is-active img { filter: none; }.voice-card:hover { background: var(--rc-ink-eyebrow); }.voice-card.is-active:hover { background: #21ff83; }.voice-card:focus-visible,.voice-card.is-active:focus-visible { background: var(--rc-ink); outline: none; }
.feature-head,.feature-row { display: grid; grid-template-columns: minmax(165px,.65fr) 261px minmax(360px,1.5fr); gap: 16px; align-items: center; padding: 20px; }
.feature-head { padding-block: 13px; font-size: 11px; text-transform: uppercase; color: var(--rc-ink-eyebrow); }.feature-head span:last-child { grid-column: 3; }
.feature-row { position: relative; min-height: 84px; }.feature-row h3 { margin: 0; font-size: 14px; font-weight: 600; }
.feature-control { display: flex; align-items: center; gap: 32px; min-height: 46px; border-left: 1px solid #ffffff45; border-image: var(--rc-rule-y) 1; padding-left: 22px; }.feature-control .select-shell { flex: 0 0 135px; }.feature-control select { min-width: 0; }
.reference-panel { padding: 24px 20px; display: flex; flex-direction: column; }.reference-panel > .select-shell { width: 100%; margin-top: 24px; }
.reference-metrics { margin: 28px 0 16px; flex: 1; display: flex; flex-direction: column; }.reference-metrics div { flex: 1; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 70px; border-top: 1px solid #ffffff35; border-image: var(--rc-rule-x) 1; }.reference-metrics dt { font-size: 12px; text-transform: uppercase; color: #bfc7cc; }.reference-metrics dd { margin: 0; font-size: 26px; font-weight: 650; }
.reference-panel .rc-btn { width: 100%; font-size: 13px; }.reference-status { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin-bottom: 16px; font-size: 10px; color: var(--rc-ink-eyebrow); }.reference-status button { border: 0; background: none; color: var(--rc-ink-soft); cursor: pointer; text-decoration: underline; }
.runtime-status { margin: 12px 0; color: #9caaa2; font-size: 11px; }.is-warning,.panel-error { color: var(--racing-qualify); }.admin-links { display: flex; gap: 20px; font-size: 11px; }.admin-links a { color: var(--rc-ink-eyebrow); }
@media(max-width: 1350px) { .spotter-grid { grid-template-columns: 1fr; } }
@media(max-width: 940px) { .feature-head,.feature-row { grid-template-columns: minmax(140px,1fr) 261px minmax(260px,1.5fr); } }
@media(max-width: 780px) { .voice-profile { grid-template-columns: 1fr; }.feature-head { display: none; }.feature-row { grid-template-columns: 1fr auto; }.feature-row :deep(.session-mode-picker) { grid-column: 1 / -1; }.feature-control { justify-content: flex-end; }.voice-card { height: 110px; }.spotter-hero h1 { font-size: 28px; } }

.lab-new { display: flex; align-items: center; gap: 8px; margin: 0 0 8px; color: var(--rc-ink); font-size: 13px; }
.features { flex: 1; display: flex; flex-direction: column; }.feature-row { flex: 1; min-height: 92px; }
.feature-note { margin: 0; min-height: 46px; display: flex; align-items: center; border-left: 1px solid #ffffff45; border-image: var(--rc-rule-y) 1; padding-left: 16px; color: var(--rc-ink-eyebrow); font-size: 12px; }
.feature-row :deep(.session-mode-picker) { min-height: 46px; display: flex; align-items: center; border-left: 1px solid #ffffff45; border-image: var(--rc-rule-y) 1; padding-left: 16px; }
.feature-head span:last-child { border-left: 1px solid #ffffff45; border-image: var(--rc-rule-y) 1; padding-left: 16px; }
.select-shell { position: relative; min-width: 0; }
.voice-card .voice-wave { position: absolute; left: 20px; bottom: 16px; display: flex; align-items: center; gap: 4px; height: 40px; color: #a5a5a5; }.voice-wave i { display: block; width: 2px; background: currentColor; }.voice-card.is-active .voice-wave { color: #21ff83; filter: drop-shadow(0 0 4px #21ff8340); }
@media(max-width: 1350px) { .reference-panel { max-width: none; }.reference-metrics { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); column-gap: 24px; } }
@media(max-width: 780px) { .feature-row { gap: 18px; }.feature-control { border: 0; padding-left: 0; }.feature-row :deep(.session-mode-picker) { padding: 14px 0 0; border-left: 0; border-top: 1px solid var(--rc-divider-soft); border-image: var(--rc-rule-x-soft) 1; }.voice-card .voice-wave { gap: 3px; left: 16px; }.reference-metrics { display: flex; } }
.spotter-page { @include controls.tokens; }
.spotter-hero h1 { @include controls.title; margin-bottom: 24px; }

.spotter-page { padding-bottom: 0; }
.spotter-hero { margin-bottom: 24px; }
.spotter-hero h1 { margin: 0; }
.voice-card { height: 96px; }
.voice-card .voice-name { top: 16px; }
.voice-card .voice-wave { bottom: 12px; height: 32px; }
.feature-head,.feature-row { padding: 12px 16px; }
.feature-head { padding-block: 10px; }
.feature-row { min-height: 72px; }
.feature-row :deep(.session-mode-buttons) { width: 100%; max-width: 390px; --rc-control-height: 34px; }
.feature-row :deep(.session-mode-buttons button) { padding-block: 6px; }
.reference-panel { padding: 20px; }
.reference-panel h2 + p { margin: 6px 0 0; color: var(--rc-ink-muted); font-size: 12px; }
.feature-head { color: var(--rc-ink-muted); text-transform: none; }
.reference-metrics dt { text-transform: none; }
.reference-panel > .select-shell { margin-top: 20px; }
.reference-metrics { flex: 0; margin: 24px 0 20px; }
.reference-metrics div { min-height: 54px; flex: 0; }
.reference-metrics dt { font-size: 12px; }
.reference-metrics dd { font-size: 24px; }
.reference-status { margin-top: auto; font-size: 11px; }
.runtime-status { margin-block: 8px; font-size: 12px; }
@media(min-width:1200px) and (max-width:1350px) {
  .spotter-grid { grid-template-columns: minmax(0,1fr) 260px; gap: 16px; }
  .feature-head,.feature-row { grid-template-columns: minmax(130px,.65fr) 244px minmax(280px,1.5fr); gap: 12px; }
  .feature-control { gap: 24px; padding-left: 12px; }
  .reference-metrics { display: flex; }
}
@media(max-width:780px) { .voice-profile { grid-template-columns: 1fr; }.feature-row { padding: 16px; } }
// PIP-823: on a phone the empty middle column left a blank stripe under every title.
@include phone.touch {
@media (max-width: 780px) {
  .feature-row { grid-template-columns: minmax(0, 1fr) auto; gap: 12px; flex: none; min-height: 0; }
  .feature-note { grid-column: 1 / -1; min-height: 0; padding: 0; border: 0; }
  .feature-control:empty { display: none; }
  .feature-row :deep(.session-mode-picker) { padding: 0; border: 0; }
  .feature-row :deep(.session-mode-buttons) { --rc-control-height: 44px; }
}
}
@include phone.touch {
  .feature-row :deep(.session-mode-buttons button) {
    padding-inline: 3px; white-space: normal; min-width: 0;
    min-height: 44px; font-size: 13px; line-height: 1.2;
  }
  .feature-row :deep(.session-mode-buttons) { gap: 6px; max-width: none; }
  .feature-row :deep(.session-mode-buttons button:not(.is-active):not(:disabled)) { color: #d7d7de; }
  .reference-metrics dt, .reference-status { font-size: 13px; line-height: 1.35; }
  @media (max-width: 780px) {
    .feature-row { padding: 12px; row-gap: 6px; }
    .feature-row h3 { font-size: 15px; line-height: 1.3; }
  }
  @media (max-width: 359px) {
    .feature-row :deep(.session-mode-buttons button) { font-size: 12px; }
  }
}
</style>
