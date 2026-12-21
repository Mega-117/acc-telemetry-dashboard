// PIP-805: the base components as the pilot sees them in Racer Core. Each story marks its root with data-story so
// the visual and accessibility checks can tell a rendered story from an empty page.
// 21/12 (owner: "buttons purple, fields and errors wrong"): the app's buttons are the global rc-btn classes
// (assets/scss/_racing-theme.scss), not BaseButton; BaseButton, BaseInput and FormError appear only on the login
// screen, where AuthScene gives them their look, so they are shown inside AuthScene (data-story inside its slot:
// AuthScene's own box is positioned, so a wrapper around it has no size and reads as hidden). Pagination only in the
// racing variant, the one Sessioni and the track page use.
import AuthField from '../app/components/auth/AuthField.vue'
import AuthScene from '../app/components/auth/AuthScene.vue'
import BaseButton from '../app/components/ui/BaseButton.vue'
import FormError from '../app/components/ui/FormError.vue'
import PaginationControls from '../app/components/ui/PaginationControls.vue'
import RacingIcon from '../app/components/ui/RacingIcon.vue'
import RacingSwitch from '../app/components/ui/RacingSwitch.vue'

export default { title: 'Componenti/Base' }

const frame = (inner: string, direction = 'row') =>
  `<div data-story style="padding: 24px; display: flex; flex-direction: ${direction}; gap: 16px; flex-wrap: wrap; align-items: ${direction === 'row' ? 'center' : 'flex-start'}">${inner}</div>`
const row = (inner: string) => `<div style="display: flex; gap: 16px; flex-wrap: wrap; align-items: center">${inner}</div>`

export const Pulsanti = {
  render: () => ({
    components: { RacingIcon },
    template: frame(`
      ${row(`
        <button class="rc-btn rc-btn--primary">Salva</button>
        <button class="rc-btn">Annulla</button>
        <button class="rc-btn">Dettagli pista<RacingIcon name="chevron" :size="16" class="rc-btn__arrow" /></button>
        <button class="rc-btn rc-btn--danger">Elimina</button>
        <button class="rc-btn rc-btn--primary" disabled>Salva</button>`)}
      ${row(`
        <button class="rc-btn rc-btn--compact rc-btn--primary">Aggiungi</button>
        <button class="rc-btn rc-btn--compact">Condividi giro</button>
        <button class="rc-btn rc-btn--compact rc-btn--danger">Revoca</button>
        <button class="rc-btn rc-btn--compact">Statistiche<RacingIcon name="chevron" :size="16" class="rc-btn__arrow" /></button>`)}
      ${row(`
        <button class="rc-btn rc-btn--compact rc-btn--toggle is-active" aria-pressed="true">Confronto</button>
        <button class="rc-btn rc-btn--compact rc-btn--toggle" aria-pressed="false">Stint 1</button>
        <button class="rc-btn rc-btn--compact rc-btn--toggle" aria-pressed="false">Stint 2</button>`)}`, 'column'),
  }),
}

export const SelettoreDiVista = {
  render: () => ({
    template: frame(`
      <div class="rc-switch" role="group" aria-label="Vista">
        <button class="active" aria-pressed="true">Sessione</button>
        <button aria-pressed="false">Telemetria</button>
      </div>
      <div class="rc-switch rc-switch--compact" role="group" aria-label="Dettaglio">
        <button aria-pressed="false">Focus</button>
        <button class="active" aria-pressed="true">Completa</button>
      </div>`, 'column'),
  }),
}

export const MenuATendina = {
  render: () => ({
    template: frame(`
      <select class="racing-select" aria-label="Pista">
        <option>Tutte le piste</option><option>Monza</option><option>Spa-Francorchamps</option>
      </select>
      <select class="racing-select racing-select--compact" aria-label="Tipo di sessione">
        <option>Tutte</option><option>Prove libere</option><option>Gara</option>
      </select>
      <select class="racing-select racing-select--compact racing-select--car" aria-label="Auto">
        <option>Ferrari 296 GT3</option><option>Porsche 992 GT3 R</option>
      </select>
      <select class="racing-select" aria-label="Disattivato" disabled><option>Nessuna sessione</option></select>`),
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

export const Paginazione = {
  render: () => ({
    components: { PaginationControls },
    template: frame(`
      <PaginationControls :current-page="1" :total-pages="5" :total-items="48" item-label="sessioni" variant="racing" />
      <PaginationControls :current-page="3" :total-pages="5" :total-items="48" item-label="sessioni" variant="racing" />
      <PaginationControls :current-page="5" :total-pages="5" :total-items="48" item-label="sessioni" variant="racing" />
      <PaginationControls :current-page="1" :total-pages="1" :total-items="7" item-label="sessioni" variant="racing" />`, 'column'),
  }),
}

export const CampiDiTesto = {
  render: () => ({
    components: { AuthScene, AuthField },
    template: `<AuthScene><div data-story style="display: grid; gap: 16px">
      <AuthField model-value="" label="Email" type="email" placeholder="nome@esempio.it" />
      <AuthField model-value="segreta123" label="Password" type="password" />
      <AuthField model-value="pilota@" label="Email non valida" type="email" :error="true" />
      <AuthField model-value="pilota@esempio.it" label="Disattivato" type="email" :disabled="true" />
    </div></AuthScene>`,
  }),
}

export const ErroriDelModulo = {
  render: () => ({
    components: { AuthScene, FormError },
    template: `<AuthScene><div data-story>
      <FormError message="Email o password non corretti" :visible="true" />
    </div></AuthScene>`,
  }),
}

export const PulsantiDellAccesso = {
  render: () => ({
    components: { AuthScene, BaseButton, RacingIcon },
    template: `<AuthScene><div data-story style="display: grid; gap: 16px">
      <BaseButton variant="primary"><span>Accedi</span><RacingIcon name="chevron" :size="26" class="auth-btn-arrow" /></BaseButton>
      <BaseButton variant="primary" :loading="true"><span>Accesso in corso</span></BaseButton>
      <BaseButton variant="link">Password dimenticata?</BaseButton>
    </div></AuthScene>`,
  }),
}
