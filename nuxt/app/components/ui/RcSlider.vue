<script setup lang="ts">
// PIP-809 (21/12): the slider of the pilot UI (controls.slider of _racing-settings.scss, as volume and HUD sizes):
// 3 px track, filled part in race red, a 4 x 18 px white bar as thumb. Label and value above it; the value text says
// the unit (e.g. "80 %").
import { computed, useId } from 'vue'

const props = withDefaults(defineProps<{
  label: string
  min?: number
  max?: number
  step?: number
  unit?: string
  disabled?: boolean
}>(), { min: 0, max: 100, step: 1, unit: '', disabled: false })
const model = defineModel<number>({ required: true })
const id = useId()
const shown = computed(() => `${model.value}${props.unit ? ` ${props.unit}` : ''}`)
</script>

<template>
  <div :class="['rc-slider', { 'rc-slider--disabled': disabled }]">
    <span class="rc-slider__head"><label :for="id">{{ label }}</label><output :for="id" aria-hidden="true">{{ shown }}</output></span>
    <input :id="id" v-model.number="model" type="range" :min="min" :max="max" :step="step" :disabled="disabled" :aria-valuetext="shown">
  </div>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-settings' as controls;
.rc-slider { display: grid; gap: 10px; color: var(--rc-ink-soft); font-size: var(--rc-text-md); }
.rc-slider__head { display: flex; justify-content: space-between; gap: 12px; }
.rc-slider output { color: var(--rc-ink); font-variant-numeric: tabular-nums; }
.rc-slider input { @include controls.slider; width: 100%; }
// disabled: the track fades, the words stay readable (contrast) in the muted colour
.rc-slider--disabled { color: var(--rc-ink-muted); }
.rc-slider--disabled input { opacity: .4; }
.rc-slider--disabled output { color: var(--rc-ink-muted); }
</style>
