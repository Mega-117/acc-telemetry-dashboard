<script setup lang="ts" generic="T extends string | number">
// PIP-809 (21/12): the one drop-down of the pilot UI (.racing-select: field, arrow 12 px from the right edge,
// hover and disabled states from controls.select). Its name comes from aria-label (falls through to the <select>). compact: the 34 px filter size of the data pages; width: a
// fixed width when a row of filters must line up (e.g. 'car' = 176 px). Options as a list or as <option> slots.
const props = withDefaults(defineProps<{
  options?: ReadonlyArray<{ value: T, label: string, disabled?: boolean }>
  compact?: boolean
  width?: 'auto' | 'car'
  disabled?: boolean
}>(), { compact: false, width: 'auto', disabled: false })
const model = defineModel<T>()
void props
</script>

<template>
  <select
    v-model="model" :disabled="disabled"
    :class="['racing-select', { 'racing-select--compact': compact, 'racing-select--car': width === 'car' }]"
  >
    <slot>
      <option v-for="o in options" :key="String(o.value)" :value="o.value" :disabled="o.disabled">{{ o.label }}</option>
    </slot>
  </select>
</template>
