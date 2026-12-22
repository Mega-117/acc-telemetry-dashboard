<script setup lang="ts">
// Window "Novità" (owner 22/12): the Voice Lab's own minimap of Spa with the references every driver has. A dot goes round;
// at each reference a balloon says what Sara says there. The track's shape comes from the desktop app and stays out of the
// public frontend: without it, only the words above.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import TrackReferenceMap from '~/components/voice/TrackReferenceMap.vue'
import { useNewsTour } from '~/composables/useNewsTour'
import { useI18n } from '~/i18n'
import { onTheWay, REFS_TOUR, REFS_TRACK, RUN_MS, SPA_REFERENCES } from '~/services/news/refsTour'
import type { WorldPoint } from '~/services/voice/trackReferenceGeometry'

interface DesktopTrackApi {
  hudOverlayGetTrackMap?: (track: string, sim: string, variant: string | null) => Promise<{ status?: string, fallback?: boolean, rotationDeg?: number, splineOffsetM?: number, points?: WorldPoint[] }>
  hudOverlayGetTrackEdges?: (track: string, sim: string, variant: string | null) => Promise<{ left: WorldPoint[], right: WorldPoint[] } | null>
}

const { t } = useI18n()
const { frame, listeners } = useNewsTour(REFS_TOUR, SPA_REFERENCES.map((_, i) => i), [2])
const active = computed(() => SPA_REFERENCES[frame.value.step]!)
const dots = computed(() => SPA_REFERENCES.map(r => ({ id: String(r.n), n: r.n, position: r.position, selected: arrived.value && r.n === active.value.n })))

const car = ref(SPA_REFERENCES[0]!.position)
const arrived = ref(true)
let raf = 0
watch(active, (to, from) => {
  cancelAnimationFrame(raf)
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { car.value = to.position; return }
  arrived.value = false
  const start = performance.now()
  const step = (now: number) => {
    const done = Math.min(1, Math.max(0, now - start) / RUN_MS)
    car.value = onTheWay(from.position, to.position, done)
    if (done < 1) raf = requestAnimationFrame(step)
    else arrived.value = true
  }
  raf = requestAnimationFrame(step)
})

const map = ref<{ centre: WorldPoint[], edges: { left: WorldPoint[], right: WorldPoint[] } | null, offsetM: number, rotationDeg: number } | null>(null)
onMounted(async () => {
  const api = (window as Window & { electronAPI?: DesktopTrackApi }).electronAPI
  try {
    const shape = await api?.hudOverlayGetTrackMap?.(REFS_TRACK.track, REFS_TRACK.game, null)
    if (shape?.status !== 'available' || shape.fallback || !shape.points?.length) return
    const edges = await api?.hudOverlayGetTrackEdges?.(REFS_TRACK.track, REFS_TRACK.game, null) ?? null
    map.value = { centre: shape.points, edges, offsetM: shape.splineOffsetM ?? 0, rotationDeg: shape.rotationDeg ?? 0 }
  } catch { /* the words stay */ }
})
onBeforeUnmount(() => cancelAnimationFrame(raf))

const SIDE = 215, W = 220, H = 110, GAP = 27
const box = computed(() => {
  const { say, lower } = active.value
  if (say === 'down') return { x: -W / 2, y: GAP, tip: 'M0 14 l-9 14 h18 Z' }
  return say === 'right' ? { x: GAP, y: lower - H / 2, tip: 'M14 0 l14 -9 v18 Z' } : { x: -GAP - W, y: lower - H / 2, tip: 'M-14 0 l-14 -9 v18 Z' }
})
</script>

<template>
  <div class="refs" data-refs-tour v-on="listeners">
    <p>{{ t('news.refs.text') }}</p>
    <div v-if="map" class="map" role="img" :aria-label="t('news.refs.aria')">
      <TrackReferenceMap view-only :side-room="SIDE" :centre="map.centre" :edges="map.edges" :offset-m="map.offsetM"
        :rotation-deg="map.rotationDeg" :references="dots">
        <template #default="{ at }">
          <circle v-if="!arrived && at(car)" class="car" :cx="at(car)![0]" :cy="at(car)![1]" r="8" />
          <template v-for="xy in [at(active.position)]" :key="String(xy)">
            <g v-if="arrived && xy" class="say" :transform="`translate(${xy[0]} ${xy[1]})`">
              <path :d="box.tip" />
              <foreignObject :x="box.x" :y="box.y" :width="W" :height="H">
                <div class="words" :class="active.say"><span>{{ t(`news.refs.says.p${active.n}`) }}</span></div>
              </foreignObject>
            </g>
          </template>
        </template>
      </TrackReferenceMap>
    </div>
  </div>
</template>

<style scoped lang="scss">
.refs { display: grid; gap: 12px; }
p { margin: 0; }
.map { border: 1px solid var(--rc-field-edge); }
.map :deep(.track-ref-map__road), .map :deep(.track-ref-map__band) { stroke: var(--rc-ink-eyebrow); }
.map :deep(.track-ref-map__road) { fill: var(--rc-ink-eyebrow); stroke-width: 2; }
.car { fill: var(--rc-ink); stroke: var(--racing-race); stroke-width: 3; }
.say { animation: say .18s ease-out; }
.say path { fill: var(--rc-ink); }
.words { display: flex; align-items: center; height: 100%; }
.words.left { justify-content: flex-end; }
.words.down { align-items: flex-start; justify-content: center; }
.words span { padding: 8px 14px; border-radius: 4px; background: var(--rc-ink); color: var(--rc-key-side); font-size: 18px; font-weight: 700; line-height: 1.25; }
@keyframes say { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .say { animation: none; } }
</style>
