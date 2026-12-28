<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Plus, X } from '@lucide/vue'
import RacingIcon from '~/components/ui/RacingIcon.vue'
import { useI18n } from '~/i18n'
import type { RaceCalendarEvent } from '~/repositories/raceCalendarRepository'
import { loadStatsSessions } from '~/repositories/statsRepository'
import { formatLocalDateKey as key, parseTelemetryDate, formatTrackName } from '~/utils/telemetryFormat'
import { countdown, monthDays } from '~/services/telemetry/accRanking'
import { TRACK_METADATA } from '~/services/projections/trackMetadata'
import { responsiveImage } from '~/utils/responsiveImage'
import RcSegmented from '~/components/ui/RcSegmented.vue'
import AccRanking from './AccRanking.vue'

const props = defineProps<{
  track: string, uid?: string | null, now: number, events: RaceCalendarEvent[],
  blocked: boolean, reason?: string, status: string, retry: boolean
}>()
defineEmits<{ add: [date: string], agenda: [], reload: [] }>()
const { t, intlLocale } = useI18n()
const view = ref<'calendar' | 'ranking'>('calendar')
const month = ref(new Date(props.now))
const monthName = computed(() => month.value.toLocaleDateString(intlLocale.value, { month: 'long' }))
const raceWords = computed(() => t('overview.races.nextRace').split(' '))
const following = computed(() => props.events[1])
const dayGrid = ref<HTMLElement>()
const selected = ref('')
const today = computed(() => key(new Date(props.now)))
const days = computed(() => monthDays(month.value))
const first = computed(() => props.events[0])
const agenda = computed(() => props.events.filter(event => event.startsAt.slice(0,10) === selected.value))
const weekdays = computed(() => Array.from({length:7},(_,i) =>
  new Date(2024,0,i+1).toLocaleDateString(intlLocale.value,{weekday:'short'}).slice(0,2)))
const activity = ref<Record<string, { type: number, track: string }[]>>({})
const picture = computed(() => {
  if (!first.value) {
    const number = String(month.value.getMonth() + 1).padStart(2, '0')
    return responsiveImage('/calendar/' + number + '.webp')
  }
  const name = first.value.trackName.trim().toLowerCase()
  const track = Object.values(TRACK_METADATA).find(item => item.name.toLowerCase() === name || item.id === name)
  return track ? responsiveImage(track.image, '/', '260px') : null
})
const clock = computed(() => first.value ? countdown(Date.parse(first.value.startsAt)-props.now).replace(/^(?:(\d+)d )?/, (_,days) => String(days || 0).padStart(2,'0')+':') : '')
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
async function showFollowing() {
  const event = following.value
  if (!event) return
  const date = event.startsAt.slice(0, 10)
  selected.value = ''
  month.value = new Date(date + 'T12:00')
  await nextTick()
  dayGrid.value?.querySelector<HTMLButtonElement>('[data-day="' + date + '"]')?.focus()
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
      <RcSegmented v-model="view" compact :options="[
        { value: 'calendar', label: t('overview.hub.calendar') },
        { value: 'ranking', label: t('overview.hub.board') },
      ]" />
      <button v-if="view === 'calendar' && following && !status" class="following" @click="showFollowing">
        <span>{{ following.trackName || following.title }}</span>
        · {{ dateLabel(new Date(following.startsAt)) }} <ChevronRight :size="15" />
      </button>
    </div>
    <AccRanking v-if="view === 'ranking'" :initial-track="track" preview />
    <template v-else>
      <div class="calendar">
        <div v-if="status" role="status">{{ status }} <button v-if="retry" @click="$emit('reload')">{{ t('common.retry') }}</button></div>
        <button v-else class="next" :class="{ cover: !first }" :disabled="!first && blocked" @click="first ? $emit('agenda') : $emit('add',selected > today ? selected : '')">
          <img v-if="picture" v-bind="picture" alt="">
          <template v-if="first">
            <span class="flag"><span>{{ raceWords[0] }}</span> <span>{{ raceWords.slice(1).join(' ') }}</span></span>
            <span class="caption">
              <strong :title="first.trackName || first.title">{{ first.trackName || first.title }}</strong>
              <small>{{ dateLabel(new Date(first.startsAt)) }} · {{ first.startsAt.slice(11,16) }}</small>
            </span>
          </template>
          <span v-else class="caption">
            <small>{{ month.getFullYear() }}</small>
            <strong>{{ monthName }}</strong>
          </span>
        </button>
        <button type="button" class="add" :title="blocked ? reason : t('overview.races.add')" :aria-label="t('overview.races.add')" :disabled="blocked" @click="$emit('add', selected > today ? selected : '')">
          <span class="rc-btn rc-btn--compact">
            <Plus :size="18" :stroke-width="2.6" aria-hidden="true" />
            <span>{{ t('overview.races.add') }}</span>
            <RacingIcon name="chevron" :size="16" class="rc-btn__arrow" />
          </span>
        </button>
        <div v-if="first && !status" class="timer">
          <b><span v-for="(ch,i) in clock" :key="i" :class="{ colon: ch === ':' }">{{ ch }}</span></b>
          <small><span v-for="unit in t('overview.hub.units').split(',')" :key="unit">{{ unit }}</span></small>
        </div>
        <div class="dates">
          <div class="month">
            <button :aria-label="t('overview.hub.prev')" @click="move(-1)"><ChevronLeft :size="18" /></button>
            <button :title="t('overview.hub.today')" @click="move(0)">{{ first || status ? month.toLocaleDateString(intlLocale,{ month:'long',year:'numeric' }) : t('overview.hub.today') }}</button>
            <button :aria-label="t('overview.hub.following')" @click="move(1)"><ChevronRight :size="18" /></button>

            <button v-if="unavailable" @click="retryActivity++">{{ t('overview.hub.activity') }} · {{ t('common.retry') }}</button>
          </div>
          <div ref="dayGrid" class="days" :style="{ gridTemplateRows: '20px repeat('+days.length/7+',minmax(0,1fr))' }">
            <small v-for="name in weekdays" :key="name">{{ name }}</small>
            <template v-for="(day,index) in days" :key="index">
              <button v-if="day" :data-day="key(day)" :aria-pressed="selected === key(day)" :aria-current="today === key(day) ? 'date' : undefined"
                :aria-label="dateLabel(day)+' · '+(activity[key(day)]?.length || 0)+' '+t('overview.hub.activity')+(planned(key(day)) ? ' · '+t('overview.columns.race') : '')"
                @keydown.esc="selected = ''" :class="{ scheduled: planned(key(day)) }" @click="selected = selected === key(day) ? '' : key(day)">
                {{ day.getDate() }}
                <span><i v-for="n in new Set(activity[key(day)]?.map(item => item.type))" :key="n" :data-type="n" /></span>
              </button>
              <span v-else />
            </template>
          </div>
        </div>
        <div v-if="selected" class="selection">
          <b>{{ dateLabel(new Date(selected+'T12:00')) }}</b>
          <button class="close" @keydown.esc="selected = ''" :aria-label="t('common.close')" @click="selected = ''"><X :size="16" /></button>
          <button v-for="e in agenda" @keydown.esc="selected = ''" :key="e.id" @click="$emit('agenda')">{{ e.startsAt.slice(11,16) }} · {{ e.trackName }} ›</button>
          <span>{{ t('overview.hub.activity') }} · {{ loaded ? activity[selected]?.length || 0 : '—' }}</span>
          <span v-for="(item,i) in activity[selected]" :key="i">{{ typeName(item.type) }} · {{ formatTrackName(item.track) }}</span>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.hub { --controls:34px; --header-size:var(--controls); --row-gap:12px; --panel-min:clamp(298px,34vh,380px); --foot:clamp(54px,6.6vh,60px); position:relative; width:100%; flex:1; height:var(--panel-min); min-height:var(--panel-min); display:grid; grid-template-rows:var(--header-size) minmax(0,1fr); gap:var(--row-gap); color:var(--rc-ink); container:race-hub / inline-size; }
:where(button:not(.rc-switch button)) { border:0; background:transparent; padding:0; color:inherit; cursor:pointer; font:inherit; }
button:where(:not(.add,.rc-switch button)):hover,.days button[aria-pressed=true] { background:var(--rc-surface-3); }
button:disabled { opacity:.45; cursor:default; }
.switches,.month,.add { display:flex; align-items:center; }
.switches { gap:8px; justify-content:space-between; }
.month button,.caption strong,.timer b,.flag { font:italic 700 clamp(13px,3.8cqi,18px)/1.1 'Racer Display',sans-serif; text-transform:uppercase; }
.switches .rc-switch { flex-shrink:0; }
.calendar .add .rc-btn { min-height:var(--controls); }
.calendar .add:disabled .rc-btn { pointer-events:none; }
.calendar .add:focus-visible { outline:2px solid var(--rc-ink); outline-offset:1px; }

.following {
  display:flex; align-items:center; gap:6px; white-space:nowrap; min-width:0; min-height:32px;
  font:italic 700 13px 'Racer Display',sans-serif; text-transform:uppercase;
  span { overflow:hidden; text-overflow:ellipsis; }
  svg { flex:none; }
}
.calendar {
  display:grid; min-height:0;
  grid-template-columns:min(44%, max(185px, var(--panel-min) - var(--header-size) - var(--row-gap) - var(--foot))) minmax(0,1fr);
  grid-template-rows:minmax(0,1fr) var(--foot); column-gap:13px;
}
.calendar [role=status] { grid-area:1/1; align-self:center; font-size:13px; overflow-wrap:anywhere; }
.next,.selection { grid-area:1/1; min-height:0; min-width:0; }
.next { position:relative; display:flex; flex-direction:column; justify-content:flex-end; padding:10px; text-align:left; isolation:isolate; overflow:hidden; container-type:inline-size; }
.next img,.next::before { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; z-index:-2; }
.next:not(.cover) img { object-fit:contain; object-position:center 36%; }
.next::before { content:''; background:linear-gradient(transparent 46%, var(--rc-data-shade) 68%, var(--rc-overlay-card)); z-index:-1; }
.next:not(.cover)::before { background:linear-gradient(transparent 42%, var(--rc-data-shade) 61%, var(--rc-overlay-card) 97%); }
.flag {
  position:absolute; inset:6px auto auto 6px; display:flex; font-size:clamp(10px,5.5cqi,12px);
  filter:drop-shadow(0 2px 3px var(--rc-data-shade)); color:var(--rc-ink);
  span { padding:6px; background:var(--rc-badge-race); }
  span + span { padding-right:9px; background:var(--rc-badge-dark); clip-path:polygon(0 0,calc(100% - 6px) 0,100% 6px,100% 100%,0 100%); }
}
.caption { display:grid; gap:5px; min-width:0; }
.caption strong { font-size:clamp(12px,8.5cqi,19px); letter-spacing:-.02em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.caption small { font-size:12px; }
.cover strong { font-size:clamp(18px,12.7cqi,30px); }
.cover small { display:flex; gap:7px; align-items:center; font:italic 700 14px 'Racer Display',sans-serif; letter-spacing:.14em; }
.cover small::before { content:''; width:24px; height:3px; background:var(--rc-red); }
.add,.timer { grid-row:2; justify-content:center; }
.add { grid-column:1; }
.timer { border-top:1px solid var(--rc-section-line); grid-column:2; display:flex; flex-direction:column; position:relative; container-type:inline-size; isolation:isolate; }
.timer::before {
  content:''; position:absolute; inset:6px 30% 6px 5%; transform:skewX(-15deg);
  background:linear-gradient(90deg,color-mix(in srgb,var(--rc-red) 16%,transparent),transparent);
  border-left:3px solid var(--rc-red); z-index:-1;
}
.timer b,.timer small { display:flex; justify-content:center; font-size:clamp(19px,10cqi,27px); }
.timer b span { width:.67em; text-align:center; }
.timer b .colon { width:.4em; }
/* One unit spans two digits and the space of one separator. */
.timer small { display:grid; grid-template-columns:repeat(4,1.74em); text-align:center; margin-top:3px; }
.timer small span { font-size:clamp(8px,7cqi,10px); }
.timer:has(b span:nth-child(12)) small { grid-template-columns:2.41em repeat(3,1.74em); }
.calendar:not(:has(.timer))::after { content:''; grid-area:2/2; border-top:1px solid var(--rc-section-line); }
.dates { grid-area:1/2; display:grid; grid-template-rows:33px minmax(0,1fr); min-width:0; padding-bottom:7px; }
.days button:focus-visible { outline:1px solid var(--rc-ink); outline-offset:0; }
.month { justify-content:space-between; }
.month button { min-height:32px; min-width:26px; display:grid; place-items:center; font-size:clamp(12px,3.4cqi,17px); }
.days { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:2px; text-align:center; }
.days small { font-size:11px; text-transform:uppercase; color:var(--rc-ink-check); }
.days button { position:relative; padding-bottom:4px; font-size:14px; }
.days button[aria-current] { outline:1px solid var(--rc-edge-hover); outline-offset:-1px; }
.days .scheduled { background:var(--rc-red); font-weight:bold; }
.days .scheduled::after { content:''; position:absolute; bottom:0; inset-inline:0; height:6px; background:repeating-conic-gradient(var(--rc-ink) 0 25%,var(--rc-overlay-card) 0 50%) 0 0/6px 6px; }
.days .scheduled span { bottom:7px; }
.days button span { position:absolute; bottom:2px; inset-inline:0; display:flex; gap:3px; justify-content:center; }
i { width:5px; height:3px; background:var(--rc-ink); }
i[data-type="0"] { background:var(--rc-practice); }
i[data-type="1"] { background:var(--rc-qualify); }
i[data-type="2"] { background:var(--rc-red); }
.selection { z-index:2; background:var(--rc-overlay-card); padding:10px; overflow:auto; font-size:13px; line-height:1.55; }
.selection span,.selection button { display:block; text-align:left; }
.close { float:right; padding:4px; }
@container race-hub (max-width:440px) {
  .following,.calendar:not(:has(.timer))::after { display:none; }
  .calendar { --photo:clamp(62px,min(26.4cqi,var(--panel-min) - 234px),96px); grid-template-columns:minmax(0,1fr); grid-template-rows:var(--photo) minmax(0,1fr); gap:8px; }
  .calendar .add { position:absolute; inset-block-start:0; right:0; grid-area:auto; border:0; }
  .next { display:grid; grid-template-columns:var(--photo) minmax(0,1fr); align-items:center; padding:0; background:var(--rc-data-shade); container-type:normal; }
  .next:not(.cover) { padding-right:36%; }
  .next img { position:static; width:var(--photo); height:var(--photo); z-index:0; }
  .next::before,.flag,.timer::before { display:none; }
  .caption { grid-column:2; padding-inline:clamp(6px,2.7cqi,10px); }
  .next:not(:has(img)) .caption { grid-column:1/-1; }
  .caption strong { font-size:clamp(12px,3.4cqi,16px); white-space:normal; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
  .dates { grid-area:2/1; padding-bottom:0; }
  .days { min-height:0; }
  .caption small { font-size:clamp(11px,3cqi,13px); }
  .timer { grid-area:1/1; width:36%; justify-self:end; border:0; z-index:1; pointer-events:none; }
  .timer b,.timer small { font-size:clamp(11px,12.9cqi,24px); }
  .timer small { margin-top:5px; }
  .days button { font-size:13px; padding:0 0 3px; }
  .days .scheduled::after { height:4px; }
}
@container race-hub (max-width:404px) {
  .switches :deep(.rc-switch button) { padding-inline:8px; font-size:12px; }
  .calendar .add .rc-btn { padding-inline:6px 9px; font-size:11px; gap:4px; }
}
@container race-hub (max-width:338px) {
  .switches { gap:4px; }
  .switches :deep(.rc-switch button) { padding-inline:4px; font-size:11px; }
  .calendar .add .rc-btn { padding-inline:3px 6px; font-size:10px; gap:2px; }
}
@container race-hub (max-width:300px) {
  .switches :deep(.rc-switch button) { padding-inline:2px; font-size:10px; }
}
@container race-hub (max-width:270px) {
  .calendar .add svg:first-child { width:12px; }
  .calendar .add .rc-btn__arrow { display:none; }
}
@media (max-width:900px),(pointer:coarse) {
  .hub { --panel-min:384px; --controls:46px; }
  .switches .rc-switch { padding-block:0; }
  .switches :deep(.rc-switch button),.calendar .add { min-height:44px; }
}
</style>
