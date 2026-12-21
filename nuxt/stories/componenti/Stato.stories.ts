// PIP-809 (21/12): the "working" sign and the window of the pilot UI. Each story marks its root with data-story.
import RcButton from '../../app/components/ui/RcButton.vue'
import RcModal from '../../app/components/ui/RcModal.vue'
import RcSpinner from '../../app/components/ui/RcSpinner.vue'
import RcTextField from '../../app/components/ui/RcTextField.vue'

export default { title: 'Componenti/Stato e finestre', tags: ['!autodocs'] }

export const Caricamento = {
  render: () => ({
    components: { RcSpinner, RcButton },
    template: `<div data-story style="padding: 24px; display: grid; gap: 20px; justify-items: start">
      <RcSpinner label="Calcolo in corso" />
      <RcSpinner :size="40" label="Scrittura nel gioco" />
      <RcButton variant="primary" disabled aria-busy="true"><template #icon><RcSpinner :size="16" /></template>Invio</RcButton>
    </div>`,
  }),
}

export const Finestra = {
  parameters: { docs: { story: { inline: false, iframeHeight: 640 } } },
  render: () => ({
    components: { RcModal, RcButton, RcTextField },
    template: `<div data-story style="min-height: 640px">
      <RcModal :open="true" :teleport="false" eyebrow="Calendario" title="Nuova gara">
        <div style="display: grid; gap: 16px"><RcTextField label="Nome della gara" model-value="Endurance di Spa" /><RcTextField label="Pista" model-value="Monz" error="Scegli una pista dell'elenco" /></div>
        <template #footer><RcButton>Annulla</RcButton><RcButton variant="primary">Salva</RcButton></template>
      </RcModal>
    </div>`,
  }),
}
