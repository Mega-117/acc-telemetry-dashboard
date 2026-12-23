<script setup lang="ts">
// PIP-813 (owner 21/12): what Sara understands now, while the talk key is held. Drawn in the overlays' window where
// Ctrl+K is anchored (desktop-app/runtime/voicePanel.js says when and which list); no focus, no mouse.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import VoiceCommandIcons from '~/components/spotter/VoiceCommandIcons.vue'
import { useOverlayRegionApi } from '~/composables/useOverlayRegionApi'
import { usePresentationVisibility } from '~/composables/usePresentationVisibility'
import { controlKParts, fadeAway, handOver, stopHandOver, takePicture } from '~/composables/usePanelHandOver'
import { usePublicPath } from '~/composables/usePublicPath'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { spotterIsEnglish } from '~/services/spotter/spotterRadioVoice'
import { voiceDemo } from '~/services/spotter/voiceDemo'
import { voicePanel, voicePanelRows, type VoicePanelList } from '~/services/spotter/voicePanel'

definePageMeta({ layout: 'hud-overlay' })
// the language she listens in is her voice's (spotter-audio-runtime.vue), whatever the app's language
const { selectedVoice, load } = useSpotterVoiceSettings()
const { getPublicPath } = usePublicPath()
const getApi = useOverlayRegionApi()
const visible = usePresentationVisibility()
const list = ref<VoicePanelList>('driving')
const corner = ref('top-left')
const rows = computed(() => voicePanelRows(list.value, spotterIsEnglish(selectedVoice.value) ? 'en' : 'it'))
// the "Prova da fermo" of the voice guide lives inside Ctrl+K: there the panel stays away
const closing = ref(false)          // released: the program hides the place a moment later
const shown = computed(() => visible.value && !voiceDemo.active && !closing.value)
const fading = ref(false)
const card = ref<HTMLElement | null>(null)
// the mark as big as in the Ctrl+K it takes the place of (48 stopped, 40 driving); alone, as the last time
const logoWidth = ref(48)
const parts = () => card.value && { card: card.value, logo: card.value.querySelector<HTMLElement>('img'), content: card.value.querySelector<HTMLElement>('.list') }
watch(shown, async value => {
  // before the page changes: what is on screen now. voicePanel.shown hides Ctrl+K, or gives it its place back.
  const controlK = controlKParts(), mine = parts()
  const from = value ? controlK && takePicture(controlK) : mine && controlK ? takePicture(mine) : null
  if (value && controlK?.logo?.offsetWidth) logoWidth.value = controlK.logo.offsetWidth
  voicePanel.shown = value
  fading.value = !value && !!mine && !controlK && visible.value
  if (fading.value) { fadeAway(mine!.card, () => { fading.value = false }); return }
  await nextTick()
  if (shown.value !== value) return
  if (value) { const now = parts(); if (now) handOver(now, from) } else if (from && controlK?.card.isConnected) handOver(controlK, from)
}, { immediate: true })
watch(visible, value => { if (!value) { closing.value = false; fading.value = false } })
let off: (() => void) | undefined
onMounted(() => {
  load()
  off = getApi()?.onVoicePanel?.((state: { list?: string, corner?: string, closing?: boolean }) => {
    closing.value = state?.closing === true
    if (closing.value) return
    list.value = state?.list === 'stopped' || state?.list === 'answer' || state?.list === 'pressure' ? state.list : 'driving'
    corner.value = state?.corner ?? 'top-left'
  })
})
onBeforeUnmount(() => { off?.(); stopHandOver(); voicePanel.shown = false })
</script>

<template>
  <div class="voice-panel" :class="{ right: corner.endsWith('right'), bottom: corner.startsWith('bottom') }" data-testid="voice-panel">
    <VoiceCommandIcons />
    <div v-if="shown || fading" ref="card" class="card">
      <img :src="getPublicPath('/branding/auth/racercore-rc.svg')" alt="Racer Core" :style="{ width: `${logoWidth}px`, height: `${logoWidth / 2}px` }">
      <ul class="list" :data-list="list">
        <li v-for="row in rows" :key="row.key">
          <svg class="icon" aria-hidden="true"><use :href="`#vp-${row.icon}`" /></svg>
          <span><component :is="part.bold ? 'b' : 'span'" v-for="(part, i) in row.parts" :key="i">{{ part.text }}</component></span>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
/* the owner's approved draft of 21/12 (demo/esperimenti/comandi-vocali): 1:1 with Ctrl+K's card */
.voice-panel {position:absolute;inset:0;display:flex;align-items:flex-start;justify-content:flex-start;pointer-events:none}
.voice-panel.right {justify-content:flex-end}
.voice-panel.bottom {align-items:flex-end}
.card {position:relative;flex:0 0 auto;overflow:hidden;box-sizing:border-box;width:max-content;max-width:452px;display:flex;align-items:center;gap:12px;padding:10px;background:var(--rc-overlay-card);border:1px solid var(--rc-field-edge);box-shadow:0 8px 24px var(--rc-overlay-shadow)}
.card > img {object-fit:contain;flex:0 0 auto}
.list {flex:0 0 auto;align-self:flex-start;margin:0;padding:0 0 0 12px;list-style:none;border-left:1px solid var(--rc-surface-3);display:grid;gap:2px}
.list li {display:flex;align-items:center;gap:10px;box-sizing:border-box;height:30px;padding:0 14px 0 11px;font-size:15px;letter-spacing:.01em;color:var(--rc-overlay-ink);white-space:pre;background:var(--rc-overlay-row)}
.list li > span {display:block;line-height:1;padding-top:1px}
.list b {color:var(--rc-ink);font-weight:700}
.icon {width:16px;height:16px;flex:0 0 16px;opacity:.8}
</style>
