<script setup lang="ts">
// PIP-813 (owner 21/12): what Sara understands now, while the talk key is held. Drawn in the overlays' window where
// Ctrl+K is anchored (desktop-app/runtime/voicePanel.js says when and which list); no focus, no mouse.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useOverlayRegionApi } from '~/composables/useOverlayRegionApi'
import { usePresentationVisibility } from '~/composables/usePresentationVisibility'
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
const shown = computed(() => visible.value && !voiceDemo.active)
watch(shown, value => { voicePanel.shown = value }, { immediate: true })
let off: (() => void) | undefined
onMounted(() => {
  load()
  off = getApi()?.onVoicePanel?.((state: { list?: string, corner?: string }) => {
    list.value = state?.list === 'stopped' ? 'stopped' : 'driving'
    corner.value = state?.corner ?? 'top-left'
  })
})
onBeforeUnmount(() => { off?.(); voicePanel.shown = false })
</script>

<template>
  <div class="voice-panel" :class="{ right: corner.endsWith('right'), bottom: corner.startsWith('bottom') }" data-testid="voice-panel">
    <svg width="0" height="0" class="defs" aria-hidden="true">
      <symbol id="vp-tyre" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="3.5" /></symbol>
      <symbol id="vp-can" viewBox="0 0 24 24"><path d="M5 8 3 5l3-2 2 3h10a2 2 0 0 1 2 2v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V10a2 2 0 0 1 1-2Z" /><path d="M10 6V3h7v3M8 11l8 6m0-6-8 6" /></symbol>
      <symbol id="vp-fuel" viewBox="0 0 24 24"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" /><path d="M3 21h12" /><rect x="6.5" y="6" width="5" height="4" rx=".5" /><path d="M14 9h2a2 2 0 0 1 2 2v6a1.5 1.5 0 0 0 3 0V8.5L18 5.5" /></symbol>
      <symbol id="vp-wrench" viewBox="0 0 24 24"><path d="M21.2 6.4a5.2 5.2 0 0 1-6.9 6.2L6.6 20.3a2.2 2.2 0 0 1-3.1-3.1l7.7-7.7A5.2 5.2 0 0 1 17.6 2.8l-3.4 3.4.4 2.9 2.9.4z" /><circle class="dot" cx="5.1" cy="18.7" r=".9" /></symbol>
      <symbol id="vp-gauge" viewBox="0 0 24 24"><path d="m12 14 4-4" /><path d="M3.34 19a10 10 0 1 1 17.32 0" /></symbol>
      <symbol id="vp-wall" viewBox="0 0 24 24"><path d="M3 11h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0a9 9 0 1 1 18 0m0 0v5a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3Z" /><path d="M21 16v2a4 4 0 0 1-4 4h-5" /></symbol>
    </svg>
    <div v-if="shown" class="card">
      <img :src="getPublicPath('/branding/auth/racercore-rc.svg')" alt="Racer Core">
      <ul class="list" :data-list="list">
        <li v-for="row in rows" :key="row.intent">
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
.defs {position:absolute}
symbol {fill:none;stroke:var(--rc-ink);stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.dot {fill:var(--rc-ink);stroke:none}
.card {box-sizing:border-box;width:max-content;max-width:452px;display:flex;align-items:center;gap:12px;padding:10px;background:var(--rc-overlay-card);border:1px solid var(--rc-field-edge);box-shadow:0 8px 24px var(--rc-overlay-shadow)}
.card > img {width:56px;height:28px;object-fit:contain;flex:0 0 auto}
.list {margin:0;padding:0 0 0 12px;list-style:none;border-left:1px solid var(--rc-surface-3);display:grid;gap:2px}
.list li {display:flex;align-items:center;gap:10px;box-sizing:border-box;height:30px;padding:0 14px 0 11px;font-size:15px;letter-spacing:.01em;color:var(--rc-overlay-ink);white-space:pre;background:var(--rc-overlay-row)}
.list li > span {display:block;line-height:1;padding-top:1px}
.list b {color:var(--rc-ink);font-weight:700}
.icon {width:16px;height:16px;flex:0 0 16px;opacity:.8}
</style>
