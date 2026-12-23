<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, shallowRef, watch } from 'vue'
import { Mic, Check } from '@lucide/vue'
import { useI18n } from '~/i18n'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { spotterIsEnglish } from '~/services/spotter/spotterRadioVoice'
import { orderAnswer } from '~/services/spotter/voiceAnswers'
import { voiceDemo as demo, resetDemo } from '~/services/spotter/voiceDemo'
import { voicePanelRows } from '~/services/spotter/voicePanel'


const props = defineProps<{ stationary: boolean }>()
const { t } = useI18n()
const binding = shallowRef<{ deviceLabel: string, key?: string, number?: number } | null>(null)
// the sentences in the language she listens in: her voice's
const { selectedVoice } = useSpotterVoiceSettings()
const lang = computed(() => spotterIsEnglish(selectedVoice.value) ? 'en' as const : 'it' as const)
const sentence = (intent: string) => [...voicePanelRows('driving', lang.value), ...voicePanelRows('stopped', lang.value)]
  .find(row => row.intent === intent)!.parts.map(part => part.text).join('')
// owner 16/12: a wheel's button can also be "press to open, press to close"; a keyboard key always is
const toggle = shallowRef(false)
const twice = computed(() => toggle.value || !!binding.value?.key)
const button = computed(() => binding.value?.key || String(binding.value?.number ?? ''))
const canTest = computed(() => props.stationary && demo.available && !!binding.value)
const failed = computed(() => ['failed','too_short','mic_unavailable','demo_retry','demo_silent','loading','unavailable','mic_open_pending','cancelled','skipped','playback_error','playback_timeout','missing_phrase','session_changed'].includes(demo.status))
type TalkModeApi = { spotterGetTalkMode?: () => Promise<{ talkMode?: string }> }
onMounted(async () => {
  void (window as Window & { electronAPI?: TalkModeApi }).electronAPI?.spotterGetTalkMode?.().then(r => { toggle.value = r?.talkMode === 'toggle' }).catch(() => {})
  binding.value = await (window as Window & {
    electronAPI?: { voiceQuestionBinding?: () => Promise<typeof binding.value> }
  }).electronAPI?.voiceQuestionBinding?.().catch(() => null) ?? null
})
watch(canTest, ok => { if (!ok && demo.active) resetDemo() })
onBeforeUnmount(() => { if (demo.active) resetDemo() })
</script>
<template>
  <div class="guide" data-testid="voice-intro">
    <div v-if="!demo.active" class="examples">
      <strong>{{ t('quickPanel.spotterSettings.intro.heading') }}</strong>
      <p>{{ t(toggle ? 'quickPanel.spotterSettings.intro.wheelToggle' : 'quickPanel.spotterSettings.intro.wheel') }}</p>
      <p>{{ t('quickPanel.spotterSettings.intro.keyboard') }}</p>
      <b>{{ t('quickPanel.spotterSettings.intro.examples') }}</b>
      <div v-for="k in ['box_no_tyres','box_litres','ck_fuel_full']" :key="k">•　{{ sentence(k) }}</div>
      <p>{{ t('quickPanel.spotterSettings.intro.all') }}</p>
    </div>
    <template v-else>
      <div><b class="badge">DEMO</b> {{ t('quickPanel.spotterSettings.intro.demo') }}</div>
      <div class="device"><span>{{ binding?.deviceLabel }}</span><strong>{{ binding?.key || t('commands.buttonNumber', { number: button }) }}</strong></div>
      <div class="step"><b>1</b>{{ t(binding?.key ? 'quickPanel.spotterSettings.intro.press' : toggle ? 'quickPanel.spotterSettings.intro.pressButton' : 'quickPanel.spotterSettings.intro.hold', { n: button }) }}</div>
      <div class="meter">{{ t('quickPanel.spotterSettings.intro.meter') }}
        <div><i v-for="n in 28" :key="n" :class="{ lit: demo.level * 28 >= n }" /></div>
      </div>
      <div class="step"><b>2</b>{{ t('quickPanel.spotterSettings.intro.ask') }}</div>
      <strong class="question">«{{ sentence('box_litres') }}»</strong>
      <div class="step"><b>3</b>{{ t(twice ? 'quickPanel.spotterSettings.intro.again' : 'quickPanel.spotterSettings.intro.release') }}</div>
      <div class="answer" :class="{ ok: demo.status === 'playback_ended' }" role="status">
        <template v-if="failed">{{ t('quickPanel.spotterSettings.intro.error') }}</template>
        <template v-else><span class="answer-label"><Check v-if="demo.status === 'playback_ended'" :size="14" /> {{ t('quickPanel.spotterSettings.intro.answer') }}</span>
          <strong>«{{ demo.said || orderAnswer('box_litres', { outcome: 'done', litres: 10 }, lang) }}»</strong></template>
      </div>
    </template>
    <button type="button" class="test" data-overlay-wheel-action="spotter-voice-test" :disabled="!canTest" @click="resetDemo(true)">
      <Mic :size="16" />{{ t(demo.active ? 'quickPanel.spotterSettings.intro.retry' : 'quickPanel.spotterSettings.intro.test') }}
    </button>
    <small v-if="!demo.active">{{ t(!binding ? 'quickPanel.spotterSettings.intro.bind' : canTest ? 'quickPanel.spotterSettings.intro.settings' : 'quickPanel.spotterSettings.intro.wait') }}</small>
  </div>
</template>
<style scoped>
.guide {display:grid;gap:10px;font:inherit;color:#ddd;line-height:1.28}
.examples {border:1px solid #ff002480;background:#ff00240f;padding:11px 12px;display:grid;gap:5px;color:white}
.examples p {margin:2px 0;color:#ddd}
.examples b {margin-top:5px}
strong {font-size:15px;color:white}
.test {display:flex;justify-content:center;align-items:center;gap:6px;color:white;font-size:14px;font-weight:900;font-style:italic;text-transform:uppercase;background:#e00023;border:none;height:40px;cursor:pointer}
.guide button.test:not(:disabled) {background:#e00023!important;border-radius:0!important;color:white}
.guide button.test[data-overlay-selected] {box-shadow:inset 0 0 0 4px #ff0,inset 0 0 0 8px #111!important}
.test:disabled {background:#393939;color:#ccc}
.badge {display:inline-block;background:#ff002429;border:1px solid #d02a48;padding:3px 7px;margin-right:5px;color:white}
.device,.step {display:flex;gap:9px;align-items:center;color:white}
.device {justify-content:space-between;padding-bottom:10px;border-bottom:1px solid #333}
.device span {overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:62%}
.step b {border-radius:50%;background:#27272c;width:22px;text-align:center;line-height:22px}
.meter,.question {margin-left:31px}
.meter div {display:flex;gap:3px;margin-top:6px}
.meter i {flex:1;background:#343439;height:11px}
.meter .lit {background:#22e583}
.answer {border:1px solid #444;padding:10px;min-height:65px}
.answer-label {display:flex;align-items:center;gap:6px}
.answer strong {display:block;margin-top:5px;font-size:17px}
.ok {background:#0b3526;border-color:#00ac64;color:#28ff94}
small {font-size:12px}
</style>
