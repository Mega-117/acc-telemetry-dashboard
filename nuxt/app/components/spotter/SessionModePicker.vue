<script setup lang="ts">
import {
  SPOTTER_SESSION_MODES,
  toggleSpotterSessionMode,
  type SpotterSessionMode,
} from '~/services/spotter/spotterSessionPolicy'
import { useI18n, type TranslationKey } from '~/i18n'

const props = defineProps<{
  modelValue: SpotterSessionMode[]
  label: string
  /** PIP-773: an alert that exists only in some sessions shows the others disabled. */
  allowed?: SpotterSessionMode[]
  disabledTitle?: string
}>()

const isAllowed = (mode: SpotterSessionMode) => !props.allowed || props.allowed.includes(mode)

const emit = defineEmits<{
  'update:modelValue': [value: SpotterSessionMode[]]
}>()

const { t } = useI18n()
// Mode ids stay as stored; only their names follow the interface language.
const labels: Record<SpotterSessionMode, TranslationKey> = {
  practice: 'spotter.sessions.practice',
  qualify: 'spotter.sessions.qualify',
  race: 'spotter.sessions.race',
}

function toggle(mode: SpotterSessionMode) {
  if (!isAllowed(mode)) return
  emit('update:modelValue', toggleSpotterSessionMode(props.modelValue, mode))
}
</script>

<template>
  <div class="session-mode-picker">
    <div
      class="session-mode-buttons"
      role="group"
      :aria-label="label"
    >
      <button
        v-for="mode in SPOTTER_SESSION_MODES"
        :key="mode"
        type="button"
        :class="['rc-btn', 'rc-btn--toggle', `mode-${mode}`, { 'is-active': modelValue.includes(mode) }]"
        :aria-pressed="modelValue.includes(mode)"
        :disabled="!isAllowed(mode)"
        :title="isAllowed(mode) ? undefined : disabledTitle"
        @click="toggle(mode)"
      >
        {{ t(labels[mode]) }}
      </button>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-settings' as controls;
.session-mode-buttons { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 12px; }
// Interruttori rc-btn--toggle nel colore della sessione (stile nel tema): qui solo colore e misure.
// Un po' piu' bassi dei bottoni d'azione: sono tre per riga, accanto ad ogni funzione.
.session-mode-buttons button { --rc-toggle-color: var(--racing-practice); min-width: 0; min-height: 32px; padding: 5px 10px; font-size: 13px; }
.session-mode-buttons .mode-qualify { --rc-toggle-color: var(--racing-qualify); }
.session-mode-buttons .mode-race { --rc-toggle-color: var(--racing-race); }
.session-mode-buttons button:disabled { opacity: .35; cursor: not-allowed; }
@media(max-width:700px) { .session-mode-buttons { gap: 8px; }.session-mode-buttons button { padding-inline: 8px; } }
// PIP-639: phones - "Prove libere" must fit its third of the row.
@media(max-width:420px) { .session-mode-buttons { gap: 6px; } .session-mode-buttons button { padding-inline: 4px; font-size: 11px; } }
</style>
