// PIP-805 (17/12): the base components with their states. Each story marks its root with data-story so the
// visual and accessibility checks can tell a rendered story from an empty page.
import BaseButton from '../app/components/ui/BaseButton.vue'
import BaseInput from '../app/components/ui/BaseInput.vue'
import FormError from '../app/components/ui/FormError.vue'
import PaginationControls from '../app/components/ui/PaginationControls.vue'
import RacingSwitch from '../app/components/ui/RacingSwitch.vue'

export default { title: 'Componenti/Base' }

const frame = (inner: string) => `<div data-story style="padding: 24px; display: flex; gap: 16px; flex-wrap: wrap; align-items: center">${inner}</div>`

export const Pulsanti = {
  render: () => ({
    components: { BaseButton },
    template: frame(`
      <BaseButton variant="primary">Salva</BaseButton>
      <BaseButton variant="secondary">Annulla</BaseButton>
      <BaseButton variant="link">Dettagli</BaseButton>
      <BaseButton variant="primary" :loading="true">Salva</BaseButton>
      <BaseButton variant="primary" :disabled="true">Salva</BaseButton>`),
  }),
}

export const CampiDiTesto = {
  render: () => ({
    components: { BaseInput },
    template: frame(`
      <label>Pilota <BaseInput model-value="" placeholder="Nome del pilota" /></label>
      <label>Email <BaseInput model-value="pilota@esempio.it" type="email" /></label>
      <label>Con errore <BaseInput model-value="ab" :error="true" /></label>
      <label>Disattivato <BaseInput model-value="fisso" :disabled="true" /></label>`),
  }),
}

export const Interruttori = {
  render: () => ({
    components: { RacingSwitch },
    template: frame(`
      <RacingSwitch :model-value="true" label="Sara attiva" />
      <RacingSwitch :model-value="false" label="Sara spenta" />
      <RacingSwitch :model-value="true" label="Bloccato" :disabled="true" />`),
  }),
}

export const ErroriDelModulo = {
  render: () => ({
    components: { FormError },
    template: frame(`<FormError message="La password deve avere almeno 8 caratteri" :visible="true" />`),
  }),
}

export const Paginazione = {
  render: () => ({
    components: { PaginationControls },
    template: frame(`
      <PaginationControls :current-page="2" :total-pages="5" :total-items="48" item-label="sessioni" />
      <PaginationControls :current-page="1" :total-pages="5" :total-items="48" item-label="sessioni" variant="racing" />`),
  }),
}
