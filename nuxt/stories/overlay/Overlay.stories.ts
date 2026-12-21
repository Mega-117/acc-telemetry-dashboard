// PIP-809 (21/12): the in-game surfaces of the pilot - Ctrl+K Box panel (every state of services/overlay/
// boxPanelStates.ts, the same fake states as the dev page), countdown, tyre / damage / weather HUDs and standings
// with sample live data. Each story marks its root with data-story.
import ControlKEngineerPanel from '../../app/components/overlay/ControlKEngineerPanel.vue'
import DamageRaceHud from '../../app/components/overlay/DamageRaceHud.vue'
import QuickCountdown from '../../app/components/overlay/QuickCountdown.vue'
import RaceWeatherHud from '../../app/components/overlay/RaceWeatherHud.vue'
import StandingsHud from '../../app/components/overlay/StandingsHud.vue'
import TyreRaceHud from '../../app/components/overlay/TyreRaceHud.vue'
import TyreSlipHud from '../../app/components/overlay/TyreSlipHud.vue'
import { BOX_PANEL_STATES } from '../../app/services/overlay/boxPanelStates'
import { sampleFastState, sampleStandings } from './hudSamples'

export default { title: 'Overlay e HUD/In gioco', tags: ['!autodocs'] }

const card = 'width: 409px; padding: 16px; background: #141417; border: 1px solid #ffffff22; color: #eee'
const label = 'margin: 0 0 8px; color: #b3b3b8; font: 600 13px/1.2 Inter, sans-serif'

export const PannelloBoxCtrlK = {
  render: () => ({
    components: { ControlKEngineerPanel },
    setup: () => ({ states: BOX_PANEL_STATES, card, label }),
    template: `<div data-story style="display: grid; grid-template-columns: repeat(auto-fill, 445px); gap: 24px; padding: 24px; align-items: start">
      <section v-for="s in states" :key="s.id"><h2 :style="label">{{ s.title }}</h2><div :style="card"><ControlKEngineerPanel :engineer="s.engineer" :api="s.api" :popup="s.popup === true" /></div></section>
    </div>`,
  }),
}

export const ContoAllaRovescia = {
  render: () => ({
    components: { QuickCountdown },
    setup: () => ({ card, label }),
    template: `<div data-story style="display: flex; gap: 24px; padding: 24px; flex-wrap: wrap; align-items: start">
      <section><h2 :style="label">Pronto</h2><div :style="card"><QuickCountdown status="idle" display="01:30" /></div></section>
      <section><h2 :style="label">In corso</h2><div :style="card"><QuickCountdown status="running" display="00:42" /></div></section>
      <section><h2 :style="label">Finito</h2><div :style="card"><QuickCountdown status="finished" display="00:00" /></div></section>
    </div>`,
  }),
}

const hudBox = 'padding: 16px; background: #000000b3'

export const HudGommeDanniMeteo = {
  render: () => ({
    components: { TyreRaceHud, TyreSlipHud, DamageRaceHud, RaceWeatherHud },
    setup: () => ({ fs: sampleFastState(), rain: sampleFastState({ rainIntensity: 2, rainIntensity10Min: 3, rainIntensity30Min: 4 }), label, hudBox }),
    template: `<div data-story style="display: flex; gap: 24px; padding: 24px; flex-wrap: wrap; align-items: start">
      <section><h2 :style="label">Gomme in gara</h2><div :style="hudBox"><TyreRaceHud :fast-state="fs" /></div></section>
      <section><h2 :style="label">Slittamento</h2><div :style="hudBox"><TyreSlipHud :fast-state="fs" /></div></section>
      <section><h2 :style="label">Danni</h2><div :style="hudBox"><DamageRaceHud :fast-state="fs" /></div></section>
      <section><h2 :style="label">Meteo: asciutto</h2><div :style="hudBox"><RaceWeatherHud :fast-state="fs" /></div></section>
      <section><h2 :style="label">Meteo: pioggia in arrivo</h2><div :style="hudBox"><RaceWeatherHud :fast-state="rain" /></div></section>
    </div>`,
  }),
}

export const Classifica = {
  render: () => ({
    components: { StandingsHud },
    setup: () => ({ model: sampleStandings() }),
    template: `<div data-story style="padding: 24px"><StandingsHud :model="model" :background-opacity="0.6" /></div>`,
  }),
}
