<script setup lang="ts">
// PIP-800 (owner 13/12): "Imposta spotter" - what Sara says, by group, and whether Box proposes the stops.
// Opened by the gear on the Spotter button (Ctrl+K → Avvisi vocali) as a whole-panel view, like Notifiche (owner 14/12:
// inside the voice column it was cut). "box, box" and the countdown are never here.
import { useI18n } from '~/i18n'
import { useSpotterVoiceSettings } from '~/composables/useSpotterVoiceSettings'
import { SPOTTER_GROUPS, type SpotterGroupId } from '~/services/spotter/spotterGroups'

const { t } = useI18n()
const { spotterGroups, setSpotterGroup, boxProposalsEnabled, setBoxProposalsEnabled } = useSpotterVoiceSettings()
const label = (id: SpotterGroupId) => t(`quickPanel.spotterSettings.groups.${id}` as never)
</script>

<template>
  <section class="spotter-settings" :aria-label="t('quickPanel.spotterSettings.title')">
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
.spotter-settings { display: flex; flex-direction: column; gap: 8px; color: #d0d0d0; font-size: 13px; width: 100%; }
.spotter-settings ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.spotter-settings li { display: grid; grid-template-columns: 1fr 64px; align-items: center; gap: 16px; min-height: 40px; border-bottom: 1px solid #333; }
.spotter-settings__box { margin-top: 6px; border-top: 1px solid #626262; }
.spotter-settings li button { height: 26px; border: 1px solid #626262; background: #292929; color: #d0d0d0; font: inherit; font-size: 10px; font-weight: 800; letter-spacing: 0.6px; cursor: pointer; }
.spotter-settings li button.is-on { background: #00e676; border-color: #00ff88; color: #052517; }
.spotter-settings p { margin: 0; color: #8a8a90; font-size: 11px; }
</style>
