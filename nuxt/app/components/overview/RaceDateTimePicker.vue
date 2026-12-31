<script setup lang="ts">
import { useI18n } from '~/i18n'
import { formatLocalDateKey } from '~/utils/telemetryFormat'

const props = defineProps<{ modelValue: string; invalid?: boolean; describedby?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const { t } = useI18n()

// Keep partial input when one native control is cleared. The repository receives local wall time.
function update(which: number, event: Event) {
  const values = props.modelValue.split('T')
  values[which] = (event.target as HTMLInputElement).value
  emit('update:modelValue', (values[0] || '') + 'T' + (values[1] || ''))
}
</script>

<template>
  <div class="race-when">
    <label>
      <span>{{ t('overview.races.dateLabel') }}</span>
      <input type="date" required :min="formatLocalDateKey(new Date())" :value="modelValue.split('T')[0]"
        :aria-invalid="invalid || undefined" :aria-describedby="describedby" @input="update(0, $event)">
    </label>
    <label>
      <span>{{ t('overview.races.timeLabel') }}</span>
      <input type="time" required :value="modelValue.split('T')[1]?.slice(0,5)"
        :aria-invalid="invalid || undefined" :aria-describedby="describedby" @input="update(1, $event)">
    </label>
  </div>
</template>

<style scoped>
.race-when { display: grid; grid-template-columns: minmax(0,1.35fr) minmax(0,1fr); gap: 10px; }
label { display: grid; grid-template-columns: minmax(0,1fr); min-width: 0; gap: 8px; font-size: 13px; }
input { box-sizing: border-box; max-width: 100%; color-scheme: dark; font: inherit; color: inherit; background: var(--rc-surface-2); min-width: 0; width: 100%; height: 46px; padding: 0 7px; border: 1px solid var(--rc-section-line); border-radius: 0; }
input[aria-invalid=true] { border-color: var(--rc-red); }
/* Native iOS controls expose their intrinsic content width to the grid. */
@media (max-width:700px) {
  input { font-size:16px; padding-inline:5px; }
  input::-webkit-date-and-time-value { min-width:0; margin:0; text-align:center; }
  @supports (-webkit-touch-callout:none) {
    input { -webkit-appearance:none; appearance:none; }
  }
}
@media (max-width:365px) { .race-when { grid-template-columns:minmax(0,1fr); } }
</style>
