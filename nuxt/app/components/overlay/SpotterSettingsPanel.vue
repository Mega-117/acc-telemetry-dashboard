<script setup lang="ts">
// PIP-800 (owner 13/12): "Imposta spotter" - what Sara says, by group, and whether Box proposes the stops.
// Opened by the gear on the Spotter button (Ctrl+K → Avvisi vocali). "box, box" and the countdown are never here.
import { ChevronLeft } from '@lucide/vue'
import { useI18n } from '~/i18n'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { SPOTTER_GROUPS, type SpotterGroupId } from '~/services/spotter/spotterGroups'

const { t } = useI18n()
const emit = defineEmits<{ back: [] }>()
const { spotterGroups, setSpotterGroup, boxProposalsEnabled, setBoxProposalsEnabled } = useSpotterVoiceSettings()
const label = (id: SpotterGroupId) => t(`quickPanel.spotterSettings.groups.${id}` as never)
</script>

<template>
  <section class="spotter-settings" :aria-label="t('quickPanel.spotterSettings.title')">
    <header>
      <button type="button" class="spotter-settings__back" :aria-label="t('controlK.back')" data-overlay-wheel-action="spotter-settings-back" @click="emit('back')">
        <ChevronLeft :size="18" aria-hidden="true" />
      </button>
      <h2>{{ t('quickPanel.spotterSettings.title') }}</h2>
    </header>
    <ul>
      <li v-for="group in SPOTTER_GROUPS" :key="group.id">
        <span>{{ label(group.id) }}</span>
        <button type="button" role="switch" :aria-checked="spotterGroups[group.id]" :class="{ 'is-on': spotterGroups[group.id] }"
          :data-overlay-wheel-action="`spotter-group-${group.id}`" @click="setSpotterGroup(group.id, !spotterGroups[group.id])">
          {{ spotterGroups[group.id] ? 'ON' : 'OFF' }}
        </button>
      </li>
      <li class="spotter-settings__box">
        <span>{{ t('quickPanel.spotterSettings.boxProposals') }}</span>
        <button type="button" role="switch" :aria-checked="boxProposalsEnabled" :class="{ 'is-on': boxProposalsEnabled }"
          data-overlay-wheel-action="spotter-box-proposals" @click="setBoxProposalsEnabled(!boxProposalsEnabled)">
          {{ boxProposalsEnabled ? 'ON' : 'OFF' }}
        </button>
      </li>
    </ul>
    <p>{{ t('quickPanel.spotterSettings.always') }}</p>
  </section>
</template>

<style scoped>
.spotter-settings { display: flex; flex-direction: column; gap: 8px; color: #d0d0d0; font-size: 12px; }
.spotter-settings header { display: flex; align-items: center; gap: 8px; }
.spotter-settings h2 { margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; }
.spotter-settings__back { width: 28px; height: 28px; display: grid; place-items: center; border: 1px solid #626262; background: #292929; color: #d0d0d0; cursor: pointer; }
.spotter-settings ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.spotter-settings li { display: grid; grid-template-columns: 1fr 56px; align-items: center; gap: 12px; min-height: 34px; border-bottom: 1px solid #333; }
.spotter-settings__box { margin-top: 6px; border-top: 1px solid #626262; }
.spotter-settings li button { height: 26px; border: 1px solid #626262; background: #292929; color: #d0d0d0; font: inherit; font-size: 10px; font-weight: 800; letter-spacing: 0.6px; cursor: pointer; }
.spotter-settings li button.is-on { background: #00e676; border-color: #00ff88; color: #052517; }
.spotter-settings p { margin: 0; color: #8a8a90; font-size: 11px; }
</style>
