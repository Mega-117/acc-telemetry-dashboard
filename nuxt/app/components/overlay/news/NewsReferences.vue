<script setup lang="ts">
// PIP-817 (rule N8): how a reference is made, in three moments that follow one another, and the way to the page where it
// is really done - the desktop window, on the references, with its demonstration.
import { computed, onMounted, ref } from 'vue'
import { Pointer } from '@lucide/vue'
import TrackReferenceMap from '~/components/voice/TrackReferenceMap.vue'
import SpotterFace from './SpotterFace.vue'
import { useNewsTour } from '~/composables/useNewsTour'
import { useI18n } from '~/i18n'
import { REFS_TRACK, SPA_REFERENCES } from '~/services/news/refsTour'
import { loadTrackShape, type TrackShape, type TrackShapeApi } from '~/services/voice/trackShape'

const props = defineProps<{ api: (TrackShapeApi & { overlayOpenReferences?: () => Promise<{ ok?: boolean } | null> }) | null | undefined, stationary: boolean, moving: boolean }>()
const emit = defineEmits<{ select: [action: string] }>()
const { t } = useI18n()
const NEW = 4
const FRAMES = [{ step: 0, ms: 1100 }, { step: 0, ms: 900, tap: true }, ...Array.from({ length: 12 }, (_, i) => ({ step: 1, ms: i === 11 ? 1300 : 110, typed: (i + 1) / 12 })), { step: 2, ms: 3800, typed: 1 }] as { step: number, ms: number, tap?: boolean, typed?: number }[]
const { frame } = useNewsTour(FRAMES, [0, 2, FRAMES.length - 1], [0, FRAMES.length - 2, FRAMES.length - 1], true)
const phrase = computed(() => t(`news.refs.says.p${NEW}`))
const typed = computed(() => phrase.value.slice(0, Math.round((frame.value.typed ?? 0) * phrase.value.length)))
const made = computed(() => frame.value.step > 0)
const dots = computed(() => SPA_REFERENCES.filter(r => made.value || r.n !== NEW).map(r => ({ id: String(r.n), n: r.n, position: r.position, selected: r.n === NEW })))
const place = SPA_REFERENCES[NEW - 1]!.position
const map = ref<TrackShape | null>(null)
const asked = ref(false)
async function open() {
  asked.value = true
  try { await props.api?.overlayOpenReferences?.() } finally { setTimeout(() => { asked.value = false }, 1500) }
}
onMounted(async () => {
  emit('select', 'news-open-references')
  map.value = await loadTrackShape(props.api, REFS_TRACK.track, REFS_TRACK.game)
})
</script>

<template>
  <div class="references" data-news-references>
    <p class="caption"><b>{{ frame.step + 1 }}.</b> {{ t(`controlKNews.references.step${frame.step + 1}` as never) }}</p>
    <div class="map" aria-hidden="true">
      <TrackReferenceMap v-if="map" view-only :side-room="60" :centre="map.centre" :edges="map.edges" :offset-m="map.offsetM" :rotation-deg="map.rotationDeg" :references="dots">
        <template #default="{ at }">
          <g v-for="xy in [at(place)]" :key="String(xy)">
            <g v-if="xy && frame.step === 0" :transform="`translate(${xy[0]} ${xy[1]})`">
              <circle r="26" class="ring" :class="{ tap: frame.tap }" />
              <Pointer class="hand" :class="{ tap: frame.tap }" :size="76" :x="-26" :y="-8" :stroke-width="1.5" />
            </g>
            <circle v-if="xy && frame.step === 2" class="now" :cx="xy[0]" :cy="xy[1]" r="26" />
          </g>
        </template>
      </TrackReferenceMap>
    </div>
    <!-- the voice takes the place of the words written: never over the track -->
    <div v-if="frame.step === 2" class="field said" aria-hidden="true"><SpotterFace :size="34" /><span>«{{ phrase }}»</span></div>
    <div v-else class="field" :class="{ empty: !typed }" aria-hidden="true">{{ typed || t('controlKNews.references.field') }}<i v-if="frame.step === 1" /></div>
    <button type="button" class="launcher-tool-button news-main" data-overlay-wheel-action="news-open-references" :disabled="moving || asked" @click="open">{{ t(moving ? 'controlKNews.references.stop' : 'controlKNews.references.open') }}</button>
  </div>
</template>

<style scoped>
.references { display: grid; gap: 10px; min-width: 0; }
.caption { margin: 0; color: var(--rc-overlay-ink); font-size: 14px; line-height: 1.4; }
.caption b { color: var(--rc-ink); }
.map { position: relative; height: 210px; border: 1px solid var(--rc-field-edge); background: var(--rc-overlay-card); overflow: hidden; }
.map :deep(svg.track-ref-map__svg), .map :deep(.track-ref-map > svg) { width: 100%; height: 208px; }
.map :deep(.track-ref-map__road), .map :deep(.track-ref-map__band) { stroke: var(--rc-ink-eyebrow); }
.map :deep(.track-ref-map__road) { fill: var(--rc-ink-eyebrow); stroke-width: 2; }
.ring { fill: color-mix(in srgb, var(--rc-wheel) 13%, transparent); stroke: var(--rc-wheel); stroke-width: 4; transition: r 200ms ease; }
.ring.tap { r: 38px; }
.hand { color: var(--rc-ink); fill: var(--rc-key-bottom); transition: transform 200ms ease; }
.hand.tap { transform: scale(.88); }
.now { fill: none; stroke: var(--rc-success); stroke-width: 5; }
.field { display: flex; align-items: center; box-sizing: border-box; height: 52px; padding: 0 12px; overflow: hidden; border: 1px solid color-mix(in srgb, var(--rc-ink) 31%, transparent); background: var(--rc-overlay-shadow); color: var(--rc-ink); font-size: 14px; white-space: nowrap; }
.field.said { gap: 14px; border-color: var(--rc-success); font-weight: 600; line-height: 1.25; white-space: normal; }
.field.empty { color: var(--rc-ink-quiet); }
.field i { width: 1px; height: 18px; margin-left: 2px; background: currentColor; }
@media (prefers-reduced-motion: reduce) { .ring, .hand { transition: none; } }
</style>
