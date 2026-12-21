// PIP-809 (21/12): the fields of the pilot UI - text, drop-down, tick box, slider, switch. Each story marks its root
// with data-story for the visual and accessibility checks.
import { ref } from 'vue'
import RacingSwitch from '../../app/components/ui/RacingSwitch.vue'
import RcCheckbox from '../../app/components/ui/RcCheckbox.vue'
import RcSelect from '../../app/components/ui/RcSelect.vue'
import RcSlider from '../../app/components/ui/RcSlider.vue'
import RcTextField from '../../app/components/ui/RcTextField.vue'

export default { title: 'Componenti/Campi' }

const frame = (inner: string, width = 'auto') => `<div data-story style="padding: 24px; display: grid; gap: 20px; width: ${width}">${inner}</div>`

export const CampoDiTesto = {
  render: () => ({
    components: { RcTextField },
    setup: () => ({ a: ref(''), b: ref('FMP Italia GT3 Challenge'), c: ref('Monz'), d: ref('https://simgrid.com/...') }),
    template: frame(`
      <RcTextField v-model="a" label="Nome della gara" placeholder="Es. Endurance di Spa" />
      <RcTextField v-model="b" label="Campionato" optional="facoltativo" />
      <RcTextField v-model="c" label="Pista" error="Scegli una pista dell'elenco" />
      <RcTextField v-model="d" label="Link" type="url" disabled />`, '420px'),
  }),
}

export const Tendina = {
  render: () => ({
    components: { RcSelect },
    setup: () => ({ track: ref('all'), type: ref('all'), car: ref('ferrari'), tracks: [{ value: 'all', label: 'Tutte le piste' }, { value: 'monza', label: 'Monza' }, { value: 'spa', label: 'Spa-Francorchamps' }],
      types: [{ value: 'all', label: 'Tutte' }, { value: 'practice', label: 'Prove libere' }, { value: 'race', label: 'Gara' }],
      cars: [{ value: 'ferrari', label: 'Ferrari 296 GT3' }, { value: 'porsche', label: 'Porsche 992 GT3 R' }] }),
    template: frame(`
      <div style="display: flex; gap: 16px; flex-wrap: wrap; align-items: center">
        <RcSelect v-model="track" aria-label="Pista" :options="tracks" />
        <RcSelect v-model="track" aria-label="Pista, disattivata" :options="tracks" disabled />
      </div>
      <div style="display: flex; gap: 12px; flex-wrap: wrap; align-items: center">
        <RcSelect v-model="type" aria-label="Tipo di sessione" :options="types" compact />
        <RcSelect v-model="car" aria-label="Auto" :options="cars" compact width="car" />
      </div>`),
  }),
}

export const CasellaDiSpunta = {
  render: () => ({
    components: { RcCheckbox },
    setup: () => ({ a: ref(true), b: ref(false), c: ref(true) }),
    template: frame(`
      <RcCheckbox v-model="a">Ho letto e accetto i <a href="#">termini di servizio</a></RcCheckbox>
      <RcCheckbox v-model="b">Invia statistiche d'uso anonime per migliorare Racer Core</RcCheckbox>
      <RcCheckbox v-model="c" disabled>Opzione bloccata</RcCheckbox>`, '460px'),
  }),
}

export const Cursore = {
  render: () => ({
    components: { RcSlider },
    setup: () => ({ v: ref(80), s: ref(1.2), d: ref(40) }),
    template: frame(`
      <RcSlider v-model="v" label="Volume di Sara" unit="%" />
      <RcSlider v-model="s" label="Dimensione dell'HUD" :min="0.5" :max="2" :step="0.1" unit="×" />
      <RcSlider v-model="d" label="Bloccato" disabled unit="%" />`, '360px'),
  }),
}

export const Interruttore = {
  render: () => ({
    components: { RacingSwitch },
    template: frame(`
      <RacingSwitch :model-value="true" label="Sara attiva" />
      <RacingSwitch :model-value="false" label="Sara spenta" />
      <RacingSwitch :model-value="true" label="Bloccato" :disabled="true" />`),
  }),
}
