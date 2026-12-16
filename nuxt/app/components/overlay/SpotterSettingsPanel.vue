<script setup lang="ts">
// PIP-800 (owner 13/12): "Imposta spotter" - what Sara says, by group, and whether Box proposes the stops.
// Opened by the gear on the Spotter button (Ctrl+K → Avvisi vocali) as a whole-panel view, like Notifiche (owner 14/12:
// inside the voice column it was cut). "box, box" and the countdown are never here.
import { nextTick, onMounted, ref } from 'vue'
import { Info } from '@lucide/vue'
import SpotterVoiceGuide from './SpotterVoiceGuide.vue'
import { voiceDemo, resetDemo } from '~/services/spotter/voiceDemo'
defineProps<{ stationary?: boolean }>()
import ControlKViewHeader from './ControlKViewHeader.vue'
import { useI18n } from '~/i18n'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { SPOTTER_GROUPS, type SpotterGroupId } from '~/services/spotter/spotterGroups'

const emit = defineEmits<{ back: [], select: [action: string] }>()
const { t } = useI18n()
const { spotterGroups, setSpotterGroup, boxProposalsEnabled, setBoxProposalsEnabled } = useSpotterVoiceSettings()
const label = (id: SpotterGroupId) => t(`quickPanel.spotterSettings.groups.${id}` as never)
// PIP-801 (owner 14/12): the voice questions presented once - here, and this page opens by itself the first time the
// spotter is switched on (training-overlay). "Ho capito" hides it on later visits until the info button is pressed.
// PIP-807 (owner 16/12): the radio key - held while asking (default) or press to open, press to close.
type TalkModeApi = { spotterGetTalkMode?: () => Promise<{ talkMode?: string }>, spotterSetTalkMode?: (mode: string) => Promise<{ talkMode?: string }> }
const talkApi = () => (typeof window === 'undefined' ? undefined : (window as Window & { electronAPI?: TalkModeApi }).electronAPI)
const talkToggle = ref(false)
onMounted(() => { void talkApi()?.spotterGetTalkMode?.().then(r => { talkToggle.value = r?.talkMode === 'toggle' }).catch(() => {}) })
async function setTalkToggle(on: boolean) {
  const result = await talkApi()?.spotterSetTalkMode?.(on ? 'toggle' : 'hold').catch(() => null)
  talkToggle.value = (result?.talkMode ?? (on ? 'toggle' : 'hold')) === 'toggle'
}
const INTRO_KEY = 'acc.spotter.voiceIntroSeen'
const introSeen = ref(typeof window !== 'undefined' && window.localStorage.getItem(INTRO_KEY) === '1')
function showIntro() {
  introSeen.value = false
  void nextTick(() => emit('select', 'spotter-voice-test'))
}
function dismissIntro() {
  if (voiceDemo.active) { resetDemo(); return }
  void nextTick(() => emit('select', 'spotter-voice-info'))
  introSeen.value = true
  try { window.localStorage.setItem(INTRO_KEY, '1') } catch { /* private storage: shown again next time */ }
}
</script>

<template>
  <section class="spotter-settings" :aria-label="t('quickPanel.spotterSettings.title')">
    <ControlKViewHeader :title="t(voiceDemo.active ? 'quickPanel.spotterSettings.intro.test' : 'quickPanel.spotterSettings.title')"
      :action="introSeen ? 'spotter-settings-close' : 'spotter-voice-intro-ok'" @back="introSeen ? emit('back') : dismissIntro()">
      <button v-if="introSeen" type="button" class="spotter-settings__info" data-overlay-wheel-action="spotter-voice-info"
        :aria-label="t('quickPanel.spotterSettings.intro.title')" :title="t('quickPanel.spotterSettings.intro.title')" @click="showIntro">
        <Info :size="18" aria-hidden="true" />
      </button>
    </ControlKViewHeader>
    <SpotterVoiceGuide v-if="!introSeen" :stationary="!!stationary" />
    <ul v-if="introSeen">
      <li v-for="group in SPOTTER_GROUPS" :key="group.id">
        <span>{{ label(group.id) }}</span>
        <button type="button" role="switch" :aria-checked="spotterGroups[group.id]" :class="{ 'is-on': spotterGroups[group.id] }"
          :data-overlay-wheel-action="`spotter-group-${group.id}`" @click="setSpotterGroup(group.id, !spotterGroups[group.id])">
          {{ spotterGroups[group.id] ? 'ON' : 'OFF' }}
        </button>
      </li>
      <li class="spotter-settings__box">
        <span>{{ t('quickPanel.spotterSettings.boxProposals') }}</span>
        <button type="button" role="switch" :aria-checked="boxProposalsEnabled" :class="{ 'is-on': boxProposalsEnabled }"
          data-overlay-wheel-action="spotter-box-proposals" @click="setBoxProposalsEnabled(!boxProposalsEnabled)">
          {{ boxProposalsEnabled ? 'ON' : 'OFF' }}
        </button>
      </li>
      <li>
        <span>{{ t('quickPanel.spotterSettings.talkToggle') }}</span>
        <button type="button" role="switch" :aria-checked="talkToggle" :class="{ 'is-on': talkToggle }"
          data-overlay-wheel-action="spotter-talk-toggle" @click="setTalkToggle(!talkToggle)">
          {{ talkToggle ? 'ON' : 'OFF' }}
        </button>
      </li>
    </ul>
    <p v-if="introSeen">{{ t('quickPanel.spotterSettings.always') }}</p>
  </section>
</template>

<style scoped>
.spotter-settings { display: flex; flex-direction: column; gap: 5px; color: #d0d0d0; font-size: 13px; width: 100%; }
.spotter-settings__info { display: grid; place-items: center; width: 32px; height: 32px; border: 1px solid #ffffff30; background: #ffffff08; color: #eee; cursor: pointer; }
.spotter-settings__intro { display: flex; flex-direction: column; gap: 4px; padding: 7px 10px; border: 1px solid #ff002480; background: #ff00240f; }
.spotter-settings__intro p { margin: 0; }
.spotter-settings__intro ul.spotter-settings__examples { display: block; padding-left: 16px; list-style: disc; color: #fff; }
.spotter-settings__intro ul.spotter-settings__examples li { display: list-item; min-height: 0; border: 0; }
.spotter-settings__hint { color: #9a9a9a; font-size: 12px; }
.spotter-settings__intro button { align-self: flex-end; border: 1px solid #626262; background: #292929; color: #fff; padding: 6px 12px; cursor: pointer; }
.spotter-settings ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.spotter-settings li { display: grid; grid-template-columns: 1fr 64px; align-items: center; gap: 16px; min-height: 33px; border-bottom: 1px solid #333; }
.spotter-settings__box { margin-top: 6px; border-top: 1px solid #626262; }
.spotter-settings li button { height: 26px; border: 1px solid #626262; background: #292929; color: #d0d0d0; font: inherit; font-size: 10px; font-weight: 800; letter-spacing: 0.6px; cursor: pointer; }
.spotter-settings li button.is-on { background: #00e676; border-color: #00ff88; color: #052517; }
.spotter-settings p { margin: 0; color: #bfbfc4; font-size: 12px; line-height: 1.3; }
</style>
