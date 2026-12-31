<script setup lang="ts">
// ============================================
// Una casella del Pit MFD, con i tre stati che ha davvero.
//
// Sì accendi, No spegni, — non toccare. La distinzione fra "No" e "—" non e'
// un dettaglio: prima la casella era booleana e vuota significava "non
// toccare", quindi l'ingegnere non aveva **nessun modo** di spegnere una
// riparazione gia' attiva. Cio' che impostava non era riportato fedelmente
// nella macchina, ed e' il difetto che questo controllo chiude.
// ============================================

import { computed } from 'vue'
import { useI18n } from '~/i18n'

defineProps<{
  /** Nome della voce, come compare nel Pit MFD del pilota. */
  label: string
  modelValue: boolean | null
  /** Cosa risulta adesso in macchina, se lo sappiamo: mostrato come eco. */
  carValue?: boolean | null
  /**
   * Nasconde l'etichetta a schermo, lasciandola a chi legge con lo schermo
   * (il gruppo la porta gia' come `aria-label`). Serve dove il nome della voce
   * e' gia' scritto accanto - una tabella con una colonna "Campo" - e
   * ripeterlo sarebbe rumore.
   */
  hideLabel?: boolean
}>()

defineEmits<{ 'update:modelValue': [value: boolean | null] }>()

const { t } = useI18n()
const OPTIONS = computed<{ value: boolean | null, label: string, title: string }[]>(() => [
  { value: null, label: '—', title: t('pitwall.toggle.skipTitle') },
  { value: true, label: t('pitwall.toggle.yes'), title: t('pitwall.toggle.onTitle') },
  { value: false, label: t('pitwall.toggle.no'), title: t('pitwall.toggle.offTitle') },
])
</script>

<template>
  <div class="toggle-field" role="group" :aria-label="label">
    <span
      v-if="!hideLabel"
      class="toggle-field__label"
    >{{ label }}</span>
    <div class="toggle-field__options">
      <button
        v-for="option in OPTIONS"
        :key="String(option.value)"
        type="button"
        class="toggle-field__option"
        :class="{ 'is-selected': modelValue === option.value }"
        :aria-pressed="modelValue === option.value"
        :title="option.title"
        @click="$emit('update:modelValue', option.value)"
      >{{ option.label }}</button>
    </div>
  </div>
</template>

<style scoped>
.toggle-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
}

.toggle-field__label {
  font-size: 0.78rem;
  color: var(--pitwall-text-muted, #9aa4b2);
  white-space: nowrap;
}

.toggle-field__options {
  display: inline-flex;
  border: 1px solid var(--pitwall-border, #2a3242);
  border-radius: 0;
  overflow: hidden;
}

.toggle-field__option {
  min-width: 2rem;
  padding: 0.15rem 0.35rem;
  border: 0;
  background: transparent;
  color: var(--pitwall-text-muted, #9aa4b2);
  font-size: 0.78rem;
  cursor: pointer;
}

.toggle-field__option + .toggle-field__option {
  border-left: 1px solid var(--pitwall-border, #2a3242); border-image: var(--rc-rule-y-soft) 1;
}

.toggle-field__option:hover {
  color: var(--pitwall-text, #e6ebf2);
}

/* Acceso e spento hanno pesi diversi: spegnere una riparazione in gara e' una
   decisione, non un ripiego, e deve vedersi quanto l'accensione. */
.toggle-field__option.is-selected {
  background: var(--pitwall-accent, #7c5cff);
  color: var(--rc-ink);
  font-weight: 600;
}
@media (pointer: coarse), (max-width: 700px) {
  .toggle-field__option { min-width: 40px; min-height: 44px; }
}
</style>
