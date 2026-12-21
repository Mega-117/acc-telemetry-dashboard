// PIP-809 (21/12): the foundations of Racer Core's look - colours, fonts, spaces, corners, motion, icons - drawn
// from app/assets/scss/_rc-tokens.scss and the real icon components. Each story marks its root with data-story.
import * as Lucide from '@lucide/vue'
import scss from '../../app/assets/scss/_rc-tokens.scss?raw'
import RacingIcon from '../../app/components/ui/RacingIcon.vue'
import { parseRcTokens } from './rcTokens'

export default { title: 'Basi/Fondamenta', tags: ['!autodocs'] }

const tokens = parseRcTokens(scss)
const byGroup = (...groups: string[]) => tokens.filter(t => groups.includes(t.group))
const LABEL: Record<string, string> = { 'Brand and actions': 'Marchio e azioni', 'Text': 'Testo', 'Surfaces and lines': 'Superfici e linee', 'Session colours': 'Colori delle sessioni', 'States': 'Stati' }
const page = 'padding: 24px; color: var(--rc-ink); font-family: var(--rc-font-body); display: grid; gap: 28px'
const h = 'margin: 0 0 12px; font: italic 700 18px/1.2 var(--rc-font-display); text-transform: uppercase'
const code = 'font: 12px/1.4 ui-monospace, Consolas, monospace; color: var(--rc-ink-muted)'

export const Colori = {
  render: () => ({
    setup: () => ({ groups: Object.keys(LABEL).map(g => ({ g: LABEL[g], list: byGroup(g) })), h, code, page }),
    template: `<div data-story :style="page">
      <section v-for="x in groups" :key="x.g">
        <h3 :style="h">{{ x.g }}</h3>
        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 12px">
          <div v-for="t in x.list" :key="t.name" data-test="token">
            <div :style="{ height: '44px', background: 'var(' + t.name + ')', boxShadow: 'inset 0 0 0 1px #ffffff30' }" />
            <div style="margin-top: 6px; font-size: 13px">{{ t.name }}</div>
            <div :style="code">{{ t.value }}<span v-if="t.note"> · {{ t.note }}</span></div>
          </div>
        </div>
      </section>
    </div>`,
  }),
}

export const Tipografia = {
  render: () => ({
    setup: () => ({ fonts: byGroup('Fonts'), sizes: byGroup('Text sizes'), h, code, page }),
    template: `<div data-story :style="page">
      <section>
        <h3 :style="h">Famiglie</h3>
        <div v-for="t in fonts" :key="t.name" data-test="token" style="padding: 10px 0; border-bottom: 1px solid var(--rc-divider-soft)">
          <div :style="{ fontFamily: 'var(' + t.name + ')', fontSize: '26px', fontStyle: t.name === '--rc-font-display' ? 'italic' : 'normal', fontWeight: 700, textTransform: t.name.includes('display') ? 'uppercase' : 'none' }">Monza 1:47.312 · Gara</div>
          <div :style="code">{{ t.name }} · {{ t.note }}</div>
        </div>
      </section>
      <section>
        <h3 :style="h">Misure del testo</h3>
        <div v-for="t in sizes" :key="t.name" data-test="token" style="display: flex; gap: 16px; align-items: baseline; padding: 6px 0">
          <span :style="{ fontSize: 'var(' + t.name + ')' }">Ultimo giro 1:47.312</span><span :style="code">{{ t.name }}: {{ t.value }}</span>
        </div>
      </section>
    </div>`,
  }),
}

export const SpaziEControlli = {
  render: () => ({
    setup: () => ({ spaces: byGroup('Spaces'), controls: byGroup('Controls'), h, code, page }),
    template: `<div data-story :style="page">
      <section>
        <h3 :style="h">Spazi</h3>
        <div v-for="t in spaces" :key="t.name" data-test="token" style="display: flex; gap: 16px; align-items: center; padding: 4px 0">
          <div :style="{ width: 'var(' + t.name + ')', height: '16px', background: 'var(--rc-red)' }" /><span :style="code">{{ t.name }}: {{ t.value }}</span>
        </div>
      </section>
      <section>
        <h3 :style="h">Altezze dei controlli e angolo tagliato</h3>
        <div v-for="t in controls" :key="t.name" data-test="token" style="display: flex; gap: 16px; align-items: center; padding: 4px 0">
          <div :style="{ width: 'var(' + t.name + ')', height: 'var(' + t.name + ')', boxShadow: 'inset 0 0 0 1px var(--rc-edge)' }" /><span :style="code">{{ t.name }}: {{ t.value }} {{ t.note && '· ' + t.note }}</span>
        </div>
      </section>
    </div>`,
  }),
}

export const Movimento = {
  render: () => ({
    setup: () => ({ motion: byGroup('Motion'), h, code, page }),
    template: `<div data-story :style="page">
      <h3 :style="h">Durate e curva</h3>
      <div v-for="t in motion" :key="t.name" data-test="token" style="padding: 4px 0"><span :style="code">{{ t.name }}: {{ t.value }}</span></div>
      <p style="margin: 0; color: var(--rc-ink-muted); font-size: 13px">Passaggio del mouse: --rc-motion-fast. Messaggi ed errori che compaiono: --rc-motion. Indicatori che scorrono (selettore di vista, barra): --rc-motion-slide con --rc-ease. Con «riduci movimento» del sistema le animazioni si spengono.</p>
    </div>`,
  }),
}

const lucideNames = ['X', 'LoaderCircle', 'Info', 'Flag', 'ChevronRight', 'ChevronLeft', 'ChevronDown', 'ChevronUp', 'Check', 'ArrowLeft', 'ArrowRight', 'ArrowUpRight', 'ArrowDownRight', 'Wrench', 'Target', 'Gauge', 'Fuel', 'CircleCheck', 'CircleX', 'CircleAlert', 'CirclePlus', 'CircleMinus', 'CircleDot', 'Volume2', 'VolumeX', 'Trophy', 'Toolbox', 'Route', 'Power', 'Play', 'Headset', 'Bell', 'Timer', 'Settings', 'RotateCcw', 'Radio', 'Pencil', 'Mic', 'MapPinPlus', 'Map', 'LockKeyhole', 'ListOrdered', 'Languages', 'Keyboard', 'ExternalLink', 'Ellipsis', 'Clock3', 'ChevronsUpDown', 'ChartNoAxesCombined', 'ChartColumnIncreasing', 'CalendarDays']
  .filter(n => n in Lucide)

export const Icone = {
  render: () => ({
    components: { RacingIcon },
    setup: () => ({ racing: ['flag', 'stopwatch', 'gauge', 'chart', 'chevron', 'share', 'compare'], lucide: lucideNames.map(n => ({ n, c: (Lucide as Record<string, unknown>)[n] })), h, code, page }),
    template: `<div data-story :style="page">
      <section>
        <h3 :style="h">Icone di Racer Core (UiRacingIcon)</h3>
        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 12px">
          <div v-for="n in racing" :key="n" data-test="token" style="display: grid; justify-items: center; gap: 6px; padding: 12px; box-shadow: inset 0 0 0 1px var(--rc-divider-soft)">
            <RacingIcon :name="n" :size="28" /><span :style="code">{{ n }}</span>
          </div>
        </div>
      </section>
      <section>
        <h3 :style="h">Icone Lucide usate nell'app (@lucide/vue, tratto 1.8)</h3>
        <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 12px">
          <div v-for="i in lucide" :key="i.n" data-test="token" style="display: grid; justify-items: center; gap: 6px; padding: 12px; box-shadow: inset 0 0 0 1px var(--rc-divider-soft)">
            <component :is="i.c" :size="22" :stroke-width="1.8" aria-hidden="true" /><span :style="code">{{ i.n }}</span>
          </div>
        </div>
      </section>
    </div>`,
  }),
}
