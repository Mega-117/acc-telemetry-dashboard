<script setup lang="ts">
// PIP-817 (rules N4-N6, states approved on 23/12): the talk key chosen here, the real list of sentences, and a rehearsal
// with the real voice where nothing happens in the game. One button, always in the same place.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Check, Mic, Plus, Pointer } from '@lucide/vue'
import VoiceCommandIcons from '~/components/spotter/VoiceCommandIcons.vue'
import RcButton from '~/components/ui/RcButton.vue'
import RcSegmented from '~/components/ui/RcSegmented.vue'
import SpotterFace from './SpotterFace.vue'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { useI18n } from '~/i18n'
import { talkView, type TalkKey, type TalkKeyApi } from '~/services/news/talkView'
import { heardRow, heardSentence, resetDemo, voiceDemo as demo } from '~/services/spotter/voiceDemo'
import { spotterIsEnglish } from '~/services/spotter/spotterRadioVoice'
import { voicePanelRows } from '~/services/spotter/voicePanel'

const props = defineProps<{ api: TalkKeyApi | null | undefined, fresh: boolean, stationary: boolean }>()
const emit = defineEmits<{ select: [action: string] }>()
const { t } = useI18n()
const { selectedVoice } = useSpotterVoiceSettings()
const lang = computed(() => spotterIsEnglish(selectedVoice.value) ? 'en' as const : 'it' as const)

const list = ref<'driving' | 'stopped'>('driving')
const lists = computed(() => [{ value: 'driving' as const, label: t('controlKNews.talk.driving'), action: 'news-talk-driving' }, { value: 'stopped' as const, label: t('controlKNews.talk.stopped'), action: 'news-talk-stopped' }])
const rows = computed(() => voicePanelRows(list.value, lang.value))
const words = (row: { parts: { text: string }[] }) => row.parts.map(p => p.text).join('')
const suggested = computed(() => rows.value.find(r => r.intent === (list.value === 'driving' ? 'box_litres' : 'ck_fuel_full'))!)

const key = shallowRef<TalkKey>({ binding: null, toggle: false, wheel: true, waiting: false, last: null })
const known = ref(false), justSet = ref(false), worked = ref(false)
let setTimer: ReturnType<typeof setTimeout> | undefined
function take(next: TalkKey | null | undefined) {
  if (!next) return
  if (key.value.waiting && !next.waiting && next.last?.outcome === 'saved') {
    justSet.value = true
    worked.value = false
    clearTimeout(setTimer)
    setTimer = setTimeout(() => { justSet.value = false }, 5000)
  }
  key.value = next
  known.value = true
}
const view = computed(() => talkView(key.value, demo, { fresh: props.fresh, stationary: props.stationary }))
const cap = computed(() => key.value.binding?.key ?? String(key.value.binding?.number ?? ''))
const twice = computed(() => key.value.toggle || !!key.value.binding?.key)
const heard = computed(() => demo.heard && ['answer', 'again'].includes(view.value.state) ? heardRow(demo.heard, lang.value) : null)
watch(heard, row => { if (row) list.value = row.list })
watch(() => demo.status, (status) => { if (status === 'playback_ended') worked.value = true; if (status === 'demo_start') justSet.value = false })

// rule N5: the talk key rehearses only while the card may rehearse; moving, or leaving, it gives real orders again
const rehearsing = computed(() => props.stationary && demo.available && !!key.value.binding && !key.value.waiting)
watch(rehearsing, on => { if (on !== demo.active) resetDemo(on) }, { immediate: true })
watch(() => demo.active, (active) => { if (!active && rehearsing.value) resetDemo(true) })

const texts = computed(() => {
  const s = view.value.state
  const line = s === 'hold' || s === 'think' ? '' : t(`controlKNews.talk.${s}.${twice.value && ['listen', 'again', 'unheard'].includes(s) ? 'twice' : 'line'}` as never)
  if (s === 'answer') return { title: `«${demo.said}»`, line: demo.heard ? t('controlKNews.talk.answer.line', { words: heardSentence(demo.heard, lang.value) }) : '' }
  return { title: t((s === 'hold' && twice.value ? 'controlKNews.talk.hold.twice' : `controlKNews.talk.${s}.title`) as never), line }
})
const good = computed(() => view.value.state === 'again' ? t('controlKNews.talk.works') : view.value.state === 'hold' && justSet.value ? t('controlKNews.talk.saved') : '')
const finger = computed(() => ['wait', 'hold', 'listen', 'again', 'unheard', 'unknown', 'loading', 'taken'].includes(view.value.state))
const dim = computed(() => ['empty', 'noWheel', 'wait', 'mic', 'broken', 'notSaved'].includes(view.value.state))

async function press() {
  if (view.value.button === 'cancel') take(await props.api?.overlayTalkKeyEnd?.('cancel').catch(() => null))
  else take(await props.api?.overlayTalkKeyBegin?.().catch(() => null))
}
let off: (() => void) | undefined
onMounted(async () => {
  off = props.api?.onOverlayTalkKey?.(take)
  take(await props.api?.overlayTalkKeyGet?.().catch(() => null))
  emit('select', 'news-talk-key')
})
onBeforeUnmount(() => {
  off?.()
  clearTimeout(setTimer)
  void props.api?.overlayTalkKeyEnd?.('left')
  if (demo.active) resetDemo()
})
</script>

<template>
  <div class="talk" data-news-talk :data-state="view.state">
    <VoiceCommandIcons />
    <div class="card" :class="[view.tone, view.state, { unknown: !known }]">
      <SpotterFace v-if="view.state === 'answer'" />
      <span v-else class="stage" aria-hidden="true">
        <span class="cap" :class="{ square: !!key.binding?.key && view.state !== 'wait' }">
          <Mic v-if="view.state === 'mic'" :size="22" />
          <template v-else-if="view.state === 'wait'" />
          <b v-else-if="cap" :class="{ long: cap.length > 2 }">{{ cap }}</b>
          <Plus v-else :size="24" />
        </span>
        <i v-if="view.state === 'hold' && justSet" class="tick"><Check :size="13" :stroke-width="4" /></i>
        <Pointer v-if="finger" class="finger" :size="36" :stroke-width="1.6" />
      </span>
      <div class="words" role="status" aria-live="polite">
        <span v-if="good" class="good"><Check :size="14" :stroke-width="3.5" />{{ good }}</span>
        <strong>{{ texts.title }}</strong>
        <p v-if="view.state === 'hold'">{{ t('controlKNews.talk.say') }} <b>«{{ words(suggested) }}»</b></p>
        <p v-else-if="texts.line">{{ texts.line }}</p>
        <span v-if="view.state === 'listen'" class="meter" aria-hidden="true"><i v-for="n in 26" :key="n" :class="{ lit: demo.level * 26 >= n }" /></span>
      </div>
      <RcButton v-if="view.button" compact class="act" :variant="view.button === 'set' ? 'primary' : 'secondary'" :disabled="!known || (view.button !== 'cancel' && !key.wheel)"
        data-overlay-wheel-action="news-talk-key" @click="press">{{ t(`controlKNews.talk.button.${view.button}`) }}</RcButton>
    </div>
    <!-- the switch keeps its own classes (v-rc-switch adds some): the dimming stays outside it -->
    <div :class="{ dim }"><RcSegmented v-model="list" class="lists" compact :options="lists" :aria-label="t('controlKNews.talk.title')" /></div>
    <ul :class="{ dim }">
      <li v-for="row in rows" :key="row.key" :class="{ hit: heard?.list === list && heard.key === row.key, sug: ['hold', 'listen', 'unheard'].includes(view.state) && !worked && row === suggested }">
        <svg aria-hidden="true"><use :href="`#vp-${row.icon}`" /></svg>
        <span><component :is="part.bold ? 'b' : 'span'" v-for="(part, i) in row.parts" :key="i">{{ part.text }}</component></span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.talk { display: grid; gap: 8px; min-width: 0; }
.card { --tone: var(--rc-wheel); display: flex; align-items: center; gap: 14px; box-sizing: border-box; height: 108px; padding: 0 12px; border: 1px solid var(--tone); background: color-mix(in srgb, var(--rc-field) 40%, transparent); transition: border-color 200ms ease; }
.card.unknown { visibility: hidden; }
.card.red { --tone: var(--racing-race); }
.card.green { --tone: var(--rc-success); }
.card.grey { --tone: var(--rc-field-edge); }
.stage { position: relative; flex: 0 0 54px; height: 54px; }
.cap { display: grid; place-items: center; width: 54px; height: 54px; box-sizing: border-box; border: 3px solid var(--tone); border-radius: 50%; background: var(--rc-surface-2); color: var(--rc-ink); }
.yellow .cap { box-shadow: 0 0 0 7px color-mix(in srgb, var(--rc-wheel) 15%, transparent); }
.wait .cap { animation: pulse 1.4s ease-in-out infinite; }
.red .cap { border: 2px dashed var(--tone); }
.grey .cap { color: var(--rc-ink-muted); }
.listen .cap, .think .cap { background: var(--rc-wheel); color: var(--rc-overlay-card); box-shadow: 0 0 0 7px color-mix(in srgb, var(--rc-wheel) 25%, transparent); }
.cap.square { border-radius: 9px; }
.cap b { font-size: 24px; font-weight: 800; line-height: 1; }
.cap b.long { max-width: 46px; overflow: hidden; font-size: 11px; text-overflow: ellipsis; }
.finger { position: absolute; left: 28px; top: 30px; fill: var(--rc-surface-2); color: var(--rc-ink); }
.tick { position: absolute; left: -5px; bottom: -3px; display: grid; place-items: center; width: 22px; height: 22px; box-sizing: border-box; border: 2px solid var(--rc-field); border-radius: 50%; background: var(--rc-success); color: var(--rc-on-ink); }
.words { flex: 1; min-width: 0; }
strong { display: block; color: var(--rc-ink); font-size: 16px; font-weight: 700; line-height: 1.25; }
.card:not(.answer) strong { white-space: nowrap; }
p { margin: 2px 0 0; color: var(--rc-overlay-ink); font-size: 13px; line-height: 1.35; }
p b { color: var(--rc-ink); font-weight: 700; white-space: nowrap; }
.good { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; color: var(--rc-success); font-size: 13px; font-weight: 700; }
.act { flex: 0 0 82px; box-sizing: border-box; justify-content: center; padding-right: 0; padding-left: 0; }
.meter { display: flex; gap: 3px; height: 11px; margin-top: 9px; }
.meter i { flex: 1; background: color-mix(in srgb, var(--rc-ink) 14%, transparent); }
.meter i.lit { background: var(--rc-success); }
.lists { box-sizing: border-box; width: 100%; }
.lists :deep(button) { flex: 1; }
ul, div:has(> .lists) { transition: opacity 200ms ease; }
.dim { opacity: .4; }
ul { display: grid; align-content: start; gap: 2px; min-height: 350px; margin: 0; padding: 0; list-style: none; }
li { display: flex; align-items: center; gap: 10px; box-sizing: border-box; height: 30px; padding: 0 11px; background: var(--rc-overlay-row); color: var(--rc-overlay-ink); font-size: 14px; }
li > span { overflow: hidden; white-space: pre; text-overflow: ellipsis; }
li b { color: var(--rc-ink); font-weight: 700; }
li svg { flex: 0 0 16px; width: 16px; height: 16px; opacity: .8; }
li.sug { box-shadow: inset 0 0 0 2px var(--rc-wheel); color: var(--rc-ink); }
li.hit { background: color-mix(in srgb, var(--rc-success) 26%, transparent); box-shadow: inset 3px 0 var(--rc-success); color: var(--rc-ink); }
@keyframes pulse { 50% { box-shadow: 0 0 0 11px color-mix(in srgb, var(--rc-wheel) 20%, transparent); } }
@media (prefers-reduced-motion: reduce) { .wait .cap { animation: none; } }
</style>
