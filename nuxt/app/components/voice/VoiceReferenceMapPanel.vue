<script setup lang="ts">
// Owner 14/12 (PIP-801): the Voice lab's references on the track map. The track's centre line, edges and ACC's lap
// start come from the desktop app (desktop-app/runtime/trackMaps.js: the data stays out of the public frontend); without
// the desktop app the map says so and the list below works as before.
import { computed, ref, watch } from 'vue'
import TrackReferenceMap, { type MapReference } from '~/components/voice/TrackReferenceMap.vue'
import type { WorldPoint } from '~/services/voice/trackReferenceGeometry'

const props = defineProps<{
  track: string
  game: string
  variant: string | null
  references: ReadonlyArray<{ id: string, position: number, muted?: boolean }>
  selectedId: string | null
}>()
const emit = defineEmits<{ select: [id: string], add: [position: number], move: [id: string, position: number] }>()

interface TrackMapAnswer { status?: string, fallback?: boolean, rotationDeg?: number, splineOffsetM?: number, points?: WorldPoint[] }
interface DesktopTrackApi {
  hudOverlayGetTrackMap?: (track: string, sim: string, variant: string | null) => Promise<TrackMapAnswer>
  hudOverlayGetTrackEdges?: (track: string, sim: string, variant: string | null) => Promise<{ left: WorldPoint[], right: WorldPoint[] } | null>
}

const geometry = ref<{ centre: WorldPoint[], edges: { left: WorldPoint[], right: WorldPoint[] } | null, offsetM: number, rotationDeg: number } | null>(null)
const message = ref('')

defineExpose({ availability: computed(() => geometry.value ? 'ready' : message.value ? 'unavailable' : 'loading') })
let request = 0
async function load() {
  const ticket = ++request
  message.value = ''
  geometry.value = null
  const api = (globalThis as { electronAPI?: DesktopTrackApi }).electronAPI
  if (!api?.hudOverlayGetTrackMap) {
    message.value = "La mappa della pista è nell'app desktop: aprila dalla Suite."
    return
  }
  const track = props.track
  // (Sol 14/12: an answer for another game, variant or track that arrives late is ignored - never a wrong shape)
  const scope = JSON.stringify([props.track, props.game, props.variant])
  const current = () => ticket === request && scope === JSON.stringify([props.track, props.game, props.variant])
  try {
    const map = await api.hudOverlayGetTrackMap(track, props.game, props.variant)
    if (!current()) return
    if (map?.status !== 'available' || map.fallback || !map.points?.length) {
      message.value = `Nessuna sagoma per ${track}.`
      return
    }
    const edges = (await api.hudOverlayGetTrackEdges?.(track, props.game, props.variant)) ?? null
    if (!current()) return
    geometry.value = { centre: map.points, edges, offsetM: map.splineOffsetM ?? 0, rotationDeg: map.rotationDeg ?? 0 }
    message.value = map.splineOffsetM ? '' : 'Pista mai misurata: la posizione dei punti è approssimata di qualche metro.'
  } catch {
    if (!current()) return
    message.value = 'Mappa della pista non disponibile.'
  }
}
watch(() => [props.track, props.game, props.variant], load, { immediate: true })

// PIP-807 phase 4 (owner 16/12): no reference right after the line - the lap time (2.6 s) plus a margin, at a typical
// line speed of 250 km/h, about 210 m. A point there is placed before the line instead.
const LINE_ZONE_M = (2.6 + 0.4) * 250 / 3.6
const dots = computed<MapReference[]>(() => props.references.map((r, index) => ({
  id: r.id, muted: r.muted, n: index + 1, position: r.position, selected: r.id === props.selectedId,
})))
</script>

<template>
  <section class="reference-map" data-testid="voice-reference-map">
    <TrackReferenceMap v-if="geometry" :centre="geometry.centre" :edges="geometry.edges" :offset-m="geometry.offsetM"
      :rotation-deg="geometry.rotationDeg" :references="dots" :line-zone-m="LINE_ZONE_M"
      @select="id => emit('select', id)" @add="pos => emit('add', pos)" @move="(id, pos) => emit('move', id, pos)" />
    <p v-if="message" class="reference-map__note">{{ message }}</p>
  </section>
</template>

<style scoped>
.reference-map { margin: 12px 0; }
.reference-map__note { color: #8a8a8a; font-size: 12px; margin: 6px 0 0; }
</style>
