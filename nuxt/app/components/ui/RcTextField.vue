<script setup lang="ts">
// PIP-809 (21/12): the text field of the pilot UI, as in the race calendar form (PIP-641): label 12 px above, field
// 46 px with a light edge, red edge and outline on focus, red edge when invalid, the error right under it (it opens
// only when there is one, RaceFieldError). Login fields keep their own look (AuthField, inside AuthScene).
import { useId } from 'vue'
import RaceFieldError from '../overview/RaceFieldError.vue'

withDefaults(defineProps<{
  label: string
  type?: 'text' | 'email' | 'url' | 'search' | 'date' | 'time'
  placeholder?: string
  error?: string
  optional?: string
  disabled?: boolean
}>(), { type: 'text', placeholder: '', error: '', optional: '', disabled: false })
const model = defineModel<string>({ default: '' })
const id = useId()
</script>

<template>
  <div class="rc-field">
    <label :for="id"><span>{{ label }}<em v-if="optional">{{ optional }}</em></span></label>
    <input
      :id="id" v-model="model" :type="type" :placeholder="placeholder" :disabled="disabled"
      :class="{ 'is-invalid': !!error }" :aria-invalid="!!error || undefined" :aria-describedby="error ? `${id}-error` : undefined"
    >
    <RaceFieldError :id="`${id}-error`" :message="error" />
  </div>
</template>

<style scoped>
.rc-field { display: grid; gap: 8px; min-width: 0; }
label span { color: var(--rc-ink-label); font-size: 12px; font-weight: 500; letter-spacing: .3px; }
em { margin-left: 8px; color: var(--rc-ink-placeholder); font-size: 11px; font-style: normal; font-weight: 400; }
input { width: 100%; min-width: 0; height: var(--rc-control-large); padding: 0 14px; border: 1px solid var(--rc-field-edge); border-radius: 0; background: var(--rc-field-fill); color: var(--rc-ink); font: 400 14px var(--rc-font-body); }
input::placeholder { color: var(--rc-ink-placeholder); }
input:hover { border-color: var(--rc-field-edge-hover); }
input:focus { border-color: var(--rc-red); outline: 1px solid var(--rc-red); outline-offset: 1px; }
input.is-invalid { border-color: var(--rc-red); }
input:disabled { opacity: .4; }
:deep(.field-error) { margin-top: -8px; }
</style>
