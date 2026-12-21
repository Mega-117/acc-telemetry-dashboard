// PIP-809 (21/12): RcButton, the one action button of the pilot UI. Playground with every prop, then the matrix of
// variants, sizes and states. Each story marks its root with data-story for the visual and accessibility checks.
import { ChartColumnIncreasing, Trash2 } from '@lucide/vue'
import RcButton from '../../app/components/ui/RcButton.vue'

export default {
  title: 'Componenti/Pulsante',
  component: RcButton,
  argTypes: {
    variant: { control: 'inline-radio', options: ['secondary', 'primary', 'danger'], description: 'secondary: azione normale · primary: l\'azione principale della zona (una sola) · danger: elimina, revoca' },
    compact: { control: 'boolean', description: 'Misura 34 px, per righe, barre e tabelle' },
    toggle: { control: 'boolean', description: 'Scelta acceso/spento (aria-pressed), colore da --rc-toggle-color' },
    pressed: { control: 'boolean' },
    arrow: { control: 'boolean', description: 'Freccia finale: porta da un\'altra parte' },
    disabled: { control: 'boolean' },
  },
  args: { variant: 'secondary', compact: false, toggle: false, pressed: false, arrow: false, disabled: false },
}

const frame = (inner: string) => `<div data-story style="padding: 24px; display: grid; gap: 16px">${inner}</div>`
const row = (inner: string) => `<div style="display: flex; gap: 16px; flex-wrap: wrap; align-items: center">${inner}</div>`

export const Prova = {
  render: (args: Record<string, unknown>) => ({
    components: { RcButton },
    setup: () => ({ args }),
    template: frame(`<div><RcButton v-bind="args">Salva</RcButton></div>`),
  }),
}

export const Varianti = {
  render: () => ({
    components: { RcButton, ChartColumnIncreasing, Trash2 },
    template: frame(`
      ${row(`<RcButton variant="primary">Salva</RcButton><RcButton>Annulla</RcButton><RcButton arrow>Dettagli pista</RcButton>
        <RcButton><template #icon><ChartColumnIncreasing :size="18" :stroke-width="1.8" aria-hidden="true" /></template>Statistiche</RcButton>
        <RcButton variant="danger"><template #icon><Trash2 :size="18" :stroke-width="1.8" aria-hidden="true" /></template>Elimina</RcButton>`)}
      ${row(`<RcButton compact variant="primary">Aggiungi</RcButton><RcButton compact>Condividi giro</RcButton><RcButton compact variant="danger">Revoca</RcButton><RcButton compact arrow>Apri</RcButton>`)}
      ${row(`<RcButton to="/sessioni" arrow>Link interno (NuxtLink)</RcButton><RcButton href="https://racercore.app">Link esterno</RcButton>`)}`),
  }),
}

export const Stati = {
  render: () => ({
    components: { RcButton },
    template: frame(`
      ${row(`<RcButton variant="primary" disabled>Disattivato</RcButton><RcButton disabled>Disattivato</RcButton><RcButton variant="danger" disabled>Disattivato</RcButton>`)}
      ${row(`<RcButton>Un testo molto lungo che deve restare su una riga sola</RcButton>`)}`),
  }),
}

export const Interruttore = {
  render: () => ({
    components: { RcButton },
    template: frame(row(`
      <RcButton compact toggle pressed>Confronto</RcButton>
      <RcButton compact toggle style="--rc-toggle-color: #0076ff">Stint 1</RcButton>
      <RcButton compact toggle pressed style="--rc-toggle-color: #ffc400">Stint 2</RcButton>
      <RcButton compact toggle disabled>Stint 3</RcButton>`)),
  }),
}
