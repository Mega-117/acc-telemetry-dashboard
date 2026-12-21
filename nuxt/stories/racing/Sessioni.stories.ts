// PIP-805, list 18/12 point 7 (decision D1): the views the pilot's pages show, picked by scripts/storybook_inventory.mjs
// (components reached from the real pages, most used first, no data loading of their own). Realistic sample data,
// several states each; every story marks its root with data-story for the visual and accessibility checks.
import ActivityCard from '../../app/components/cards/ActivityCard.vue'
import TrackImagePlaceholder from '../../app/components/cards/TrackImagePlaceholder.vue'
import GameLogo from '../../app/components/layout/GameLogo.vue'
import RacingSessionList from '../../app/components/sessions/RacingSessionList.vue'

export default { title: 'Racing/Sessioni e attività', tags: ['!autodocs'] }

const frame = (inner: string, width = 760) =>
  `<div data-story style="padding: 24px; width: ${width}px; display: flex; flex-direction: column; gap: 16px">${inner}</div>`

const week = [
  { date: '2026-12-13', day: 'Dom', practice: 0, qualify: 0, race: 0 },
  { date: '2026-12-14', day: 'Lun', practice: 45, qualify: 12, race: 25 },
  { date: '2026-12-15', day: 'Mar', practice: 30, qualify: 0, race: 0 },
  { date: '2026-12-16', day: 'Mer', practice: 0, qualify: 0, race: 0 },
  { date: '2026-12-17', day: 'Gio', practice: 60, qualify: 10, race: 20 },
  { date: '2026-12-18', day: 'Ven', practice: 15, qualify: 0, race: 0 },
  { date: '2026-12-19', day: 'Sab', practice: 0, qualify: 0, race: 33 },
]
const totals = { practiceTotal: { minutes: 150, sessions: 6 }, qualifyTotal: { minutes: 22, sessions: 2 },
  raceTotal: { minutes: 78, sessions: 3 } }

export const AttivitaDellaSettimana = {
  render: () => ({
    components: { ActivityCard },
    setup: () => ({ week, totals, empty: week.map(d => ({ ...d, practice: 0, qualify: 0, race: 0 })) }),
    template: frame(`
      <ActivityCard :racing="true" :data="week" v-bind="totals" :stats-link="true" />
      <ActivityCard :racing="true" :data="empty" :practice-total="{ minutes: 0, sessions: 0 }"
        :qualify-total="{ minutes: 0, sessions: 0 }" :race-total="{ minutes: 0, sessions: 0 }" />`, 520),
  }),
}

export const AttivitaContataInSessioni = {
  render: () => ({
    components: { ActivityCard },
    setup: () => ({ week: week.map(d => ({ ...d, practice: d.practice ? 2 : 0, qualify: d.qualify ? 1 : 0, race: d.race ? 1 : 0 })) }),
    template: frame(`<ActivityCard :racing="true" :data="week" :count-sessions="true"
      :practice-total="{ minutes: 0, sessions: 8 }" :qualify-total="{ minutes: 0, sessions: 2 }" :race-total="{ minutes: 0, sessions: 3 }" />`, 520),
  }),
}

const groups = [
  { date: '2026-12-19', sessions: [
    { id: 's3', time: '11:20', type: 'race', game: 'acc', track: 'Donington Park', car: 'Ferrari 296 GT3', laps: 13, stints: 2,
      bestRace: '1:28.904' },
    { id: 's2', time: '10:55', type: 'qualify', game: 'acc', track: 'Donington Park', car: 'Ferrari 296 GT3', laps: 4, stints: 1,
      bestQualy: '1:27.611' },
  ] },
  { date: '2026-12-18', sessions: [
    { id: 's1', time: '21:10', type: 'practice', game: 'acc', track: 'Monza', car: 'Ferrari 296 GT3', laps: 18, stints: 3,
      bestLap: '1:47.392' },
    { id: 's0', time: '20:40', type: 'unknown', game: 'lmu', track: 'Spa-Francorchamps', car: 'BMW M4 GT3', laps: 0, stints: 0 },
  ] },
]

export const ListaSessioni = {
  render: () => ({
    components: { RacingSessionList },
    setup: () => ({ groups, href: (id: string) => `#/sessioni/${id}` }),
    template: frame(`<RacingSessionList :groups="groups" :session-href="href" />`, 900),
  }),
}

export const ListaSessioniDiUnaPista = {
  render: () => ({
    components: { RacingSessionList },
    setup: () => ({ groups: groups.slice(0, 1) }),
    template: frame(`<RacingSessionList :groups="groups" :hide-track="true" />`, 900),
  }),
}

export const LoghiDeiGiochi = {
  render: () => ({
    components: { GameLogo },
    template: frame(`<div style="display: flex; gap: 24px; align-items: center">
      <GameLogo game-id="acc" /><GameLogo game-id="lmu" /><GameLogo game-id="iracing" /><GameLogo game-id="sconosciuto" />
    </div>`),
  }),
}

export const PistaSenzaImmagine = {
  render: () => ({
    components: { TrackImagePlaceholder },
    template: frame(`<div style="display: flex; gap: 16px">
      <div style="width: 220px"><TrackImagePlaceholder name="Donington Park" /></div>
      <div style="width: 220px"><TrackImagePlaceholder name="Una pista dal nome molto lungo da andare a capo" /></div>
    </div>`),
  }),
}
