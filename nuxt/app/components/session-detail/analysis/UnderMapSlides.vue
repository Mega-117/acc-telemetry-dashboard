<template>
  <section class="under-map" :aria-label="labels[index] ?? ''">
    <div v-if="labels.length > 1" class="under-map__dots" role="tablist" :aria-label="t('telemetry.underMap.aria')">
      <button v-for="(label, i) in labels" :key="label" type="button" role="tab" class="under-map__dot" :class="{ 'is-on': i === index }"
        :aria-selected="i === index" :aria-label="label" :title="label" @click="emit('update:index', i)">{{ label }}</button>
    </div>
    <div class="under-map__stage">
      <Transition :name="`under-map-${direction}`">
        <div :key="index" class="under-map__page">
          <slot :index="index" />
        </div>
      </Transition>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from '~/i18n'

const props = defineProps<{ labels: string[], index: number }>()
const emit = defineEmits<{ 'update:index': [index: number] }>()
defineSlots<{ default(props: { index: number }): unknown }>()
const { t } = useI18n()
// Move in the same direction as the selected label.
const direction = ref<'next' | 'prev'>('next')
watch(() => props.index, (now, before) => { direction.value = now >= before ? 'next' : 'prev' })
</script>

<style scoped lang="scss">
.under-map { display: flex; flex-direction: column; gap: 14px; min-height: 0; }
.under-map__stage { position: relative; flex: 1 1 auto; min-height: 0; overflow: hidden; }
// 06/11 (user): a page taller than the frame scrolls here only, with no scrollbar taking width.
.under-map__page { position: absolute; inset: 0; display: flex; flex-direction: column; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; &::-webkit-scrollbar { display: none; } }
.under-map .under-map__page {
  > :deep(*) { flex: none; align-content: start; padding: 0; border: 0; background: none; } }
.under-map-next-enter-active, .under-map-next-leave-active, .under-map-prev-enter-active, .under-map-prev-leave-active { transition: transform .28s cubic-bezier(.2, .7, .2, 1), opacity .28s ease; }
.under-map-next-enter-from, .under-map-prev-leave-to { transform: translateX(100%); opacity: 0; }
.under-map-next-leave-to, .under-map-prev-enter-from { transform: translateX(-100%); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .under-map-next-enter-active, .under-map-next-leave-active, .under-map-prev-enter-active, .under-map-prev-leave-active { transition: none; } }
.under-map__dots { display: flex; flex: none; gap: 2px; }
.under-map__dot {
  flex: 1; min-height: 38px; border: 0; background: var(--rc-surface-2); color: var(--rc-ink-soft);
  cursor: pointer; font: italic 700 14px 'Racer Display', sans-serif; text-transform: uppercase;
  &:hover { background: var(--rc-surface-3); }
  &.is-on { color: var(--rc-page); background: var(--trace-selected); }
  &:focus-visible { outline: 2px solid var(--rc-red); outline-offset: -2px; }
}
@media (max-width: 1100px) {
  .under-map__page { position: relative; inset: auto; }
  .under-map-next-leave-active, .under-map-prev-leave-active { position: absolute; inset: 0; }
}
</style>
