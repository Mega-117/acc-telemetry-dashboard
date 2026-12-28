<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import RaceOptionsMenu from './RaceOptionsMenu.vue'
import { ChevronLeft, ChevronRight, Plus, X } from '@lucide/vue'
import RacingIcon from '~/components/ui/RacingIcon.vue'
import { useI18n } from '~/i18n'
import type { RaceCalendarEvent } from '~/repositories/raceCalendarRepository'
import { loadStatsSessions } from '~/repositories/statsRepository'
import { formatLocalDateKey as key, parseTelemetryDate } from '~/utils/telemetryFormat'
import { countdown, monthDays } from '~/services/telemetry/accRanking'
import { TRACK_METADATA } from '~/services/projections/trackMetadata'
import { responsiveImage } from '~/utils/responsiveImage'
import RcSegmented from '~/components/ui/RcSegmented.vue'
import AccRanking from './AccRanking.vue'

const props = defineProps<{
  track: string, uid?: string | null, now: number, events: RaceCalendarEvent[],
  blocked: boolean, reason?: string, status: string, retry: boolean
}>()
const emit = defineEmits<{ add: [date: string], edit: [event: RaceCalendarEvent], delete: [event: RaceCalendarEvent], reload: [] }>()
const { t, intlLocale } = useI18n()
const view = ref<'calendar' | 'ranking'>('calendar')
const month = ref(new Date(props.now))
const monthName = computed(() => month.value.toLocaleDateString(intlLocale.value, { month: 'long' }))
const chosen = ref('')
const chooser = ref('')
const choicesPanel = ref<HTMLElement>()
watch(chooser, (day, _, cleanup) => {
  if (!day) return
  // Safari can blur a button before click without focusing the next button.
  const outside = (event: Event) => {
    if (!choicesPanel.value?.contains(event.target as Node)) chooser.value = ''
  }
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('focusin', outside, true)
  cleanup(() => {
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('focusin', outside, true)
  })
})
const dayGrid = ref<HTMLElement>()
const today = computed(() => key(new Date(props.now)))
const days = computed(() => monthDays(month.value))
const nextRace = computed(() => props.events[0])
const first = computed(() => props.events.find(e => e.id === chosen.value) || nextRace.value)
const isNext = computed(() => first.value === nextRace.value)
const following = computed(() => isNext.value ? props.events[1] : nextRace.value)
const raceWords = computed(() => t(isNext.value ? 'overview.races.nextRace' : 'overview.races.selectedRace').split(' '))
const agenda = computed(() => eventsOn(chooser.value))
const defaultDay = computed(() => {
  const start = key(new Date(month.value.getFullYear(), month.value.getMonth(), 1))
  const focused = first.value?.startsAt.slice(0,10)
  return focused?.slice(0,7) === start.slice(0,7) ? focused : start > today.value ? start : today.value
})
watch(first, (race) => {
  if (chosen.value && race?.id !== chosen.value) chosen.value = ''
})
watch(view, () => { chooser.value = '' })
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
  chooser.value = ''
  if (!n) chosen.value = ''
}
async function selectRace(event: RaceCalendarEvent) {
  chosen.value = event.id
  const date = event.startsAt.slice(0, 10)
  chooser.value = ''
  month.value = new Date(date + 'T12:00')
  await nextTick()
  dayGrid.value?.querySelector<HTMLButtonElement>('[data-day="' + date + '"]')?.focus()
}
function eventsOn(day: string) { return props.events.filter(e => e.startsAt.slice(0,10) === day) }
function pickDay(day: string) {
  chooser.value = ''
  if (props.status || day < today.value) return
  const list = eventsOn(day)
  if (list.length > 1) {
    chooser.value = day
    void nextTick(() => dayGrid.value?.parentElement?.querySelector<HTMLButtonElement>('.race-choice')?.focus())
  } else if (list[0]) void selectRace(list[0])
  else if (!props.blocked) emit('add', day)
}
function closeChoices() {
  const date = chooser.value
  chooser.value = ''
  dayGrid.value?.querySelector<HTMLButtonElement>('[data-day="' + date + '"]')?.focus()
}
function dateLabel(date: Date) {
  return date.toLocaleDateString(intlLocale.value,{day:'numeric', month:'short'})
}
</script>

<template>
  <div class="hub">
    <div class="switches">
      <RcSegmented v-model="view" compact :options="[
        { value: 'calendar', label: t('overview.hub.calendar') },
        { value: 'ranking', label: t('overview.hub.board') },
      ]" />

    </div>
    <AccRanking v-if="view === 'ranking'" :initial-track="track" preview />
    <template v-else>
      <div class="calendar" :class="{ 'has-race': first && !status }">
        <div v-if="status" role="status">{{ status }} <button v-if="retry" @click="$emit('reload')">{{ t('common.retry') }}</button></div>
        <button v-else class="next" :class="{ cover: !first }"  :disabled="blocked" @click="first ? $emit('edit',first) : $emit('add',defaultDay)">
          <img v-if="picture" v-bind="picture" alt="">
          <template v-if="first">
            <span class="flag"><span>{{ raceWords[0] }}</span> <span>{{ raceWords.slice(1).join(' ') }}</span></span>
            <span class="caption">
              <strong :title="first.title || first.trackName">{{ first.title || first.trackName }}</strong>
              <small>{{ dateLabel(new Date(first.startsAt)) }} · {{ first.startsAt.slice(11,16) }}</small>
            </span>
          </template>
          <span v-else class="caption">
            <small>{{ month.getFullYear() }}</small>
            <strong>{{ monthName }}</strong>
          </span>
        </button>
        <RaceOptionsMenu v-if="first && !status" :key="first.id" class="event-options"
          :caption="first.trackName + ' · ' + first.startsAt.slice(11,16)"
          :label="t('overview.races.options', { title: first.title || first.trackName })"
          :disabled="blocked" :sim-grid-url="first.simGridUrl" :race-url="first.raceUrl"
          @edit="$emit('edit',first)" @delete="$emit('delete',first)" />
        <button v-if="following && !status" class="following" @click="selectRace(following)">
          <span>{{ isNext ? (following.trackName || following.title) + ' · ' + dateLabel(new Date(following.startsAt)) : t('overview.races.backToNext') }}</span>
          <ChevronRight :size="15" />
        </button>
        <button type="button" class="add" :title="blocked ? reason : t('overview.races.add')" :aria-label="t('overview.races.add')" :disabled="blocked" @click="$emit('add', defaultDay)">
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
              <button v-if="day" :data-day="key(day)" :aria-pressed="first?.startsAt.slice(0,10) === key(day)" :disabled="key(day) < today || !!status || (blocked && !eventsOn(key(day)).length)" :aria-current="today === key(day) ? 'date' : undefined"
                :aria-label="dateLabel(day)+' · '+(activity[key(day)]?.length || 0)+' '+t('overview.hub.activity')+(eventsOn(key(day)).length ? ' · '+t('overview.columns.race') : '')"
                :class="{ scheduled: eventsOn(key(day)).length }" @click="pickDay(key(day))">
                {{ day.getDate() }}
                <span><i v-for="n in new Set(activity[key(day)]?.map(item => item.type))" :key="n" :data-type="n" /></span>
              </button>
              <span v-else />
            </template>
          </div>
          <div v-if="agenda.length && !status" ref="choicesPanel" class="choices" role="group" :aria-label="dateLabel(new Date(chooser+'T12:00'))">
            <button type="button" class="close" @keydown.esc.stop="closeChoices" :aria-label="t('common.close')" @click="closeChoices"><X :size="18" /></button>
            <strong>{{ dateLabel(new Date(chooser+'T12:00')) }}</strong>
            <button v-for="race in agenda" :key="race.id" class="race-choice" @keydown.esc.stop="closeChoices" @click="selectRace(race)">
              {{ race.startsAt.slice(11,16) }} · {{ race.title || race.trackName }}
            </button>
            <button :disabled="blocked" @keydown.esc.stop="closeChoices" @click="emit('add',chooser); chooser = ''">+ {{ t('overview.races.add') }}</button>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
.hub { --controls:34px; --header-size:var(--controls); --row-gap:12px; --panel-min:clamp(298px,34vh,380px); --foot:clamp(54px,6.6vh,60px); position:relative; width:100%; flex:1 1 var(--panel-min); height:var(--panel-min); min-height:var(--panel-min); display:grid; grid-template-rows:var(--header-size) minmax(0,1fr); gap:var(--row-gap); color:var(--rc-ink); container:race-hub / inline-size; }
:where(button:not(.rc-switch button)) { border:0; background:transparent; padding:0; color:inherit; cursor:pointer; font:inherit; }
button:where(:not(.add,.rc-switch button)):hover,.days button:enabled:hover { background:var(--rc-surface-3); }
button:disabled { opacity:.45; cursor:default; }
.switches,.month,.add { display:flex; align-items:center; }
.switches { gap:8px; justify-content:space-between; }
.month button,.caption strong,.timer b,.flag { font:italic 700 clamp(13px,3.8cqi,18px)/1.1 'Racer Display',sans-serif; text-transform:uppercase; }
.switches .rc-switch { flex-shrink:0; }
.calendar .add .rc-btn { min-height:var(--controls); }
.calendar .add:disabled .rc-btn { pointer-events:none; }
.calendar .add:focus-visible { outline:2px solid var(--rc-ink); outline-offset:1px; }

.following { grid-area:2/2; justify-self:end; max-width:100%;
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
.next { grid-area:1/1; min-height:0; min-width:0; }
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
.add { position:absolute; inset-block-start:0; right:0; grid-area:auto; }
.event-options { grid-area:1/1; place-self:start end; margin:6px; z-index:1; background:var(--rc-badge-dark); box-shadow:inset 0 0 0 1px var(--rc-section-line); }
.timer { grid-column:1; display:flex; flex-direction:column; position:relative; container-type:inline-size; isolation:isolate; }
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
.calendar:not(.has-race) { grid-template-rows:minmax(0,1fr) 0; padding-block:calc(var(--foot) / 2); }
.dates { position:relative; grid-area:1/2; display:grid; grid-template-rows:33px minmax(0,1fr); min-width:0; padding-bottom:7px; }
.days button:focus-visible { outline:1px solid var(--rc-ink); outline-offset:0; }
.month { justify-content:space-between; }
.month button { min-height:32px; min-width:26px; display:grid; place-items:center; font-size:clamp(12px,3.4cqi,17px); }
.days { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:2px; text-align:center; }
.days small { font-size:11px; text-transform:uppercase; color:var(--rc-ink-check); }
.days button:disabled { opacity:.68; }
.days button { position:relative; padding-bottom:4px; font-size:14px; }
.days button[aria-current] { outline:1px solid var(--rc-edge-hover); outline-offset:-1px; }
.days .scheduled[aria-pressed=true] { box-shadow:inset 0 0 0 1px var(--rc-ink); }
.days .scheduled { background:var(--rc-red); font-weight:bold; }
.days .scheduled::after { content:''; position:absolute; bottom:0; inset-inline:0; height:6px; background:repeating-conic-gradient(var(--rc-ink) 0 25%,var(--rc-overlay-card) 0 50%) 0 0/6px 6px; }
.days .scheduled span { bottom:7px; }
.days button span { position:absolute; bottom:2px; inset-inline:0; display:flex; gap:3px; justify-content:center; }
i { width:5px; height:3px; background:var(--rc-ink); }
i[data-type="0"] { background:var(--rc-practice); }
i[data-type="1"] { background:var(--rc-qualify); }
i[data-type="2"] { background:var(--rc-red); }
.choices { position:absolute; right:0; top:0; z-index:3; max-height:100%; width:min(100%,240px); overflow:auto; background:var(--rc-badge-dark); backdrop-filter:blur(16px); border:1px solid var(--rc-section-line); padding:10px; }
.choices strong { line-height:30px; }
.choices button { display:block; min-height:36px; text-align:left; width:100%; overflow-wrap:anywhere; }
.choices .close { float:right; width:32px; text-align:center; }
@container race-hub (max-width:440px) {
  .calendar { --photo:clamp(78px,min(32cqi,max(78px,var(--panel-min) - 247px)),116px); grid-template-columns:1fr 1fr; grid-template-rows:var(--photo) 44px minmax(0,1fr); gap:5px 0; }
  .calendar:not(.has-race) { grid-template-rows:var(--photo) 0 minmax(0,1fr); padding:0; }
  .next,.calendar [role=status] { grid-area:1/1/2/3; }
  .event-options { grid-area:1/2; margin:2px; box-shadow:none; background:none; }
  .next { display:grid; grid-template-columns:var(--photo) minmax(0,1fr); align-items:center; padding:0; background:var(--rc-data-shade); container-type:normal; }
  .next img { position:static; width:var(--photo); height:var(--photo); z-index:0; }
  .next::before { display:none; }
  .flag { top:5px; left:calc(var(--photo) + 8px); font-size:clamp(8px,2.7cqi,11px); }
  .flag span,.flag span + span { padding:4px 5px; }
  .caption { grid-column:2; padding:22px 4px 0 8px; }
  .next:not(:has(img)) .caption { grid-column:1/-1; }
  .next:not(:has(img)) .flag { left:8px; }
  .caption strong { font-size:clamp(12px,4.5cqi,18px); }
  .cover .caption { display:flex; flex-direction:row-reverse; justify-content:flex-end; align-items:baseline; gap:5px; padding-top:0; }
  .cover strong { font-size:clamp(15px,6cqi,25px); }
  .cover small { font-size:clamp(12px,4.6cqi,19px); letter-spacing:0; }
  .cover small::before { position:absolute; left:calc(var(--photo) + 8px); top:24%; }
  .dates { grid-area:3/1/4/3; padding-bottom:0; }
  .days { min-height:0; }
  .timer b,.timer small { font-size:clamp(13px,11.8cqi,21px); }
  .timer::before { inset-block:1px; }
  .following { font-size:clamp(10px,3cqi,13px); gap:1px; }
  .days button { font-size:clamp(10px,3.8cqi,13px); padding:0 0 3px; }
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
@container calendar-panel (max-width:440px) {
  .hub { --panel-min:354px; }
}
@media (max-width:900px),(pointer:coarse) {
  .hub { --panel-min:436px; --controls:46px; }
  .switches .rc-switch { padding-block:0; }
  .switches :deep(.rc-switch button),.calendar .add { min-height:44px; }
}
</style>
