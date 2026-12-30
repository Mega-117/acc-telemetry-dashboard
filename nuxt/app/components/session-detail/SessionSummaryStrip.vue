<script setup lang="ts">
// PIP-829: the whole session at a glance, above the stints. Only facts already recorded: a missing one is left out.
import { computed } from 'vue'
import type { FullSession } from '~/types/telemetry'
import { useI18n } from '~/i18n'
import { sessionDataReferences } from '~/services/session-detail/sessionDataPresentation'
import { formatDriveTime, formatLapTime } from '~/utils/telemetryFormat'

const props = defineProps<{ session: FullSession }>()
const { t } = useI18n()
const facts = computed(() => {
  const { best, average } = sessionDataReferences(props.session)
  const laps = props.session.stints.flatMap(stint => stint.laps)
  // EVO says is_valid false also when the game did not tell: its validity has the last word.
  // One finished lap without an answer makes the total unknown.
  const finished = laps.filter(lap => lap.completeness === undefined || lap.completeness === 'complete')
  const judged = finished.length > 0 && finished.every(lap => typeof lap.is_valid === 'boolean' && (lap.validity === undefined || ['valid', 'invalid'].includes(lap.validity)))
  const driven = props.session.session_info?.total_drive_time_ms
  return [
    { id: 'best', value: best ? formatLapTime(best) : null },
    { id: 'pace', value: average ? formatLapTime(average) : null },
    { id: 'laps', value: String(laps.length) },
    { id: 'valid', value: judged ? String(laps.filter(lap => lap.is_valid === true).length) : null },
    { id: 'stints', value: String(props.session.stints.length) },
    { id: 'time', value: driven && driven > 0 ? formatDriveTime(driven) : null },
  ].filter((fact): fact is { id: 'best' | 'pace' | 'laps' | 'valid' | 'stints' | 'time', value: string } => fact.value !== null)
})
</script>

<template>
  <dl class="session-summary" :aria-label="t('sessionDetail.summary.aria')">
    <div v-for="fact in facts" :key="fact.id" :class="{ 'session-summary__best': fact.id === 'best' }">
      <dt>{{ t(`sessionDetail.summary.${fact.id}`) }}</dt>
      <dd>{{ fact.value }}</dd>
    </div>
  </dl>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-settings' as controls;
.session-summary { @include controls.tokens; display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); margin: 0 0 16px; border-block: 1px solid var(--rc-section-line); border-image: var(--rc-rule-x) 1; }
.session-summary > div { padding: 12px 4px; }
dt { font: 500 13px/1.3 var(--rc-font-body); color: var(--rc-ink-muted); }
dd { margin: 4px 0 0; font: italic 700 20px/1.2 var(--rc-font-display); font-variant-numeric: tabular-nums; color: var(--rc-ink); white-space: nowrap; }
.session-summary__best dd { color: var(--rc-record, #e040fb); }
@media (max-width: 700px) { .session-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); > div { padding: 9px 2px; } dt { font-size: 12px; } dd { font-size: 17px; } } }
</style>
