<script setup lang="ts">
// PIP-633: i tuoi record per pista e auto (come i record personali di Garmin): best qualifica,
// best gara e best media gara, con il giorno in cui li hai fatti. "Nuovo!" se della settimana.
import { Trophy } from '@lucide/vue'
import { personalRecords, shortDate, type RecordTime } from '~/utils/statsJourney'
import type { SessionDocument } from '~/types/telemetry'
import { formatCarName, formatLapTime, formatTrackName } from '~/utils/telemetryFormat'
import RcButton from '~/components/ui/RcButton.vue'
import { useI18n } from '~/i18n'

const props = defineProps<{ sessions: SessionDocument[], nowMs: number }>()
const { t } = useI18n()
const records = computed(() => personalRecords(props.sessions, props.nowMs))
const showAll = ref(false)
const VISIBLE = 6
const visible = computed(() => (showAll.value ? records.value : records.value.slice(0, VISIBLE)))
const when = (t: RecordTime | null) => (t ? shortDate(t.date, true) : '')
// Stessi nomi e colori del dettaglio pista: qualifica gialla, gara rossa, media gara azzurra.
const kinds = [
  { id: 'qualy', label: 'stats.best.qualy', cls: 'k-qualy' },
  { id: 'race', label: 'stats.best.race', cls: 'k-race' },
  { id: 'avgRace', label: 'stats.best.avgRace', cls: 'k-avg' },
] as const
</script>

<template>
  <section class="records" aria-labelledby="stats-records">
    <div class="records__head">
      <h2 id="stats-records">{{ t('stats.records.title') }}</h2>
      <span class="records__note">{{ t('stats.records.note') }}</span>
    </div>
    <p v-if="!records.length" class="records__empty">{{ t('stats.records.empty') }}</p>
    <ul class="records__grid">
      <li v-for="r in visible" :key="r.key" class="record">
        <div class="record__title">
          <div><strong>{{ formatTrackName(r.track) }}</strong><small>{{ formatCarName(r.car) }} · {{ r.sessions }} {{ r.sessions === 1 ? t('stats.session') : t('stats.sessions') }}</small></div>
          <span v-if="r.isNew" class="record__new"><Trophy :size="14" aria-hidden="true" />{{ t('stats.records.new') }}</span>
        </div>
        <dl class="record__times">
          <div v-for="k in kinds" :key="k.id" :class="k.cls">
            <dt>{{ t(k.label) }}</dt>
            <dd>{{ r[k.id] ? formatLapTime(r[k.id]!.ms) : '–' }}</dd>
            <dd class="record__when">{{ when(r[k.id]) }}</dd>
          </div>
        </dl>
      </li>
    </ul>
    <RcButton v-if="records.length > VISIBLE" type="button" compact class="records__more" @click="showAll = !showAll">
      {{ showAll ? t('stats.records.less') : t('stats.records.all', { count: records.length }) }}
    </RcButton>
  </section>
</template>

<style scoped lang="scss">
@use '@/assets/scss/racing-settings' as controls;
.records { border: 1px solid var(--rc-section-line); padding: 16px; min-width: 0; }
h2 { @include controls.section-title; }
.records__head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 12px; }
.records__note { font-size: 12px; color: var(--rc-ink-muted); }
.records__empty { color: var(--rc-ink-quiet); font-size: 13px; }
.records__grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.record { border: 1px solid var(--rc-divider-soft); padding: 12px; }
.record__title { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; margin-bottom: 12px; }
.record__title strong { display: block; font: italic 700 16px/1.2 var(--rc-font-display); text-transform: uppercase; }
.record__title small { display: block; margin-top: 4px; font-size: 12px; color: var(--rc-ink-muted); }
.record__new { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border: 1px solid currentColor; font: 600 11px/1 var(--rc-font-body); color: var(--rc-warning-text); white-space: nowrap; }
.record__times { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; }
.record__times div { border-left: 2px solid var(--k); padding-left: 6px; }
.record__times dt { font: 500 11px/1.2 var(--rc-font-body); color: var(--rc-ink-muted); }
.record__times dd { margin: 4px 0 0; font: 600 15px/1.2 var(--rc-font-body); font-variant-numeric: tabular-nums; white-space: nowrap; }
// The date is a second <dd> of the same term (a <dl> group may hold only <dt>/<dd>, PIP-640 accessibility).
.record__times .record__when { margin: 2px 0 0; font: 400 11px/1.3 var(--rc-font-body); color: var(--rc-ink-faint); }
.k-qualy { --k: var(--racing-qualify, #ffc400); }
.k-race { --k: var(--racing-race, #ff0024); }
.k-avg { --k: var(--racing-practice, #0076ff); }
.records__more { margin-top: 12px; }
@media (max-width: 1300px) { .records__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
// PIP-823: three times side by side need the whole width of a phone.
@media (max-width: 700px) { .records__grid { grid-template-columns: minmax(0, 1fr); } }
</style>
