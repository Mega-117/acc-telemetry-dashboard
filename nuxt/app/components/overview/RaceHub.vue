<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, CirclePlus, X } from '@lucide/vue'
import { useI18n } from '~/i18n'
import type { RaceCalendarEvent } from '~/repositories/raceCalendarRepository'
import { loadStatsSessions } from '~/repositories/statsRepository'
import { formatLocalDateKey as key, parseTelemetryDate, formatTrackName } from '~/utils/telemetryFormat'
import { countdown, monthDays } from '~/services/telemetry/accRanking'
import AccRanking from './AccRanking.vue'

const props = defineProps<{
  track: string, uid?: string | null, now: number, events: RaceCalendarEvent[],
  blocked: boolean, reason?: string, status: string, retry: boolean
}>()
defineEmits<{ add: [date: string], agenda: [], reload: [] }>()
const { t, intlLocale } = useI18n()
const board = ref(false)
const month = ref(new Date())
const selected = ref('')
const today = computed(() => key(new Date(props.now)))
const days = computed(() => monthDays(month.value))
const first = computed(() => props.events[0])
const agenda = computed(() => props.events.filter(event => event.startsAt.slice(0,10) === selected.value))
const weekdays = computed(() => Array.from({length:7},(_,i) =>
  new Date(2024,0,i+1).toLocaleDateString(intlLocale.value,{weekday:'short'}).slice(0,2)))
const activity = ref<Record<string, { type: number, track: string }[]>>({})
const count = computed(() => days.value.filter(day => day && activity.value[key(day)]).length)
const loaded = ref(false)
const retryActivity = ref(0)
const unavailable = ref(false)
watch([() => props.uid,retryActivity], async ([uid],_,cleanup) => {
  let active = true
  cleanup(() => { active = false })
  activity.value = {}
  unavailable.value = loaded.value = false
  if (!uid) return
  const list = await loadStatsSessions(uid).catch(() => null)
  if (!active) return
  if (!list) { unavailable.value = true; return }
  const grouped: typeof activity.value = {}
  for (const {meta} of list) {
    if ((meta.gameId || 'acc') !== 'acc') continue
    const date = parseTelemetryDate(meta.date_start)
    if (date) (grouped[key(date)] ??= []).push({type: meta.session_type, track: meta.track})
  }
  activity.value = grouped
  loaded.value = true
}, {immediate:true})
function move(n: number) {
  month.value = n ? new Date(month.value.getFullYear(),month.value.getMonth()+n,1) : new Date(props.now)
  selected.value = ''
}
function planned(day: string) { return props.events.some(e => e.startsAt.slice(0,10) === day) }
function dateLabel(date: Date) {
  return date.toLocaleDateString(intlLocale.value,{day:'numeric', month:'short'})
}
function typeName(type: number) {
  return type === 2 ? t('overview.columns.race') : type === 1 ? t('overview.columns.qualify') : type === 0 ? t('overview.hub.practice') : t('overview.hub.other')
}
</script>

<template>
  <div class="hub">
    <div class="switches">
      <button :aria-pressed="!board" @click="board = false">{{ t('overview.hub.calendar') }}</button>
      <button :aria-pressed="board" @click="board = true">{{ t('overview.hub.board') }}</button>
      <button class="add" :title="blocked ? reason : t('overview.races.add')" :aria-label="t('overview.races.add')" :disabled="blocked" @click="$emit('add', !board && selected > today ? selected : '')"><CirclePlus :size="26" /></button>
    </div>
    <AccRanking v-if="board" :initial-track="track" preview />
    <template v-else>
      <div v-if="status" role="status">{{ status }} <button v-if="retry" @click="$emit('reload')">{{ t('common.retry') }}</button></div>
      <button v-else-if="first" class="next" @click="$emit('agenda')">
        <span>{{ t('overview.races.nextRace') }} · {{ dateLabel(new Date(first.startsAt)) }} {{ first.startsAt.slice(11,16) }}<strong>{{ first.trackName || first.title }}</strong></span>
        <b>{{ countdown(Date.parse(first.startsAt)-now) }}</b><ChevronRight :size="16" />
      </button>
      <div class="month">
        <button :aria-label="t('overview.hub.prev')" @click="move(-1)"><ChevronLeft :size="18" /></button>
        <button :title="t('overview.hub.today')" @click="move(0)">{{ month.toLocaleDateString(intlLocale,{ month:'long',year:'numeric' }) }}</button>
        <button :aria-label="t('overview.hub.following')" @click="move(1)"><ChevronRight :size="18" /></button>
        <small v-if="loaded">{{ t('overview.hub.days') }} · {{ count }}</small>
        <button v-else-if="unavailable" @click="retryActivity++">{{ t('overview.hub.activity') }} · {{ t('common.retry') }}</button>
      </div>
      <div class="days">
        <small v-for="name in weekdays" :key="name">{{ name }}</small>
        <template v-for="(day,index) in days" :key="index">
          <button v-if="day" :aria-pressed="selected === key(day)" :aria-current="today === key(day) ? 'date' : undefined"
            :aria-label="dateLabel(day)+' · '+(activity[key(day)]?.length || 0)+' '+t('overview.hub.activity')+(planned(key(day)) ? ' · '+t('overview.columns.race') : '')"
            :class="{ scheduled: planned(key(day)) }" @click="selected = selected === key(day) ? '' : key(day)">
            {{ day.getDate() }}
            <span><i v-for="n in new Set(activity[key(day)]?.map(item => item.type))" :key="n" :data-type="n" /></span>
          </button>
          <span v-else />
        </template>
      </div>
      <div v-if="selected" class="selection">
        <button class="close" :aria-label="t('common.close')" @click="selected = ''"><X :size="16" /></button>
        <button v-for="e in agenda" :key="e.id" @click="$emit('agenda')">{{ e.startsAt.slice(11,16) }} · {{ e.trackName }} ›</button>
        <span>{{ t('overview.hub.activity') }} · {{ loaded ? activity[selected]?.length || 0 : '—' }}</span>
        <span v-for="(item,i) in activity[selected]" :key="i">{{ typeName(item.type) }} · {{ formatTrackName(item.track) }}</span>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.hub { width: 100%; color: var(--rc-ink); font-variant-numeric: tabular-nums; container-type: inline-size; }
button { border: 0; background: transparent; padding: 0; color: inherit; cursor: pointer; font: inherit; }
button:hover, .days button[aria-pressed=true] { background: var(--rc-surface-3); }
button:disabled { opacity: .45; cursor: default; }
.switches,.month,.next { display: flex; align-items: center; }
.switches { gap: 5cqi; border-bottom: 1px solid var(--rc-section-line); margin-bottom: 6px; }
.switches button { min-height: 36px; display: grid; place-items: center; border-bottom: 2px solid transparent; font: italic 700 clamp(14px,4.6cqi,21px) 'Racer Display',sans-serif; text-transform: uppercase; color: var(--rc-ink-muted); }
.switches [aria-pressed=true] { border-color: var(--rc-red); color: var(--rc-ink); }
.add,.month small { margin-left: auto; }
.month button { min-height: 32px; min-width: 28px; display: grid; place-items: center; text-transform: capitalize; font-weight: 600; font-size: clamp(12px,3.8cqi,16px); }
small,.next span { color: var(--rc-ink-check); font-size: clamp(11px,3cqi,13px); }
.next { width: 100%; text-align: left; gap: 6px; padding: 5px 0 8px; border-bottom: 1px solid var(--rc-section-line); }
.next span { min-width: 0; flex: 1; }
.next strong,.next b { color: var(--rc-ink); font: italic 700 clamp(15px,4.6cqi,22px) 'Racer Display', sans-serif; text-transform: uppercase; }
.next strong { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.days { display: grid; grid-template-columns: repeat(7,1fr); gap: 2px; text-align: center; }
.days small { padding: 4px 0; text-transform: uppercase; }
.days button { position: relative; min-height: clamp(26px,3.6vh,42px); padding-bottom: 4px; font-size: 14px; }
.days button[aria-current] { outline: 1px solid var(--rc-edge-hover); outline-offset: -1px; }
.days .scheduled { background: var(--rc-red-strong-hover); font-weight: bold; }
.days button span { position: absolute; bottom: 3px; inset-inline: 0; display: flex; gap: 3px; justify-content: center; }
i { width: 5px; height: 3px; background: var(--rc-ink); }
i[data-type="0"] { background: var(--rc-practice); }
i[data-type="1"] { background: var(--rc-qualify); }
i[data-type="2"] { background: var(--rc-red); }
.selection { margin-top: 6px; padding: 8px; background: var(--rc-surface-2); max-height: 112px; overflow: auto; font-size: 13px; line-height: 1.7; }
.selection span,.selection button { display: block; }
.close { float: right; padding: 4px; }
@media (pointer: coarse) { .days button,.month button { min-height: 40px; } }
</style>
