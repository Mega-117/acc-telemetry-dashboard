<script setup lang="ts">
// PIP-817 (rule N7): what Box does in a race, told by a film that runs by itself over a picture of the game. Nothing here
// can be pressed but "Ho capito": in a practice there is nothing to do.
import { computed, onMounted } from 'vue'
import BoxTourPanel from '~/components/news/BoxTourPanel.vue'
import SpotterFace from './SpotterFace.vue'
import { useNewsTour } from '~/composables/useNewsTour'
import { usePublicPath } from '~/composables/usePublicPath'
import { useI18n } from '~/i18n'
import { RACE_FILM, RACE_FILM_START } from '~/services/news/boxTour'

const emit = defineEmits<{ done: [], select: [action: string] }>()
const { t } = useI18n()
const { getPublicPath } = usePublicPath()
const { frame } = useNewsTour(RACE_FILM, RACE_FILM_START, RACE_FILM_START, true)
const scenes = ['grid', 'race', 'stop'] as const
const says = computed(() => frame.value.says && { you: frame.value.says === 'yes', text: t(frame.value.says === 'ask' ? 'controlKNews.strategy.ask' : `news.box.says.${frame.value.says}`) })
onMounted(() => emit('select', 'news-done'))
</script>

<template>
  <div class="strategy" data-news-strategy>
    <p class="lead"><b>{{ t('controlKNews.strategy.lead') }}</b> {{ t('controlKNews.strategy.now') }}</p>
    <div class="film" aria-hidden="true">
      <img :src="getPublicPath('/images/news/race-scene.jpg')" alt="">
      <em>{{ t('controlKNews.strategy.example') }}</em>
      <div class="panel"><BoxTourPanel :frame="frame" /></div>
      <p v-if="says" class="sub" :class="{ you: says.you }"><SpotterFace v-if="!says.you" :size="34" /><b v-else>{{ t('news.box.you') }}</b><span>«{{ says.text }}»</span></p>
    </div>
    <ol aria-hidden="true"><li v-for="(s, i) in scenes" :key="s" :class="{ on: frame.step === i, past: frame.step > i }">{{ t(`controlKNews.strategy.${s}`) }}</li></ol>
    <p class="caption">{{ t(`controlKNews.strategy.${scenes[frame.step]}Text` as never) }}</p>
    <button type="button" class="launcher-tool-button news-main" data-overlay-wheel-action="news-done" @click="emit('done')">{{ t('controlKNews.gotIt') }}</button>
  </div>
</template>

<style scoped>
.strategy { display: grid; gap: 10px; min-width: 0; }
p { margin: 0; }
.lead { color: var(--rc-overlay-ink); font-size: 14px; line-height: 1.4; }
.lead b { color: var(--rc-ink); }
.film { position: relative; height: 262px; overflow: hidden; border: 1px solid var(--rc-field-edge); background: var(--rc-overlay-card); }
.film > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.film > em { position: absolute; top: 10px; right: 10px; padding: 4px 9px; border: 1px solid color-mix(in srgb, var(--rc-ink) 31%, transparent); background: color-mix(in srgb, var(--rc-field) 80%, transparent); color: var(--rc-ink); font-size: 12px; font-style: normal; font-weight: 600; }
.panel { position: absolute; top: 10px; left: 10px; box-sizing: border-box; width: 380px; padding: 14px; border: 1px solid var(--rc-field-edge); background: var(--rc-overlay-card); box-shadow: 0 12px 40px var(--rc-field); color: var(--rc-overlay-ink); transform: scale(.51); transform-origin: 0 0; }
.sub { position: absolute; right: 10px; bottom: 10px; left: 10px; display: flex; align-items: center; gap: 14px; box-sizing: border-box; min-height: 52px; padding: 7px 14px; background: color-mix(in srgb, var(--rc-field) 87%, transparent); color: var(--rc-ink); font-size: 14px; font-weight: 600; line-height: 1.3; }
.sub.you { background: var(--rc-driver-line); }
.sub.you b { color: var(--rc-ink-muted); }
ol { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 0; padding: 0; list-style: none; }
li { padding-top: 7px; border-top: 3px solid var(--rc-field-edge); color: var(--rc-ink-quiet); font-size: 13px; font-weight: 600; }
li.past { border-color: color-mix(in srgb, var(--rc-red) 44%, transparent); }
li.on { border-color: var(--rc-red); color: var(--rc-ink); }
.caption { min-height: 38px; color: var(--rc-ink); font-size: 14px; line-height: 1.35; }
</style>
