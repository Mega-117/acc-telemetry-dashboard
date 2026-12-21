// PIP-809 (21/12): view switch (RcSegmented) and pagination of the pilot UI. Each story marks its root with
// data-story for the visual and accessibility checks.
import { ref } from 'vue'
import PaginationControls from '../../app/components/ui/PaginationControls.vue'
import RcSegmented from '../../app/components/ui/RcSegmented.vue'

export default { title: 'Componenti/Navigazione' }

const frame = (inner: string) => `<div data-story style="padding: 24px; display: grid; gap: 20px; justify-items: start">${inner}</div>`

export const SelettoreDiVista = {
  render: () => ({
    components: { RcSegmented },
    setup: () => ({ view: ref('session'), focus: ref('full'), type: ref('all'),
      views: [{ value: 'session', label: 'Sessione' }, { value: 'telemetry', label: 'Telemetria' }],
      focuses: [{ value: 'focus', label: 'Focus' }, { value: 'full', label: 'Completa' }],
      types: [{ value: 'all', label: 'Tutte' }, { value: 'practice', label: 'Prove' }, { value: 'qualify', label: 'Qualifica' }, { value: 'race', label: 'Gara' }] }),
    template: frame(`
      <RcSegmented v-model="view" :options="views" mode="tabs" aria-label="Vista della sessione" />
      <RcSegmented v-model="type" :options="types" aria-label="Tipo di sessione" />
      <RcSegmented v-model="focus" :options="focuses" compact aria-label="Dettaglio del grafico" />`),
  }),
}

export const Paginazione = {
  render: () => ({
    components: { PaginationControls },
    template: frame(`
      <PaginationControls :current-page="1" :total-pages="5" :total-items="48" item-label="sessioni" variant="racing" />
      <PaginationControls :current-page="3" :total-pages="5" :total-items="48" item-label="sessioni" variant="racing" />
      <PaginationControls :current-page="5" :total-pages="5" :total-items="48" item-label="sessioni" variant="racing" />
      <PaginationControls :current-page="1" :total-pages="1" :total-items="7" item-label="sessioni" variant="racing" />`),
  }),
}
