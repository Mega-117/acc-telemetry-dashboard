<script setup lang="ts">
// User 28/11: Tutorial window from the user menu. The ACC videos, a short text each. The YouTube
// player (privacy-enhanced, no cookies) loads only when the driver presses play, like the landing.
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { Play, X } from '@lucide/vue'
import { useI18n } from '~/i18n'
import { TUTORIAL_VIDEOS, tutorialEmbedUrl, tutorialThumbnailUrl, tutorialWatchUrl } from '~/services/tutorial/tutorialVideos'

const { t } = useI18n()
const emit = defineEmits<{ close: [] }>()

const props = defineProps<{ initialVideo?: (typeof TUTORIAL_VIDEOS)[number]['key'] }>()
const selected = ref(Math.max(0, TUTORIAL_VIDEOS.findIndex(video => video.key === props.initialVideo)))
const playing = ref(false)
const failedThumbnail = ref<string>()
const current = computed(() => TUTORIAL_VIDEOS[selected.value]!)
const embed = computed(() => {
  const url = tutorialEmbedUrl(current.value.youtubeId)
  if (!url || !playing.value || !/^https?:$/.test(location.protocol)) return url
  return url + '&origin=' + encodeURIComponent(location.origin)
})

// Only the Play button mounts the frame. Ask the loaded player once, never on a timer
// or a state change, so a deliberate pause is respected.
function startVideo(event: Event) {
  const frame = event.currentTarget as HTMLIFrameElement
  frame.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), 'https://www.youtube-nocookie.com')
}
const thumb = computed(() => tutorialThumbnailUrl(current.value.youtubeId))
const watch = computed(() => tutorialWatchUrl(current.value.youtubeId))

function choose(index: number) {
  selected.value = index
  playing.value = false
  // On narrow layouts the player is above the list.
  if (dialog.value && dialog.value.scrollTop > 0) dialog.value.scrollTop = 0
}
const dialog = ref<HTMLElement | null>(null)
let opener: HTMLElement | null = null
onMounted(() => {
  opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  dialog.value?.focus()
})
onBeforeUnmount(() => opener?.focus({ preventScroll: true }))
</script>

<template>
  <Teleport to="body">
    <div class="tu-backdrop" @click.self="emit('close')">
      <div ref="dialog" class="tu-modal" role="dialog" aria-modal="true" aria-labelledby="tu-title" tabindex="-1" @keydown.esc="emit('close')">
        <header>
          <div><span class="eyebrow">{{ t('tutorial.eyebrow') }}</span><h2 id="tu-title">{{ t('tutorial.title') }}</h2></div>
          <button type="button" class="modal-close" :aria-label="t('tutorial.close')" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
        </header>
        <div class="tu-body">
          <ol class="tu-list">
            <li v-for="(video, i) in TUTORIAL_VIDEOS" :key="video.key">
              <button type="button" :class="{ 'is-active': i === selected }" :aria-current="i === selected ? 'true' : undefined" @click="choose(i)">
                <span class="tu-num">{{ i + 1 }}</span>{{ t(`tutorial.videos.${video.key}.title`) }}
              </button>
            </li>
          </ol>
          <section class="tu-view">
            <div class="tu-player">
              <iframe v-if="playing && embed" :src="embed" @load.once="startVideo" :title="t(`tutorial.videos.${current.key}.title`)"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" />
              <button v-else type="button" class="tu-poster" :aria-label="t('tutorial.play')" @click="playing = true">
                <img v-if="thumb && thumb !== failedThumbnail" :key="thumb" :src="thumb" alt="" loading="lazy" @error="failedThumbnail = thumb ?? undefined">
                <span class="tu-play"><Play :size="28" aria-hidden="true" /></span>
              </button>
            </div>
            <h3>{{ t(`tutorial.videos.${current.key}.title`) }}</h3>
            <p>{{ t(`tutorial.videos.${current.key}.text`) }}</p>
            <a v-if="watch" class="tu-link" :href="watch" target="_blank" rel="noopener">{{ t('tutorial.openYoutube') }}</a>
          </section>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-modal' as modal;
.tu-backdrop { position: fixed; inset: 0; z-index: 3200; display: grid; place-items: center; padding: 24px; @include modal.backdrop; }
:global(body:has(.electron-titlebar)) .tu-backdrop { top: 36px; }
.tu-modal { width: min(980px, 100%); max-height: calc(100vh - 80px); overflow: auto; padding: 26px; border: 1px solid var(--rc-section-line); @include modal.panel; color: var(--rc-ink); outline: none; }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 18px; }
.eyebrow { display: block; margin-bottom: 6px; color: var(--rc-ink-eyebrow); font-size: 11px; letter-spacing: 1.5px; font-weight: 500; text-transform: uppercase; }
h2 { margin: 0; font: italic 700 24px/1.2 'Racer Display', sans-serif; text-transform: uppercase; }
.modal-close { display: grid; place-items: center; width: 44px; height: 44px; flex: none; border: 1px solid var(--rc-section-line); background: transparent; color: #ffffffc7; cursor: pointer; }
.modal-close:hover { color: var(--rc-ink); border-color: #ffffffa6; background: #ffffff12; }
.tu-body { display: grid; grid-template-columns: minmax(210px, 28%) minmax(0, 1fr); gap: 22px; }
.tu-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; align-content: start; }
.tu-list button { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 12px; border: 1px solid transparent; background: transparent; color: #ffffffc7; font: 500 13.5px/1.3 var(--rc-font-body); text-align: left; cursor: pointer; }
.tu-list button:hover { background: #ffffff0d; color: var(--rc-ink); }
.tu-list button.is-active { border-color: var(--rc-red); background: #ff00240f; color: var(--rc-ink); }
.tu-num { display: grid; place-items: center; width: 22px; height: 22px; flex: none; border: 1px solid var(--rc-field-edge); font-size: 11px; }
.tu-view { min-width: 0; }
.tu-player { position: relative; aspect-ratio: 16 / 9; background: #000; border: 1px solid var(--rc-section-line); }
.tu-player iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
.tu-poster { position: absolute; inset: 0; padding: 0; border: 0; background: repeating-linear-gradient(130deg, transparent 0 42px, #ffffff08 43px 44px), radial-gradient(ellipse at bottom, #420716, #09090b 78%); cursor: pointer; }
.tu-poster img { width: 100%; height: 100%; object-fit: cover; opacity: .82; }
.tu-poster:hover img { opacity: 1; }
.tu-play { position: absolute; left: 50%; top: 50%; display: grid; place-items: center; width: 64px; height: 64px; transform: translate(-50%, -50%); background: var(--rc-red); color: var(--rc-ink); }
h3 { margin: 16px 0 6px; font: 600 16px/1.3 var(--font-primary); }
p { margin: 0; color: var(--rc-ink-check); font-size: 13.5px; line-height: 1.55; }
.tu-link { display: inline-block; margin-top: 10px; color: var(--rc-edge-hover); font-size: 12.5px; }
.tu-link:hover { color: var(--rc-ink); }
@media (max-width: 760px) {
  .tu-backdrop { padding: 12px; }
  .tu-modal { max-height: calc(100dvh - 60px); padding: 16px; }
  .tu-body { grid-template-columns: minmax(0,1fr); gap: 16px; }
  .tu-view { grid-row: 1; }
  .tu-list button { min-height: 44px; }
  header { margin-bottom: 12px; }
}
.tu-modal { display: flex; flex-direction: column; overflow: hidden; min-width: 0; }
header { flex: none; }
.tu-body { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.modal-close { flex: none; width: 44px; height: 44px; }
.tu-list button { min-height: 44px; }
</style>
