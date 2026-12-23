<script setup lang="ts">
// Window "Novità" (owner 22/12): the voice orders need a button first, and it is chosen right here in three moments -
// "Imposta", a finger that presses the key, the key taken with its name on it (no microphone: it looked like "speak now"). Same capture as Impostazioni → Comandi. Held while
// speaking, unless the driver chose "press to open, press to close"; a keyboard key always works that way.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, Plus, Pointer } from '@lucide/vue'
import RcButton from '~/components/ui/RcButton.vue'
import { useKeyboardCapture } from '~/composables/useKeyboardCapture'
import { useWheelInputBridge } from '~/composables/useWheelInputBridge'
import { useI18n } from '~/i18n'
import { canBeginAutoCapture, commandErrorText } from '~/services/controls/commandCapture'

const { t } = useI18n()
const bridge = useWheelInputBridge()
const { state } = bridge
const { keyHint } = useKeyboardCapture(bridge)

const binding = computed(() => state.value.bindings.talkToSpotter)
const keyboard = computed(() => binding.value?.deviceId === 'keyboard:system')
/** What is written on the drawn key: the number of a wheel's button, the name of a keyboard's key. */
const cap = computed(() => {
  const b = binding.value
  if (!b) return ''
  return keyboard.value ? b.buttonLabel || String(b.button) : b.buttonLabel?.match(/\d+$/)?.[0] ?? b.buttonLabel ?? String(b.button + 1)
})
const name = computed(() => keyboard.value ? t('news.voice.key', { key: cap.value }) : /^\d+$/.test(cap.value) ? t('commands.buttonNumber', { number: cap.value }) : cap.value)
const toggle = ref(false)
const waiting = computed(() => state.value.capture?.action === 'talkToSpotter' && !state.value.capture.only)
const ready = computed(() => canBeginAutoCapture(state.value, bridge.testMode.value))
const noWheel = computed(() => !state.value.devices.some(d => d.kind !== 'keyboard' && d.deviceId !== 'keyboard:system'))
const tried = ref(false), chosen = ref(false)
const error = computed(() => tried.value && !waiting.value && !chosen.value ? commandErrorText(state.value.operation?.reason || state.value.lastError) : '')
const moment = computed(() => waiting.value ? 'listen' : binding.value ? 'set' : 'empty')
const title = computed(() => ({ empty: t('news.voice.empty'), listen: t('news.voice.listen'), set: chosen.value ? t('news.voice.done', { name: name.value }) : t('news.voice.yours', { name: name.value }) })[moment.value])
const line = computed(() => error.value || (moment.value === 'listen' ? keyHint.value || t(noWheel.value ? 'news.voice.noWheel' : 'news.voice.where')
  : moment.value === 'set' ? t(toggle.value || keyboard.value ? 'news.voice.toggle' : 'news.voice.hold') : t('news.voice.why')))
// done = a key saved while this card was listening
let before = '', asking = false
watch(waiting, (now, was) => { if (was && !now) chosen.value = !!binding.value && JSON.stringify(binding.value) !== before })

function choose() {
  tried.value = true; chosen.value = false
  before = JSON.stringify(binding.value)
  asking = true
  void Promise.resolve(bridge.beginCapture('talkToSpotter')).finally(() => { asking = false })
}
onMounted(() => {
  void Promise.resolve(bridge.start()).catch(() => {})
  const api = (window as Window & { electronAPI?: { spotterGetTalkMode?: () => Promise<{ talkMode?: string }> } }).electronAPI
  void api?.spotterGetTalkMode?.().then(r => { toggle.value = r?.talkMode === 'toggle' }).catch(() => {})
})
// closed before the desktop app answered "listening": the request is still on its way and is cancelled too (Astra 22/12)
onBeforeUnmount(() => { if (waiting.value || asking) void bridge.cancelCapture() })
</script>

<template>
  <div class="talk" :class="[moment, { chosen }]" data-talk-key>
    <span class="stage" aria-hidden="true">
      <i v-for="n in 3" :key="n" class="ring" />
      <span class="cap" :class="{ square: keyboard && moment === 'set' }">
        <Plus v-if="moment === 'empty'" :size="26" />
        <b v-else-if="moment === 'set'" :class="{ long: cap.length > 3 }">{{ cap }}</b>
      </span>
      <Pointer v-if="moment === 'listen'" class="finger" :size="38" :stroke-width="1.6" />
      <span v-if="moment === 'set'" class="tick"><Check :size="14" :stroke-width="3.5" /></span>
    </span>
    <p role="status"><strong>{{ title }}</strong><span :class="{ error }">{{ line }}</span></p>
    <RcButton v-if="waiting" compact @click="bridge.cancelCapture()">{{ t('news.voice.cancel') }}</RcButton>
    <RcButton v-else compact :variant="binding ? 'secondary' : 'primary'" :disabled="!ready" @click="choose">{{ t(binding ? 'news.voice.change' : 'news.voice.set') }}</RcButton>
  </div>
</template>

<style scoped>
.talk { --tone: var(--rc-field-edge); display: flex; align-items: center; gap: 20px; min-height: 116px; box-sizing: border-box; padding: 12px 20px 12px 12px; border: 1px solid var(--tone); background: var(--rc-surface-2); transition: border-color 200ms ease; }
.empty { --tone: var(--racing-race); }
.listen { --tone: var(--rc-wheel); }
.chosen { --tone: var(--rc-on); }
.stage { position: relative; display: grid; place-items: center; flex: 0 0 92px; height: 92px; }
/* the key: a round wheel button (or a square keyboard key) with a side that goes down when it is taken */
.cap { position: relative; display: grid; place-items: center; width: 54px; height: 54px; box-sizing: border-box; border: 2px solid var(--tone); border-radius: 50%; background: linear-gradient(var(--rc-key-top), var(--rc-key-bottom)); box-shadow: 0 5px 0 var(--rc-key-side); color: var(--rc-ink); }
.empty .cap { border-style: dashed; }
.cap.square { border-radius: 8px; }
.cap b { font-size: 22px; font-weight: 800; line-height: 1; }
.cap b.long { font-size: 12px; }
.ring { position: absolute; width: 54px; height: 54px; border: 2px solid var(--rc-wheel); border-radius: 50%; opacity: 0; }
.listen .ring { animation: ring 1.8s ease-out infinite; }
.listen .ring:nth-child(2) { animation-delay: .6s; }
.listen .ring:nth-child(3) { animation-delay: 1.2s; }
.listen .cap { animation: press 1.8s ease-in-out infinite; }
.finger { position: absolute; left: 41px; top: 42px; fill: var(--rc-surface-2); color: var(--rc-ink); animation: tap 1.8s ease-in-out infinite; }
.set .cap { border-color: var(--rc-on); }
.chosen .cap { background: var(--rc-on); color: var(--rc-on-ink); animation: taken 320ms ease-out; }
.tick { position: absolute; right: 12px; bottom: 10px; display: grid; place-items: center; width: 22px; height: 22px; border: 2px solid var(--rc-surface-2); border-radius: 50%; background: var(--rc-on); color: var(--rc-on-ink); }
.chosen .tick { background: var(--rc-ink); }
@keyframes ring { from { transform: scale(1); opacity: .8; } to { transform: scale(1.7); opacity: 0; } }
@keyframes press { 0%, 60%, 100% { transform: none; box-shadow: 0 5px 0 var(--rc-key-side); } 75% { transform: translateY(4px); box-shadow: 0 1px 0 var(--rc-key-side); } }
@keyframes tap { 0%, 60%, 100% { transform: translate(7px, 9px); } 75% { transform: none; } }
@keyframes taken { from { transform: translateY(5px) scale(.94); box-shadow: 0 0 0 var(--rc-key-side); } }
p { flex: 1; min-width: 0; margin: 0; }
strong { display: block; margin-bottom: 2px; color: var(--rc-ink); font-size: 18px; line-height: 1.3; }
.error { color: var(--rc-warning); }
@media (max-width: 560px) { .talk { flex-wrap: wrap; } }
@media (prefers-reduced-motion: reduce) { .listen .ring, .listen .cap, .finger, .chosen .cap { animation: none; } .listen .ring:first-child { opacity: .7; transform: scale(1.3); } }
</style>
