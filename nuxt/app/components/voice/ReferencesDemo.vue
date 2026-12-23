<script setup lang="ts">
// PIP-817 (owner 23/12, rule N10): how a reference is made, shown on the real page - a hand does it, a yellow frame and one
// arrow say what to look at. It only draws: the page shows the scene it is told, nothing is created or saved, and the
// clicks never reach the page. Salta or Esc ends it at any moment.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { Pointer } from '@lucide/vue'
import SpotterFace from '~/components/overlay/news/SpotterFace.vue'
import RcButton from '~/components/ui/RcButton.vue'
import { usePublicPath } from '~/composables/usePublicPath'
import type { VoiceId } from '~/config/voiceCatalog'
import { useI18n } from '~/i18n'
import { calloutPlace, DEMO_CLICKS, DEMO_END, DEMO_HAND, DEMO_STEPS, DEMO_STILLS, demoScene, STILL_MS, type Box, type DemoScene, type DemoTarget } from '~/services/voice/referencesDemo'

const props = defineProps<{ root: HTMLElement, voice: VoiceId, phrase: string }>()
const emit = defineEmits<{ scene: [scene: DemoScene], started: [], finished: [], close: [] }>()
const { t } = useI18n()
const { getPublicPath } = usePublicPath()
const TIP = { w: 280, h: 88 }
const FIND: Record<Exclude<DemoTarget, 'away'>, string> = {
  track: '[data-ref-track]', map: '.reference-map', point: '[data-ref-id="refs-demo"] circle', phrase: '.reference-row.point textarea',
  listen: '.reference-listen', save: '.point-save', editor: '.reference-row.point', row: '.point-list button',
}
const now = ref(0), ended = ref(false)
const view = shallowRef({ w: window.innerWidth, h: window.innerHeight })
// the window's own bar stays clear and usable
const top = ref(0)
const boxes = shallowRef<Partial<Record<DemoTarget, Box>>>({})
const skipButton = ref<HTMLButtonElement | null>(null)
const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

const ease = (v: number) => { const x = Math.min(1, Math.max(0, v)); return x * x * (3 - 2 * x) }
const between = (from: number, to: number) => ease((now.value - from) / (to - from))
const cut = (b: Box, c = 14) => `M${b.x} ${b.y}H${b.x + b.w - c}L${b.x + b.w} ${b.y + c}V${b.y + b.h}H${b.x + c}L${b.x} ${b.y + b.h - c}Z`
function corners(b: Box, c = 14) {
  const l = Math.min(26, b.h / 3), r = b.x + b.w, d = b.y + b.h
  return `M${b.x} ${b.y + l}V${b.y}H${b.x + l}M${r - c - l} ${b.y}H${r - c}L${r} ${b.y + c}V${b.y + c + l}M${r} ${d - l}V${d}H${r - l}M${b.x + c + l} ${d}H${b.x + c}L${b.x} ${d - c}V${d - c - l}`
}
const grown = (b: Box, by: number): Box => ({ x: b.x - by, y: b.y - by, w: b.w + 2 * by, h: b.h + 2 * by })

const index = computed(() => ended.value ? -1 : DEMO_STEPS.findIndex(s => now.value >= s.from && now.value < s.to))
const target = computed(() => { const b = index.value >= 0 && boxes.value[DEMO_STEPS[index.value]!.target]; return b ? grown(b, 6) : null })
const showing = computed(() => {
  const s = DEMO_STEPS[index.value]
  return !s ? 0 : still ? 1 : between(s.from, s.from + 0.3) * (1 - between(s.to - 0.25, s.to))
})
const frame = computed(() => {
  const s = DEMO_STEPS[index.value], b = target.value
  if (!s || !b) return null
  const tip = calloutPlace(b, TIP, view.value), my = tip.y + TIP.h / 2
  const from = tip.side > 0 ? tip.x : tip.x + TIP.w, to = tip.side > 0 ? b.x + b.w + 8 : b.x - 8
  const at = Math.min(Math.max(my, b.y + 20), b.y + b.h - 20)
  const drawn = still ? 1 : between(s.from + 0.25, s.from + 0.65)
  return { tip, title: t(`controlKNews.demo.${s.text}`), corners: corners(grown(b, still ? 0 : (1 - between(s.from, s.from + 0.45)) * 14)), outline: cut(b), drawn,
    line: tip.side ? `M${from} ${my}H${(from + to) / 2}L${to + tip.side * Math.min(18, Math.abs(from - to) / 2)} ${at}H${to}` : '',
    head: tip.side ? `M${to + tip.side * 9} ${at - 8}L${to} ${at}L${to + tip.side * 9} ${at + 8}` : '' }
})
const done = computed(() => !ended.value && now.value >= DEMO_STEPS[2].to && now.value < DEMO_END ? boxes.value : null)
// the page behind: blurred like a window's backdrop, but lighter; what the step talks about stays sharp
const veil = computed(() => ended.value || still ? 1 : between(0.2, 0.6) * (1 - between(9.7, 10)))
const hole = computed(() => {
  const all = `M0 ${top.value}H${view.value.w}V${view.value.h}H0Z`, b = target.value, point = index.value === 2 ? boxes.value.point : null
  const dot = point ? `M${point.x + point.w / 2 - 30} ${point.y + point.h / 2}a30 30 0 1 0 60 0a30 30 0 1 0 -60 0Z` : ''
  return `path(evenodd, '${all}${b ? cut(b) : ''}${dot}')`
})
const centre = (name: DemoTarget): [number, number] => {
  const b = boxes.value[name]
  if (!b) { const m = name === 'point' ? boxes.value.map : null; return m ? [m.x + m.w / 2, m.y + m.h / 2] : [view.value.w * 0.55, view.value.h - 30] }
  if (name === 'phrase') {        // out of the box while the words are written
    const box = boxes.value.editor ?? b
    return [box.x + box.w * 0.6, Math.min(box.y + box.h + 36, view.value.h - 50)]
  }
  return [b.x + b.w * (name === 'track' ? 0.8 : 0.5), b.y + b.h * 0.5]
}
const hand = computed(() => {
  const next = DEMO_HAND.findIndex(([at]) => at > now.value)
  if (next < 1 || ended.value) return null
  const [a, from] = DEMO_HAND[next - 1]!, [b, to] = DEMO_HAND[next]!, k = between(a, b), p = centre(from), q = centre(to)
  return { x: p[0] + (q[0] - p[0]) * k, y: p[1] + (q[1] - p[1]) * k, press: DEMO_CLICKS.some(c => Math.abs(now.value - c) < 0.13) }
})
const ring = computed(() => {
  const at = DEMO_CLICKS.find(c => now.value >= c && now.value < c + 0.6)
  return at !== undefined && hand.value && !still ? { x: hand.value.x, y: hand.value.y, k: (now.value - at) / 0.6 } : null
})
const speaking = computed(() => !ended.value && demoScene(now.value).listening)
const say = computed(() => {
  const b = speaking.value ? boxes.value.editor : null
  return b && { left: `${Math.max(16, Math.min(b.x + b.w - 340, view.value.w - 356))}px`, top: `${b.y + b.h + 110 <= view.value.h ? b.y + b.h + 18 : Math.max(60, b.y - 98)}px` }
})

function measure() {
  const found: Partial<Record<DemoTarget, Box>> = {}
  for (const [name, selector] of Object.entries(FIND)) {
    const r = props.root.querySelector(selector)?.getBoundingClientRect()
    if (r?.width) found[name as DemoTarget] = { x: r.left, y: r.top, w: r.width, h: r.height }
  }
  boxes.value = found
  top.value = document.querySelector('.electron-titlebar')?.getBoundingClientRect().bottom ?? 0
  if (view.value.w !== window.innerWidth || view.value.h !== window.innerHeight) view.value = { w: window.innerWidth, h: window.innerHeight }
}

let raf = 0, began = 0, last = '', stepSeen = -1
let audio: HTMLAudioElement | null = null
let timer: ReturnType<typeof setTimeout> | undefined
function hush() { audio?.pause(); audio = null }
function draw(at: number) {
  const before = speaking.value
  now.value = at
  const scene = demoScene(at), key = JSON.stringify([scene.made, scene.editing, Math.round(scene.typed * props.phrase.length), scene.listening, scene.saved])
  if (key !== last) { last = key; emit('scene', scene) }
  if (scene.listening && !before && !still) {
    try { audio = new Audio(getPublicPath(`/voice/references/spa/vp_20260623164547833_001-${props.voice}.wav`)); void audio.play().catch(() => {}) } catch { /* no audio: the words are on screen */ }
  }
  if (index.value >= 0 && index.value !== stepSeen) {
    stepSeen = index.value
    // a small window: what the step talks about comes into view
    const el = props.root.querySelector<HTMLElement>(FIND[DEMO_STEPS[stepSeen]!.target]), r = el?.getBoundingClientRect()
    if (el && r?.width && (r.top < 40 || r.bottom > window.innerHeight)) el.scrollIntoView({ block: 'center' })
  }
  measure()
}
const tryButton = ref<{ $el: HTMLElement } | null>(null)
function finish() {
  ended.value = true
  hush()
  emit('finished')
  void nextTick(() => tryButton.value?.$el.focus())
}
function tick(at: number) {
  if (!ended.value) {
    draw(Math.max(0, (at - began) / 1000))
    if (now.value >= DEMO_END) finish()
  } else measure()
  raf = requestAnimationFrame(tick)
}
function picture(n: number) {
  if (n === DEMO_STILLS.length) { finish(); return }
  draw(DEMO_STILLS[n]!)
  requestAnimationFrame(measure)
  timer = setTimeout(() => picture(n + 1), STILL_MS)
}
function start() {
  cancelAnimationFrame(raf)
  clearTimeout(timer)
  ended.value = false
  last = ''
  stepSeen = -1
  emit('started')
  if (still) picture(0)
  else { began = performance.now(); raf = requestAnimationFrame(tick) }
}

// the page can be neither pressed nor typed in; it goes back exactly as it was, scroll and focus included
const shell = props.root.closest<HTMLElement>('.dashboard-layout') ?? props.root
const focused = document.activeElement as HTMLElement | null
const scrolled: [Element, number][] = []
function onKey(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.preventDefault()
  event.stopPropagation()
  emit('close')
}
onMounted(() => {
  for (let el: Element | null = props.root; el; el = el.parentElement) scrolled.push([el, el.scrollTop])
  shell.inert = true
  window.addEventListener('keydown', onKey, true)
  window.addEventListener('resize', measure)
  skipButton.value?.focus()
  start()
})
onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  clearTimeout(timer)
  hush()
  window.removeEventListener('keydown', onKey, true)
  window.removeEventListener('resize', measure)
  shell.inert = false
  for (const [el, top] of scrolled) el.scrollTop = top
  if (focused?.isConnected) focused.focus({ preventScroll: true })
})
</script>

<template>
  <Teleport to="body">
    <div class="refs-demo" data-refs-demo role="dialog" aria-modal="true" :aria-label="t('controlKNews.demo.aria')">
      <div class="veil" :style="{ opacity: veil, clipPath: hole }" />
      <svg :width="view.w" :height="view.h" aria-hidden="true">
        <g v-if="frame" :opacity="showing" fill="none" stroke="#ff0">
          <path :d="frame.outline" stroke="#ffffff45" />
          <path class="glow" :d="frame.corners" /><path :d="frame.corners" stroke-width="3" />
          <path :d="frame.line" pathLength="1" stroke-width="2.5" stroke-dasharray="1" :stroke-dashoffset="1 - frame.drawn" />
          <path v-if="frame.drawn > .9" :d="frame.head" stroke-width="3" />
        </g>
        <g v-if="done" fill="none" class="ok" stroke-width="3">
          <path v-if="done.row" :d="corners(grown(done.row, 5))" />
          <circle v-if="done.point" :cx="done.point.x + done.point.w / 2" :cy="done.point.y + done.point.h / 2" r="24" />
        </g>
        <circle v-if="ring" :cx="ring.x" :cy="ring.y" :r="8 + ring.k * 34" fill="none" stroke="#ff0" :stroke-width="3.5 * (1 - ring.k)" />
      </svg>
      <div v-if="!ended" class="tip" :style="frame ? { left: `${frame.tip.x}px`, top: `${frame.tip.y}px`, opacity: showing } : { right: '24px', bottom: '24px' }">
        <strong v-if="frame">{{ frame.title }}</strong>
        <span class="bars" aria-hidden="true"><i v-for="(s, i) in DEMO_STEPS" :key="s.text" :class="{ on: index === i, past: index > i || !!done }" /></span>
        <button ref="skipButton" type="button" @click="emit('close')">{{ t('controlKNews.demo.skip') }}</button>
      </div>
      <div v-if="say" class="say" :style="say"><SpotterFace :voice="voice" /><b>«{{ phrase }}»</b></div>
      <Pointer v-if="hand" class="hand" :size="58" :stroke-width="1.4" aria-hidden="true"
        :style="{ transform: `translate(${hand.x - 20}px, ${hand.y - 4}px) scale(${hand.press ? .86 : 1})` }" />
      <div v-if="ended" class="end">
        <strong>{{ t('controlKNews.demo.end') }}</strong>
        <div><RcButton @click="start">{{ t('controlKNews.demo.again') }}</RcButton><RcButton ref="tryButton" variant="primary" @click="emit('close')">{{ t('controlKNews.demo.try') }}</RcButton></div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.refs-demo { position: fixed; inset: 0; z-index: 9998; overflow: hidden; color: var(--rc-ink); font-family: inherit; pointer-events: none; }
.tip, .end { pointer-events: auto; }
.veil { position: absolute; inset: 0; background: color-mix(in srgb, var(--rc-key-top) 40%, transparent); backdrop-filter: blur(4px) brightness(1.2); }
svg { display: block; }
.refs-demo > svg { position: absolute; inset: 0; }
.glow { stroke-width: 6; opacity: .4; filter: blur(6px); }
.ok { stroke: var(--rc-success); }
.tip, .end { position: absolute; box-sizing: border-box; background: linear-gradient(135deg, var(--rc-key-top), var(--rc-key-bottom)); clip-path: polygon(0 0, calc(100% - 15px) 0, 100% 15px, 100% 100%, 15px 100%, 0 calc(100% - 15px)); }
.tip { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 8px 12px; width: 280px; height: 88px; padding: 12px 14px 10px 22px; border-left: 3px solid var(--rc-wheel); }
.tip:not(:has(strong)) { width: auto; height: auto; }
.tip strong, .end strong { font: italic 700 22px/1.1 'Racer Display', sans-serif; text-transform: uppercase; white-space: nowrap; }
.tip strong { grid-column: 1 / -1; }
.bars { display: flex; gap: 5px; }
.bars i { width: 30px; height: 3px; background: color-mix(in srgb, var(--rc-ink) 21%, transparent); transform: skewX(-24deg); }
.bars i.past { background: color-mix(in srgb, var(--rc-ink) 63%, transparent); }
.bars i.on { background: var(--rc-wheel); }
.tip button { padding: 5px 8px; border: 0; background: none; color: color-mix(in srgb, var(--rc-ink) 75%, transparent); font: inherit; font-size: 13px; cursor: pointer; }
.tip button:hover { color: var(--rc-ink); }
.tip button:focus-visible { outline: 2px solid var(--rc-ink); }
.say { position: absolute; display: flex; align-items: center; gap: 14px; box-sizing: border-box; width: 340px; min-height: 80px; padding: 10px 16px; border: 1px solid var(--rc-success); background: var(--rc-field); font-size: 16px; font-weight: 700; line-height: 1.3; }
.hand { position: absolute; top: 0; left: 0; fill: var(--rc-ink); color: var(--rc-overlay-card); filter: drop-shadow(0 4px 5px var(--rc-field)); transform-origin: 20px 4px; pointer-events: none; }
.end { top: 50%; left: 50%; display: grid; justify-items: center; gap: 26px; width: min(480px, calc(100vw - 32px)); padding: 38px 20px; border-top: 3px solid var(--rc-wheel); transform: translate(-50%, -50%); }
.end strong { font-size: 30px; }
.end div { display: flex; gap: 14px; }
</style>
