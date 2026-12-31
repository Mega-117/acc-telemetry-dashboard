<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import RaceOptionsMenu from './RaceOptionsMenu.vue'
import { ChevronLeft, ChevronRight, Plus, X } from '@lucide/vue'
import RacingIcon from '~/components/ui/RacingIcon.vue'
import { useI18n } from '~/i18n'
import type { RaceCalendarEvent } from '~/repositories/raceCalendarRepository'
import { loadStatsSessions } from '~/repositories/statsRepository'
import { formatLocalDateKey as key, parseTelemetryDate } from '~/utils/telemetryFormat'
import { countdown, monthDays, rankingCategory } from '~/services/telemetry/accRanking'
import { TRACK_METADATA } from '~/services/projections/trackMetadata'
import { responsiveImage } from '~/utils/responsiveImage'
import RcButton from '~/components/ui/RcButton.vue'
import RcSegmented from '~/components/ui/RcSegmented.vue'
import AccRanking from './AccRanking.vue'

const props = defineProps<{
  track: string, sessionCar?: string, uid?: string | null, now: number, events: RaceCalendarEvent[],
  blocked: boolean, reason?: string, status: string, retry: boolean
}>()
const emit = defineEmits<{ add: [date: string], edit: [event: RaceCalendarEvent], delete: [event: RaceCalendarEvent], reload: [] }>()
const { t, intlLocale } = useI18n()
const view = ref<'calendar' | 'ranking'>('calendar')
const previewCategory = computed(() => rankingCategory(props.sessionCar || ''))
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
// Local Electron standings preview only.
const demoRanking = import.meta.env.VITE_ACC_RANKING_SPARK !== '1' && import.meta.env.DEV && import.meta.client && 'electronAPI' in window
const picture = computed(() => {
  if (!first.value) {
    const number = String(month.value.getMonth() + 1).padStart(2, '0')
    return responsiveImage('/calendar/' + number + '.webp')
  }
  const name = first.value.trackName.trim().toLowerCase()
  const track = Object.values(TRACK_METADATA).find(item => item.name.toLowerCase() === name || item.id === name)
  return track ? { ...responsiveImage(track.image, '/', '260px'), 'data-track': track.id } : null
})
const clock = computed(() => first.value ? countdown(Date.parse(first.value.startsAt)-props.now).replace(/^(?:(\d+)d )?/, (_,days) => String(days || 0).padStart(2,'0')+':') : '')
const loaded = ref(false)
watch(() => props.uid, async (uid,_,cleanup) => {
  let active = true
  cleanup(() => { active = false })
  activity.value = {}
  loaded.value = false
  if (!uid) return
  const list = await loadStatsSessions(uid).catch(() => null)
  if (!active) return
  if (!list) return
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
  <div class="hub" :class="{ 'hub--ranking': view === 'ranking' }">
    <div class="switches">
      <RcSegmented v-model="view" compact :options="[
        { value: 'calendar', label: t('overview.hub.calendar') },
        { value: 'ranking', label: t('overview.hub.board') },
      ]" />
      <template v-if="view === 'ranking'">
        <RcButton class="full-ranking" compact arrow :aria-label="t('overview.hub.full')"
          :to="'/classifica?track='+encodeURIComponent(track)+'&category='+previewCategory">
          <span>{{ t('overview.hub.full') }}</span>
        </RcButton>
      </template>
    </div>
    <AccRanking v-if="view === 'ranking'" :initial-track="track" :demo-count="3" :demo-car="demoRanking ? sessionCar : undefined" :initial-category="previewCategory" preview />
    <template v-else>
      <div class="calendar" :class="{ 'has-race': first && !status }">
        <div v-if="status" role="status">{{ status }} <button v-if="retry" @click="$emit('reload')">{{ t('common.retry') }}</button></div>
        <button v-else class="next" :class="{ cover: !first }"  :disabled="blocked" @click="first ? $emit('edit',first) : $emit('add',defaultDay)">
          <span v-if="picture" class="artwork"><img v-bind="picture" alt=""></span>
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

          </div>
          <div ref="dayGrid" class="days" :style="{ gridTemplateRows: '20px repeat('+days.length/7+',minmax(0,1fr))' }">
            <small v-for="name in weekdays" :key="name">{{ name }}</small>
            <template v-for="(day,index) in days" :key="index">
              <button v-if="day" :data-day="key(day)" :aria-pressed="first?.startsAt.slice(0,10) === key(day)" :disabled="key(day) < today || !!status || (blocked && !eventsOn(key(day)).length)" :aria-current="today === key(day) ? 'date' : undefined"
                :aria-label="dateLabel(day)+(loaded ? ' · '+(activity[key(day)]?.length || 0)+' '+t('overview.hub.activity') : '')+(eventsOn(key(day)).length ? ' · '+t('overview.columns.race') : '')"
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
.hub {
  --rc-race-photo-fade: #0005;
  --rc-race-photo-mask: #000d;
  --rc-race-photo-ink: #000;
  --rc-race-photo-shadow: rgb(0 0 0 / 55%);
  --controls:34px; --header-size:var(--controls); --row-gap:12px; --panel-min:clamp(298px,34vh,380px); --foot:clamp(54px,6.6vh,60px); position:relative; width:100%; flex:1 1 var(--panel-min); height:var(--panel-min); min-height:var(--panel-min); display:grid; grid-template-rows:var(--header-size) minmax(0,1fr); gap:var(--row-gap); color:var(--rc-ink); container:race-hub / inline-size; }
:where(button:not(.rc-switch button)) { border:0; background:transparent; padding:0; color:inherit; cursor:pointer; font:inherit; }
button:where(:not(.add,.rc-switch button)):hover,.days button:enabled:hover { background:var(--rc-surface-3); }
button:disabled { opacity:.45; cursor:default; }
.switches,.month,.add { display:flex; align-items:center; }
.switches { gap:8px; justify-content:space-between; }
.month button,.caption strong,.timer b,.flag { font:italic 700 clamp(13px,3.8cqi,18px)/1.1 'Racer Display',sans-serif; text-transform:uppercase; }
.switches .rc-switch { flex-shrink:0; }
.switches .full-ranking { min-height:var(--controls); flex-shrink:0; }
@container race-hub (max-width:470px) {
  .switches .full-ranking { padding-inline:8px; font-size:11px; gap:4px; }
}
@container race-hub (max-width:430px) {
  .switches .full-ranking span { display:none; }
  .switches .full-ranking { min-width:34px; justify-content:center; }
}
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
.artwork { display:contents; }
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
.timer b,.timer small { display:flex; justify-content:center; font-size:clamp(20px,11cqi,29px); }
.timer b span { width:.67em; text-align:center; }
.timer b .colon { width:.4em; }
/* One unit spans two digits and the space of one separator. */
.timer small { display:grid; grid-template-columns:repeat(4,1.74em); text-align:center; margin-top:1px; line-height:1.08; }
.timer small span { font-size:11.5px; font-weight:600; }
.timer:has(b span:nth-child(12)) small { grid-template-columns:2.41em repeat(3,1.74em); }
.calendar:not(.has-race) { grid-template-rows:minmax(0,1fr) 0; padding-block:calc(var(--foot) / 2); }
.dates { position:relative; grid-area:1/2; display:grid; grid-template-rows:33px minmax(0,1fr); min-width:0; padding-bottom:7px; }
.days button:focus-visible { outline:1px solid var(--rc-ink); outline-offset:0; }
.month { justify-content:space-between; }
.month button { min-height:32px; min-width:26px; display:grid; place-items:center; font-size:clamp(12px,3.4cqi,17px); }
.days { display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); gap:2px; text-align:center; }
.days small { font-size:12px; text-transform:uppercase; color:var(--rc-ink-check); }
.days button:disabled { opacity:.68; }
.days { container-type:inline-size; }
.days button {
  position:relative; place-self:center; min-width:0; box-sizing:border-box;
  height:min(100%, calc((100cqi - 12px) / 7)); aspect-ratio:1;
  padding:0; font-size:14px;
}
.days button:has(i), .days button.scheduled { padding-bottom:4px; }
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
@media (min-width:1051px) and (pointer:fine) {
  .hub { --panel-min:310px; }
  @container calendar-panel (min-width:441px) {
    .hub {
      --row-gap:var(--calendar-control-gap, 18px);
      --panel-min:314px;
    }
  }
  @container race-hub (min-width:441px) {
    .calendar { grid-template-columns:min(45%,245px) minmax(0,1fr); }
    .calendar:not(.has-race) { padding-block:0; }

    // The full-width artwork moves only vertically. Each focus is measured from
    // the top of the source image, leaving the bottom strip for the race title.
    .calendar.has-race { --foot:46px; }
    .next:not(.cover) {
      grid-row:1 / -1;
      container-type:size;
      padding-bottom:52px;
      background:transparent;
    }
    .calendar.has-race .timer {
      pointer-events:none;
      &::before {
        inset:1px 0 1px 5%;
        background:linear-gradient(90deg, color-mix(in srgb,var(--rc-red) 10%,transparent), color-mix(in srgb,var(--rc-red) 8%,transparent) 58%, transparent);
      }
      b, small { font-size:clamp(18px,9.2cqi,22px); }
    }
    .calendar.has-race .event-options { margin-bottom:2px; }
    .next:not(.cover) img {
      width:100%;
      height:auto;
      min-height:100%;
      object-fit:cover;
      left:50%;
      translate:-50% clamp(100cqh + 62px - 100%, 50cqh - 19px - var(--focus, 50%), 0px);
      transform-origin:50% var(--focus, 50%);
      &[data-track=monza] { --focus:51%; }
      &[data-track=donington], &[data-track=donington_park] { --focus:50%; }
      &[data-track=spa], &[data-track=spa_francorchamps] { --focus:26%; }
      &[data-track=paul_ricard] { --focus:51%; }
      &[data-track=valencia] { --focus:26%; }
      &[data-track=barcelona] { --focus:27%; }
      &[data-track=brands_hatch] { --focus:35%; }
      &[data-track=hungaroring] { --focus:43%; }
      &[data-track=imola] { --focus:50%; }
      &[data-track=kyalami] { --focus:33%; }
      &[data-track=laguna_seca] { --focus:33%; }
      &[data-track=misano] { --focus:30%; }
      &[data-track=mount_panorama] { --focus:31%; }
      &[data-track=nurburgring] { --focus:45%; }
      &[data-track=nordschleife] { --focus:54%; }
      &[data-track=oulton_park] { --focus:29%; }
      &[data-track=silverstone] { --focus:30%; }
      &[data-track=snetterton] { --focus:29%; }
      &[data-track=suzuka] { --focus:50%; }
      &[data-track=watkins_glen] { --focus:25%; }
      &[data-track=zandvoort] { --focus:35%; }
      &[data-track=zolder] { --focus:26%; }
      &[data-track=cota] { --focus:49%; }
      &[data-track=indianapolis] { --focus:27%; }
      &[data-track=red_bull_ring] { --focus:30%; }
    }
    // Keep calendar repaints separate from the masked image.
    .next, .calendar.has-race .timer { text-shadow:0 1px 3px var(--rc-race-photo-shadow); }
    .next { transform:translateZ(0); }
    .next:hover { background:transparent; }
    @media (prefers-reduced-motion:no-preference) {
      // Start and finish on the same rasterization path as the hover return.
      @keyframes settle-cover { from { transform:scale(1); } to { transform:none; } }
      .next img { animation:settle-cover 160ms ease-out; transition:transform 240ms ease-out; }
      .next:enabled:hover img { transform:scale(1.03); }
    }
    // Anchor the fade to the viewport even when the circuit image is taller.
    .next:not(.cover) .artwork { display:block; position:absolute; inset:0; z-index:-2; }
    .next.cover img, .next:not(.cover) .artwork { mask-image:linear-gradient(var(--rc-race-photo-ink) 74%, var(--rc-race-photo-mask) 85%, transparent 100%); }
    .next.cover::before, .next:not(.cover)::before { background:linear-gradient(transparent 58%, var(--rc-race-photo-fade) 82%, transparent 100%); }
    .next .flag { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
    .next:not(.cover) .caption { padding-right:28px; }
    .event-options { place-self:end end; background:none; box-shadow:none; filter:drop-shadow(0 1px 3px var(--rc-race-photo-ink)); }
    .event-options :deep(.race-options__toggle) { width:28px; height:28px; padding:4px; }
    .event-options :deep(svg) { width:20px; height:20px; }
    .days small { font-size:12px; }
    .calendar.has-race .dates { grid-row:1 / -1; padding-bottom:16px; }
    .calendar.has-race .following ~ .dates { padding-bottom:40px; }
    .following { align-self:end; }
    .days button { font-size:16px; }
    .days i { width:6px; height:4px; }
  }
}
@container race-hub (max-width:440px) {
  .calendar {
    --photo:clamp(124px,41cqi,148px);
    grid-template-columns:var(--photo) minmax(0,1fr);
    gap:0;
  }
  .calendar, .calendar:not(.has-race) { grid-template-rows:var(--photo) auto minmax(0,1fr); padding:0; }
  .next,.calendar [role=status] { grid-area:1/1/2/3; }
  .event-options { grid-area:1/2; margin:0; box-shadow:none; background:none; }
  .event-options :deep(.race-options__toggle) {
    width:44px; height:44px; padding:0 1px 0 0; place-items:start end;
  }
  .next { display:grid; grid-template-columns:var(--photo) minmax(0,1fr); align-items:center; padding:0; background:var(--rc-data-shade); container-type:normal; }
  .next img { position:static; width:var(--photo); height:var(--photo); z-index:0; }
  .next::before,.flag { display:none; }
  .caption { grid-column:2; padding-inline:10px 4px; gap:2px; }
  .next:not(.cover) .caption { align-self:end; margin-bottom:calc(var(--photo) * .32 + 12px); }
  .next:not(:has(img)) .caption { grid-column:1/-1; }
  .next:not(.cover) strong {
    font-size:clamp(15px,5.5cqi,20px); line-height:1.04;
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2;
    white-space:normal; overflow-wrap:anywhere; text-wrap:balance;
  }
  .next:not(.cover) small { font-size:14px; line-height:1.2; }
  .cover .caption { gap:4px; }
  .cover strong { font-size:clamp(18px,calc(10cqi - 6px),33px); }
  .cover small { font-size:clamp(16px,6cqi,22px); letter-spacing:.08em; }
  .dates { grid-area:3/1/4/3; padding:8px 0 0; }
  .days { min-height:0; }
  .timer { grid-area:1/2; align-self:end; height:32%; margin:0 6px 3px 10px; pointer-events:none; }
  .timer b,.timer small { font-size:clamp(16px,12.4cqi,22px); }
  .timer small span { line-height:1; }
  .month button { font-size:14px; }
  .days small { font-size:12px; }
  .timer::before { inset:2px 4px 2px 5%; }
  .following { grid-column:1/-1; font-size:clamp(12px,3.8cqi,14px); gap:1px; }
  .days button { font-size:clamp(14px,4.3cqi,15px); }
  .days .scheduled::after { height:4px; }
}
@container race-hub (max-width:404px) {
  .switches :deep(.rc-switch button) { padding-inline:8px; font-size:12px; }
  .calendar .add .rc-btn { padding-inline:6px 9px; font-size:12px; gap:4px; }
}
@container race-hub (max-width:338px) {
  .switches { gap:4px; }
  .switches :deep(.rc-switch button) { padding-inline:4px; font-size:12px; }
  .calendar .add .rc-btn { padding-inline:10px 12px; font-size:12px; justify-content:center; }
  .calendar .add svg:first-child { display:none; }
}
@container race-hub (min-width:301px) and (max-width:338px) {
  .switches:has(+ .calendar) :deep(.rc-switch button) { padding-inline:5px; font-size:12px; }
}
@container race-hub (max-width:338px) {
  .calendar .add .rc-btn__arrow { display:none; }
}
@container race-hub (max-width:300px) {
  .switches :deep(.rc-switch button) { padding-inline:2px; }
  .calendar .add .rc-btn { width:44px; min-width:44px; padding:0; gap:0; justify-content:center; }
  .calendar .add .rc-btn > span { display:none; }
  .calendar .add svg:first-child { display:block; position:absolute; inset:0; margin:auto; }
  .calendar { --photo:clamp(108px,41cqi,124px); }
  .timer::before { left:0; }
}
@media (max-width:1050px),(pointer:coarse) {
  .hub { --panel-min:436px; --controls:46px; }
  .switches .rc-switch { padding-block:0; }
  .switches :deep(.rc-switch button),.calendar .add { min-height:44px; }
}
// In the single-column layout the ranking can size itself independently of the calendar.
@media (max-width:900px) {
  .hub--ranking {
    flex:none;
    height:auto;
    min-height:0;
    grid-template-rows:var(--header-size) auto;
  }
  .hub--ranking :deep(.mini .podium) { flex:none; height:clamp(160px,48cqi,212px); }
  .hub--ranking :deep(.mini .podium .position) { bottom:36%; }
  .hub--ranking :deep(.mini .line) { min-height:44px; }
}
// Stacked photo, six weeks and the optional second event.
@container calendar-panel (max-width:440px) {
  .hub { --panel-min:490px; }
}
</style>
