// PIP-809 (21/12): recurring combinations of the pilot UI - filter bar, form in a window, empty, error and loading
// states, destructive confirmation. Built only from the common components. Each story marks its root with data-story.
import { ref } from 'vue'
import RcAlert from '../../app/components/ui/RcAlert.vue'
import RcButton from '../../app/components/ui/RcButton.vue'
import RcEmptyState from '../../app/components/ui/RcEmptyState.vue'
import RcErrorState from '../../app/components/ui/RcErrorState.vue'
import RcSegmented from '../../app/components/ui/RcSegmented.vue'
import RcSelect from '../../app/components/ui/RcSelect.vue'
import RcSpinner from '../../app/components/ui/RcSpinner.vue'
import RcTextField from '../../app/components/ui/RcTextField.vue'

export default { title: 'Pattern/Combinazioni', tags: ['!autodocs'] }

const frame = (inner: string, width = 'auto') => `<div data-story style="padding: 24px; display: grid; gap: 24px; width: ${width}">${inner}</div>`

export const BarraDeiFiltri = {
  render: () => ({
    components: { RcSegmented, RcSelect },
    setup: () => ({ type: ref('all'), track: ref('all'), car: ref('all'),
      types: [{ value: 'all', label: 'Tutte' }, { value: 'practice', label: 'Prove' }, { value: 'qualify', label: 'Qualifica' }, { value: 'race', label: 'Gara' }],
      tracks: [{ value: 'all', label: 'Tutte le piste' }, { value: 'monza', label: 'Monza' }],
      cars: [{ value: 'all', label: 'Tutte le auto' }, { value: 'ferrari', label: 'Ferrari 296 GT3' }] }),
    template: frame(`<section aria-label="Filtri delle sessioni" style="display: flex; gap: 12px; flex-wrap: wrap; align-items: center">
      <RcSegmented v-model="type" :options="types" aria-label="Tipo di sessione" />
      <RcSelect v-model="track" :options="tracks" compact aria-label="Pista" />
      <RcSelect v-model="car" :options="cars" compact width="car" aria-label="Auto" />
    </section>`),
  }),
}

export const ModuloConErrori = {
  render: () => ({
    components: { RcTextField, RcButton, RcAlert },
    template: frame(`<form style="display: grid; gap: 16px" @submit.prevent>
      <RcTextField label="Nome della gara" model-value="Endurance di Spa" />
      <RcTextField label="Pista" model-value="Monz" error="Scegli una pista dell'elenco" />
      <div style="display: flex; gap: 12px; align-items: center; justify-content: flex-end; padding-top: 16px; border-top: 1px solid var(--rc-divider)">
        <RcAlert style="margin-right: auto">Salvataggio non riuscito: riprova</RcAlert>
        <RcButton>Annulla</RcButton><RcButton variant="primary" type="submit">Salva</RcButton>
      </div>
    </form>`, '560px'),
  }),
}

export const Avvisi = {
  render: () => ({
    components: { RcAlert },
    template: frame(`<RcAlert>Email o password non corretti</RcAlert><RcAlert tone="warning">Il gioco non è aperto: i dati arriveranno quando entri in pista</RcAlert>
      <RcAlert tone="success">Gara salvata nel calendario</RcAlert><RcAlert tone="info">Le sessioni del telefono arrivano dopo la sincronizzazione</RcAlert>`, '560px'),
  }),
}

export const StatiDiUnaZona = {
  render: () => ({
    components: { RcEmptyState, RcErrorState, RcSpinner, RcButton },
    template: frame(`
      <div style="box-shadow: inset 0 0 0 1px var(--rc-divider)"><RcEmptyState message="Nessuna sessione su questa pista. Guida qualche giro e la trovi qui." /></div>
      <div style="box-shadow: inset 0 0 0 1px var(--rc-divider)"><RcEmptyState message="Nessuna gara in calendario."><template #action><RcButton compact variant="primary">Aggiungi gara</RcButton></template></RcEmptyState></div>
      <div style="box-shadow: inset 0 0 0 1px var(--rc-divider)"><RcErrorState message="Non è stato possibile preparare la pagina." /></div>
      <div style="box-shadow: inset 0 0 0 1px var(--rc-divider); display: grid; place-items: center; padding: 32px"><RcSpinner label="Caricamento delle sessioni" /></div>`, '560px'),
  }),
}

export const ConfermaDistruttiva = {
  render: () => ({
    components: { RcButton },
    template: frame(`<div role="alertdialog" aria-labelledby="del-title" style="display: grid; gap: 12px; padding: 18px; border: 1px solid #ff002450; background: #ff00240a">
      <strong id="del-title" style="font: italic 700 16px var(--rc-font-display); text-transform: uppercase">Eliminare la gara?</strong>
      <p style="margin: 0; color: var(--rc-ink-soft); font-size: 13px">Endurance di Spa, 19 dicembre. Non si può annullare.</p>
      <div style="display: flex; gap: 12px; justify-content: flex-end"><RcButton compact>Annulla</RcButton><RcButton compact variant="danger">Elimina</RcButton></div>
    </div>`, '480px'),
  }),
}
