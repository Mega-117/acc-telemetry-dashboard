// PIP-805/809: the login screen's own field, error and buttons (BaseInput, FormError, BaseButton): they take their
// look from AuthScene, so they are shown inside it (data-story inside its slot: AuthScene's box is positioned and a
// wrapper around it would have no size). Use them only on the login screen; elsewhere RcTextField and RcButton.
import AuthField from '../../app/components/auth/AuthField.vue'
import AuthScene from '../../app/components/auth/AuthScene.vue'
import BaseButton from '../../app/components/ui/BaseButton.vue'
import FormError from '../../app/components/ui/FormError.vue'
import RacingIcon from '../../app/components/ui/RacingIcon.vue'

export default { title: 'Componenti/Accesso', tags: ['!autodocs'] }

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
