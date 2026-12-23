<script setup lang="ts">
// PIP-817 (owner 23/12, docs/wiki/product/2026-12-23-novita-regole.md): "Novità" inside Ctrl+K - three things to do, each
// with its own view. ← goes from a point to the list, and from the list to the commands.
import { computed, nextTick, onMounted } from 'vue'
import { ChevronRight, MapPin, Mic, Wrench } from '@lucide/vue'
import ControlKViewHeader from './ControlKViewHeader.vue'
import NewsReferences from './news/NewsReferences.vue'
import NewsStrategy from './news/NewsStrategy.vue'
import NewsTalk from './news/NewsTalk.vue'
import { useI18n } from '~/i18n'
import type { TalkKeyApi } from '~/services/news/talkView'
import type { TrackShapeApi } from '~/services/voice/trackShape'
import { noteFeatureUse } from '~/services/usage/featureUseNote'

const props = defineProps<{ api: (TalkKeyApi & TrackShapeApi & { overlayOpenReferences?: () => Promise<{ ok?: boolean } | null> }) | null | undefined, fresh: boolean, stationary: boolean }>()
const emit = defineEmits<{ back: [], hide: [], select: [action: string] }>()
const { t } = useI18n()
/** kept by the panel: Box passing in front takes this view away and gives it back where it was */
type Point = 'talk' | 'strategy' | 'references'
const point = defineModel<Point | null>('point', { default: null })
const points = [{ id: 'talk', icon: Mic }, { id: 'strategy', icon: Wrench }, { id: 'references', icon: MapPin }] as const
const title = computed(() => t(point.value ? `controlKNews.${point.value}.title` : 'controlKNews.title'))

function open(id: Point) {
  point.value = id
  noteFeatureUse({ event: 'news.point', point: points.findIndex(p => p.id === id) + 1 })
}
function back() {
  if (!point.value) { emit('back'); return }
  const from = point.value
  point.value = null
  void nextTick(() => emit('select', `news-${from}`))
}
onMounted(() => {
  if (point.value) return
  noteFeatureUse({ event: 'news.point', point: 0 })
  emit('select', 'news-talk')
})
defineExpose({ back })
</script>

<template>
  <section class="news" data-ck-news :data-point="point ?? 'list'" :aria-label="t('controlKNews.title')">
    <ControlKViewHeader :title="title" action="news-back" @back="back">
      <button v-if="!point" type="button" class="hide" data-overlay-wheel-action="news-hide" :title="t('controlKNews.hideTitle')" @click="emit('hide')">{{ t('controlKNews.hide') }}</button>
    </ControlKViewHeader>
    <div v-if="!point" class="points">
      <button v-for="p in points" :key="p.id" type="button" class="launcher-tool-button point" :data-overlay-wheel-action="`news-${p.id}`" @click="open(p.id)">
        <component :is="p.icon" :size="20" aria-hidden="true" /><span>{{ t(`controlKNews.${p.id}.title`) }}</span><ChevronRight :size="18" aria-hidden="true" />
      </button>
    </div>
    <NewsTalk v-else-if="point === 'talk'" :api="props.api" :fresh="fresh" :stationary="stationary" @select="emit('select', $event)" />
    <NewsStrategy v-else-if="point === 'strategy'" @done="back" @select="emit('select', $event)" />
    <NewsReferences v-else :api="props.api" :stationary="stationary" :moving="fresh && !stationary" @select="emit('select', $event)" />
  </section>
</template>

<style scoped>
.news { display: grid; align-content: start; gap: 10px; min-width: 0; font-size: 14px; }
.points { display: grid; gap: 8px; }
.news .point { display: flex; flex-direction: row; align-items: center; justify-content: flex-start; gap: 12px; width: 100%; height: 46px; min-height: 46px; padding: 0 12px; border-radius: 0; font-size: 14px; font-weight: 500; }
.point span { flex: 1; text-align: left; }
.hide { height: 32px; padding: 0 12px; border: 1px solid var(--rc-field-edge); border-radius: 0; background: var(--rc-surface-1); color: var(--rc-ink-label); font: inherit; font-size: 12px; cursor: pointer; }
.news :deep(.news-main) { display: flex; align-items: center; justify-content: center; width: 100%; height: 42px; min-height: 42px; border: 1px solid color-mix(in srgb, var(--rc-red) 50%, transparent); border-radius: 0; background: color-mix(in srgb, var(--rc-red) 10%, transparent); color: var(--rc-ink); font-size: 14px; font-weight: 600; }
.news :deep(.news-main:disabled) { border-color: var(--rc-field-edge); background: var(--rc-surface-1); color: var(--rc-ink-eyebrow); }
</style>
