<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import DiagnosticEventFilters from '~/components/admin/DiagnosticEventFilters.vue'
import DiagnosticUsersSummary from '~/components/admin/DiagnosticUsersSummary.vue'
import {
  CLIENT_DIAGNOSTIC_COMPONENT_OPTIONS,
  CLIENT_DIAGNOSTICS_CLEANUP_BATCH_SIZE,
  CLIENT_DIAGNOSTICS_CLEANUP_MAX_BATCHES_PER_ACTION,
  CLIENT_DIAGNOSTICS_MAX_COUNT,
  CLIENT_DIAGNOSTICS_MAX_CURSOR_HOPS_PER_ACTION,
  CLIENT_DIAGNOSTICS_PAGE_SIZE,
  ClientDiagnosticsCleanupError,
  countClientDiagnostics,
  countExpiredClientDiagnostics,
  deleteExpiredClientDiagnostics,
  diagnosticRetentionCutoffMs,
  loadClientDiagnosticsPage,
  type ClientDiagnosticsCursor,
  type ClientDiagnosticItem,
  type ClientDiagnosticsFilters,
  type ClientDiagnosticsPage
} from '~/repositories/clientDiagnosticsRepository'
import type { ClientDiagnosticSeverity } from '~/services/monitoring/clientDiagnosticsService'
import {
  buildDiagnosticDateRange,
  diagnosticsViewState,
  diagnosticOccurrences,
  windowOpeningDiagnosticExplanation,
  formatItalianDiagnosticDate,
  paginationTokens,
  type DiagnosticPeriodPreset
} from '~/utils/diagnosticsPresentation'
import {
  DIAGNOSTICS_ESTIMATE_ASSUMPTIONS,
  estimateDiagnosticsCleanup,
  estimateDiagnosticsPages
} from '~/utils/diagnosticsCostEstimate'

definePageMeta({
  layout: 'coach',
  middleware: ['admin-only']
})

const events = ref<ClientDiagnosticItem[]>([])
const total = ref(0)
const totalIsCapped = ref(false)
const currentPage = ref(1)
const isPending = ref(true)
const errorMessage = ref('')
const componentFilter = ref('all')
const severityFilter = ref<string>('all')
const channelFilter = ref('all')
const versionFilter = ref('')
// Versioni viste in questa visita: suggerimenti per il campo, senza letture in più.
const seenVersions = ref<string[]>([])
const periodPreset = ref<DiagnosticPeriodPreset>('7d')
const customStart = ref('')
const customEnd = ref('')
const selected = ref<ClientDiagnosticItem | null>(null)
const isCleanupChecking = ref(false)
const isCleanupRunning = ref(false)
const cleanupCandidateCount = ref<number | null>(null)
const cleanupCountIsCapped = ref(false)
const cleanupCutoffMs = ref<number | null>(null)
const cleanupCursor = ref<ClientDiagnosticsCursor | null>(null)
const cleanupDeleted = ref(0)
const cleanupBatches = ref(0)
const cleanupMessage = ref('')
const cleanupError = ref(false)

const pageCache = new Map<number, ClientDiagnosticsPage>()
const pageCursors = new Map<number, ClientDiagnosticsCursor | null>([[1, null]])
let requestVersion = 0
let reloadTimer: ReturnType<typeof setTimeout> | null = null

const activeRange = computed(() => buildDiagnosticDateRange(
  periodPreset.value,
  customStart.value,
  customEnd.value
))
const activeFilters = computed<ClientDiagnosticsFilters | null>(() => {
  if (!activeRange.value) return null
  return {
    component: componentFilter.value === 'all' ? undefined : componentFilter.value,
    severity: severityFilter.value === 'all' ? undefined : severityFilter.value as ClientDiagnosticSeverity,
    channel: channelFilter.value === 'all' ? undefined : channelFilter.value,
    // La versione e' salvata senza "v" iniziale (la lista la mostra come v0.4.9).
    suiteVersion: versionFilter.value.trim().replace(/^v/i, '') || undefined,
    ...activeRange.value
  }
})
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / CLIENT_DIAGNOSTICS_PAGE_SIZE)))
const pageTokens = computed(() => paginationTokens(currentPage.value, totalPages.value))
const viewState = computed(() => diagnosticsViewState({
  pending: isPending.value,
  hasEvents: events.value.length > 0,
  hasError: Boolean(errorMessage.value)
}))
const componentOptions = computed(() => [...new Set([
  ...CLIENT_DIAGNOSTIC_COMPONENT_OPTIONS,
  ...events.value.map(event => event.component)
])].sort())
const pageActionBudget = estimateDiagnosticsPages(
  CLIENT_DIAGNOSTICS_MAX_CURSOR_HOPS_PER_ACTION,
  CLIENT_DIAGNOSTICS_PAGE_SIZE
)
const cleanupActionBudget = estimateDiagnosticsCleanup(
  CLIENT_DIAGNOSTICS_CLEANUP_MAX_BATCHES_PER_ACTION,
  CLIENT_DIAGNOSTICS_CLEANUP_BATCH_SIZE
)

function friendlyLoadError(error?: unknown): string {
  const code = (error as { code?: string })?.code
  if (code === 'failed-precondition') {
    return 'La diagnostica richiede una configurazione Firebase non ancora disponibile. Gli eventi non sono stati cancellati.'
  }
  if (code === 'permission-denied') return 'Accesso alla diagnostica negato. Verifica i permessi amministratore.'
  if (code === 'resource-exhausted') return 'Quota Firebase esaurita. Riprova dopo il ripristino della quota.'
  return 'Impossibile caricare la diagnostica. Controlla la connessione e riprova.'
}

async function fetchPage(pageNumber: number, version: number): Promise<ClientDiagnosticsPage | null> {
  const cached = pageCache.get(pageNumber)
  if (cached) return cached
  const filters = activeFilters.value
  if (!filters) return null
  const nearestKnownPage = [...pageCursors.keys()]
    .filter(knownPage => knownPage <= pageNumber)
    .sort((left, right) => right - left)[0] || 1
  let cursor = pageCursors.get(nearestKnownPage) || null
  let page: ClientDiagnosticsPage | null = null

  for (
    let nextPage = nearestKnownPage, hops = 1;
    nextPage <= pageNumber;
    nextPage += 1, hops += 1
  ) {
    if (hops > CLIENT_DIAGNOSTICS_MAX_CURSOR_HOPS_PER_ACTION) {
      throw new Error('Pagina oltre il limite bounded per singola azione.')
    }
    page = pageCache.get(nextPage) || await loadClientDiagnosticsPage({
      filters,
      cursor
    })
    if (version !== requestVersion) return null
    pageCache.set(nextPage, page)
    if (page.nextCursor) pageCursors.set(nextPage + 1, page.nextCursor)
    if (nextPage < pageNumber && !page.nextCursor) return null
    cursor = page.nextCursor
  }
  return page
}

async function loadPage(
  pageNumber: number,
  options: { preserveRows?: boolean, reset?: boolean } = {}
) {
  const filters = activeFilters.value
  if (!filters) {
    errorMessage.value = 'Seleziona un intervallo personalizzato valido.'
    return
  }

  const version = ++requestVersion
  isPending.value = true
  errorMessage.value = ''
  if (!options.preserveRows) events.value = []

  try {
    if (options.reset) {
      pageCache.clear()
      pageCursors.clear()
      pageCursors.set(1, null)
      const count = await countClientDiagnostics(filters)
      if (version !== requestVersion) return
      total.value = count.total
      totalIsCapped.value = count.capped
    }
    const requestedPage = await fetchPage(pageNumber, version)
    if (version !== requestVersion) return
    if (!requestedPage) return
    events.value = requestedPage.events
    seenVersions.value = [...new Set([
      ...seenVersions.value,
      ...requestedPage.events.map(event => event.suiteVersion).filter((value): value is string => Boolean(value))
    ])].sort().reverse()
    currentPage.value = Math.min(pageNumber, totalPages.value)
    if (selected.value && !events.value.some(event => event.eventId === selected.value?.eventId)) {
      selected.value = null
    }
  } catch (error) {
    // Keep load failures local: the diagnostic reader must not feed its own uploader.
    console.warn('[Admin diagnostics] Load failed', error)
    if (version === requestVersion) errorMessage.value = friendlyLoadError(error)
  } finally {
    if (version === requestVersion) isPending.value = false
  }
}

async function resetAndLoad(options: { preserveRows?: boolean } = {}) {
  currentPage.value = 1
  await loadPage(1, { ...options, reset: true })
}

function scheduleFilterReload() {
  if (periodPreset.value === 'custom' && (!customStart.value || !customEnd.value)) return
  if (reloadTimer) clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => {
    void resetAndLoad()
  }, 0)
}

async function refreshEvents() {
  await resetAndLoad({ preserveRows: true })
}

async function goToPage(pageNumber: number) {
  if (pageNumber < 1 || pageNumber > totalPages.value || pageNumber === currentPage.value) return
  await loadPage(pageNumber)
}

function resetFilters() {
  componentFilter.value = 'all'
  severityFilter.value = 'all'
  channelFilter.value = 'all'
  versionFilter.value = ''
  periodPreset.value = '7d'
  customStart.value = ''
  customEnd.value = ''
}

async function prepareCleanup() {
  isCleanupChecking.value = true
  cleanupMessage.value = ''
  cleanupError.value = false
  try {
    const cutoffMs = diagnosticRetentionCutoffMs()
    const count = await countExpiredClientDiagnostics(cutoffMs)
    if (count.total === 0) {
      cleanupMessage.value = 'Nessun evento con receivedAt server più vecchio di 30 giorni.'
      return
    }
    cleanupCutoffMs.value = cutoffMs
    cleanupCandidateCount.value = count.total
    cleanupCountIsCapped.value = count.capped
    cleanupCursor.value = null
    cleanupDeleted.value = 0
    cleanupBatches.value = 0
  } catch {
    cleanupError.value = true
    cleanupMessage.value = 'Impossibile preparare la pulizia bounded.'
  } finally {
    isCleanupChecking.value = false
  }
}

function clearCleanupState() {
  cleanupCandidateCount.value = null
  cleanupCountIsCapped.value = false
  cleanupCutoffMs.value = null
  cleanupCursor.value = null
  cleanupDeleted.value = 0
  cleanupBatches.value = 0
}

async function cancelCleanup() {
  const mustReload = cleanupDeleted.value > 0 || cleanupError.value
  clearCleanupState()
  if (mustReload) await resetAndLoad({ preserveRows: true })
}

async function confirmCleanup() {
  if (cleanupCutoffMs.value === null) return
  isCleanupRunning.value = true
  cleanupMessage.value = ''
  cleanupError.value = false
  const alreadyDeleted = cleanupDeleted.value
  const alreadyCompletedBatches = cleanupBatches.value
  try {
    const result = await deleteExpiredClientDiagnostics({
      cutoffMs: cleanupCutoffMs.value,
      cursor: cleanupCursor.value,
      onProgress(progress) {
        cleanupDeleted.value = alreadyDeleted + progress.deleted
        cleanupBatches.value = alreadyCompletedBatches + progress.batches
      }
    })
    cleanupDeleted.value = alreadyDeleted + result.deleted
    cleanupBatches.value = alreadyCompletedBatches + result.batches
    cleanupCursor.value = result.nextCursor
    if (result.done) {
      const deleted = cleanupDeleted.value
      clearCleanupState()
      cleanupMessage.value = `Eliminati ${deleted} eventi diagnostici scaduti in batch bounded.`
      await resetAndLoad({ preserveRows: true })
    } else {
      cleanupMessage.value = `Eliminati ${cleanupDeleted.value} eventi. Limite per azione raggiunto: continua dal cursore mostrato.`
    }
  } catch (error) {
    cleanupError.value = true
    if (error instanceof ClientDiagnosticsCleanupError) {
      cleanupDeleted.value = alreadyDeleted + error.progress.deleted
      cleanupBatches.value = alreadyCompletedBatches + error.progress.batches
      cleanupCursor.value = error.progress.nextCursor
      cleanupMessage.value = `Pulizia parziale dopo ${cleanupDeleted.value} eliminazioni. Riprova dallo stesso cursore.`
    } else {
      cleanupMessage.value = 'Pulizia non completata. Riprova senza cambiare cutoff o cursore.'
    }
  } finally {
    isCleanupRunning.value = false
  }
}

watch(
  [componentFilter, severityFilter, channelFilter, versionFilter, periodPreset, customStart, customEnd],
  scheduleFilterReload
)
onMounted(() => resetAndLoad())
</script>

<template>
  <div class="diagnostics-page">
    <header class="page-header">
      <div>
        <p class="eyebrow">SYSTEM MONITORING</p>
        <h1>Diagnostica client</h1>
        <p>Errori sanitizzati ricevuti da frontend, Electron, launcher, updater e logger.</p>
      </div>
      <div class="header-actions">
        <button
          data-testid="prepare-cleanup"
          class="cleanup-button"
          :disabled="isCleanupChecking || isCleanupRunning"
          @click="prepareCleanup"
        >
          {{ isCleanupChecking ? 'Conteggio bounded…' : 'Elimina errori più vecchi di 30 giorni' }}
        </button>
        <button class="refresh-button" :disabled="isPending" @click="refreshEvents">
          {{ viewState === 'refreshing' ? 'Aggiornamento…' : 'Aggiorna' }}
        </button>
      </div>
    </header>

    <p class="retention-note">
      Retention manuale di 30 giorni basata su <code>receivedAt</code> server.
      TTL cloud non attivo; <code>occurredAt</code> è solo informativo.
    </p>
    <aside class="estimate-note" aria-label="Assunzioni stime Firebase">
      <strong>Costi operativi stimati, non fattura:</strong>
      massimo {{ pageActionBudget.maxEstimatedReads }} read stimate per salto pagina bounded;
      cleanup massimo {{ cleanupActionBudget.maxEstimatedReads }} read e
      {{ cleanupActionBudget.maxEstimatedWrites }} write stimate per azione.
      <span v-for="assumption in DIAGNOSTICS_ESTIMATE_ASSUMPTIONS" :key="assumption">
        {{ assumption }}
      </span>
    </aside>
    <p
      v-if="cleanupMessage"
      class="cleanup-message"
      :class="{ 'cleanup-message--error': cleanupError }"
      aria-live="polite"
    >
      {{ cleanupMessage }}
    </p>

    <section class="filters" aria-label="Filtri diagnostica">
      <DiagnosticEventFilters
        v-model:component="componentFilter"
        v-model:severity="severityFilter"
        v-model:channel="channelFilter"
        v-model:version="versionFilter"
        :component-options="componentOptions"
        :version-options="seenVersions"
      />
      <label>
        Periodo
        <select v-model="periodPreset">
          <option value="today">Oggi</option>
          <option value="7d">Ricevuti negli ultimi 7 giorni</option>
          <option value="30d">Ricevuti negli ultimi 30 giorni</option>
          <option value="custom">Intervallo personalizzato</option>
        </select>
      </label>
      <template v-if="periodPreset === 'custom'">
        <label>
          Dal
          <input v-model="customStart" type="date" :max="customEnd || undefined">
        </label>
        <label>
          Al
          <input v-model="customEnd" type="date" :min="customStart || undefined">
        </label>
      </template>
      <span class="page-summary">
        Rapporti {{ total }}{{ totalIsCapped ? '+' : '' }} · Pagina {{ currentPage }} di {{ totalPages }}
        <small v-if="totalIsCapped">(conteggio limitato a {{ CLIENT_DIAGNOSTICS_MAX_COUNT }})</small>
      </span>
    </section>

    <DiagnosticUsersSummary v-if="!isPending && !errorMessage" :events="events" @select="selected = $event" />

    <p v-if="errorMessage" class="error-banner" role="alert">
      <span>{{ errorMessage }}</span>
      <button @click="loadPage(currentPage, { preserveRows: true })">Riprova</button>
    </p>

    <div v-if="viewState === 'loading'" class="loading-list" aria-label="Caricamento diagnostica">
      <div v-for="index in 4" :key="index" class="loading-card" />
    </div>

    <section v-else-if="viewState === 'error'" class="empty-state">
      <h2>Diagnostica non disponibile</h2>
      <p>Consulta il messaggio sopra per il motivo del mancato caricamento.</p>
      <button @click="loadPage(1)">Riprova</button>
    </section>

    <section v-else-if="viewState === 'empty'" class="empty-state">
      <h2>Nessun errore nei filtri selezionati</h2>
      <p>Allarga il periodo oppure torna ai filtri predefiniti.</p>
      <button @click="resetFilters">Azzera filtri</button>
    </section>

    <div v-else class="event-list" :aria-busy="viewState === 'refreshing'">
      <div
        v-for="event in events"
        :key="event.eventId"
        class="event-card"
        role="button"
        tabindex="0"
        @click="selected = event"
        @keydown.enter="selected = event"
        @keydown.space.prevent="selected = event"
      >
        <span class="severity" :class="`severity--${event.severity}`">{{ event.severity }}</span>
        <span class="event-main">
          <strong>{{ event.component }} · {{ event.code }}</strong>
          <span>{{ event.message }}</span>
          <small>{{ diagnosticOccurrences(event) }}</small>
          <small>
            Evento {{ formatItalianDiagnosticDate(event.occurredAt) }} · Ricevuto {{ formatItalianDiagnosticDate(event.receivedAt) }} · v{{ event.suiteVersion || '?' }}
            · {{ event.channel || 'canale sconosciuto' }}
          </small>
        </span>
        <span class="pilot-name">{{ event.pilotNickname }}</span>
      </div>
    </div>

    <nav v-if="totalPages > 1 && viewState !== 'loading'" class="pagination" aria-label="Pagine diagnostica">
      <button :disabled="currentPage === 1 || isPending" @click="goToPage(currentPage - 1)">Precedente</button>
      <template v-for="(token, index) in pageTokens" :key="`${token}-${index}`">
        <span v-if="token === 'ellipsis'" class="pagination-ellipsis">…</span>
        <button
          v-else
          :class="{ 'is-current': token === currentPage }"
          :aria-current="token === currentPage ? 'page' : undefined"
          :disabled="isPending"
          @click="goToPage(token)"
        >
          {{ token }}
        </button>
      </template>
      <button :disabled="currentPage === totalPages || isPending" @click="goToPage(currentPage + 1)">Successiva</button>
    </nav>

    <div v-if="selected" class="detail-backdrop" @click.self="selected = null">
      <article class="detail-card">
        <button class="detail-close" aria-label="Chiudi dettagli" @click="selected = null">×</button>
        <p class="eyebrow">{{ selected.component }} · {{ selected.severity }}</p>
        <h2>{{ selected.code }}</h2>
        <p v-if="windowOpeningDiagnosticExplanation(selected.code)">{{ windowOpeningDiagnosticExplanation(selected.code) }}</p>
        <p>{{ selected.message }}</p>
        <dl>
          <dt>Pilota</dt><dd>{{ selected.pilotNickname }}</dd>
          <dt>Data e ora</dt><dd>{{ formatItalianDiagnosticDate(selected.occurredAt) }}</dd>
          <dt>Ricorrenze</dt><dd>{{ diagnosticOccurrences(selected) }}</dd>
          <dt>Versione</dt><dd>{{ selected.suiteVersion || 'sconosciuta' }}</dd>
          <dt>Ricevuto</dt><dd>{{ formatItalianDiagnosticDate(selected.receivedAt) }}</dd>
        </dl>
        <pre v-if="selected.stack">{{ selected.stack }}</pre>
        <pre v-if="Object.keys(selected.context || {}).length">{{ JSON.stringify(selected.context, null, 2) }}</pre>
      </article>
    </div>

    <div
      v-if="cleanupCandidateCount !== null"
      class="detail-backdrop"
      @click.self="!isCleanupRunning && cancelCleanup()"
    >
      <article data-testid="cleanup-dialog" class="cleanup-dialog" role="dialog" aria-modal="true" aria-labelledby="cleanup-title">
        <p class="eyebrow">CONFERMA ESPLICITA RICHIESTA</p>
        <h2 id="cleanup-title">
          Eliminare {{ cleanupCandidateCount }}{{ cleanupCountIsCapped ? '+' : '' }} eventi scaduti?
        </h2>
        <p>
          Solo eventi con <code>receivedAt</code> server oltre 30 giorni.
          Ogni azione usa al massimo {{ CLIENT_DIAGNOSTICS_CLEANUP_MAX_BATCHES_PER_ACTION }}
          batch da {{ CLIENT_DIAGNOSTICS_CLEANUP_BATCH_SIZE }} e può essere ripresa in sicurezza.
        </p>
        <p v-if="cleanupDeleted > 0" class="cleanup-progress" aria-live="polite">
          Progresso: {{ cleanupDeleted }} eliminati in {{ cleanupBatches }} batch.
        </p>
        <div class="dialog-actions">
          <button data-testid="cancel-cleanup" :disabled="isCleanupRunning" @click="cancelCleanup">Annulla</button>
          <button data-testid="confirm-cleanup" class="cleanup-confirm" :disabled="isCleanupRunning" @click="confirmCleanup">
            {{ isCleanupRunning ? 'Eliminazione bounded…' : cleanupDeleted > 0 ? 'Continua pulizia' : 'Conferma eliminazione' }}
          </button>
        </div>
      </article>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use '@/assets/scss/variables' as *;

.diagnostics-page { color: var(--rc-ink); }
.page-header { display: flex; justify-content: space-between; gap: 24px; align-items: flex-start; margin-bottom: 24px; }
.page-header h1 { margin: 4px 0 8px; font-family: $font-primary; font-size: 32px; }
.page-header p { margin: 0; color: rgba(255,255,255,.55); }
.eyebrow { color: var(--rc-ink-label) !important; font-size: 11px; font-weight: 800; letter-spacing: 1.8px; }
.header-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; }
button, select, input { border: 1px solid rgba(255,255,255,.15); background: #1b1b27; color: var(--rc-ink); border-radius: 0; padding: 10px 14px; color-scheme: dark; }
button { cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: .5; }
select option { color: var(--rc-ink); background: #11111b; }
.cleanup-button { border-color: rgba(248,113,113,.45); color: #fecaca; }
.retention-note { margin: -12px 0 20px; color: rgba(255,255,255,.62); font-size: 12px; }
.estimate-note { display: grid; gap: 4px; margin: -8px 0 20px; padding: 12px 14px; color: rgba(255,255,255,.6); font-size: 12px; background: rgba(59,130,246,.07); border: 1px solid rgba(96,165,250,.2); border-radius: 0; }
.estimate-note strong { color: #bfdbfe; }
.estimate-note span { display: block; }
.cleanup-message { padding: 10px 14px; color: #bbf7d0; background: rgba(34,197,94,.08); border: 1px solid rgba(34,197,94,.2); border-radius: 0; }
.cleanup-message--error { color: #fecaca; background: rgba(239,68,68,.08); border-color: rgba(239,68,68,.2); }
.filters { display: flex; align-items: end; flex-wrap: wrap; gap: 16px; padding: 16px; margin-bottom: 16px; background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.08); border-radius: 0; }
.filters label { display: grid; gap: 6px; color: rgba(255,255,255,.65); font-size: 11px; }
.page-summary { margin-left: auto; color: rgba(255,255,255,.65); }
.event-list, .loading-list { display: grid; gap: 8px; }
.event-card { display: grid; grid-template-columns: 70px minmax(0, 1fr) minmax(130px, auto); gap: 14px; align-items: center; width: 100%; padding: 14px; color: var(--rc-ink); text-align: left; background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.08); border-radius: 0; cursor: pointer; }
.event-card:hover { border-color: rgba(255,255,255,.5); }
.severity { padding: 5px 7px; border-radius: 0; font-size: 10px; font-weight: 800; text-align: center; text-transform: uppercase; background: rgba(239,68,68,.15); color: #fca5a5; }
.severity--warning { background: rgba(234,179,8,.15); color: #fde047; }
.severity--fatal { background: rgba(239,68,68,.28); color: var(--rc-ink); }
.event-main { display: grid; gap: 4px; min-width: 0; }
.event-main > span { overflow: hidden; color: rgba(255,255,255,.7); text-overflow: ellipsis; white-space: nowrap; }
.event-main small { color: rgba(255,255,255,.5); }
.pilot-name { color: var(--rc-ink-soft); font-weight: 700; text-align: right; }
.loading-card { height: 82px; border: 1px solid rgba(255,255,255,.07); border-radius: 0; background: linear-gradient(90deg, rgba(255,255,255,.03), rgba(255,255,255,.09), rgba(255,255,255,.03)); background-size: 200% 100%; animation: pulse 1.2s infinite; }
.empty-state, .error-banner { padding: 28px; text-align: center; color: rgba(255,255,255,.65); border: 1px solid rgba(255,255,255,.08); border-radius: 0; }
.empty-state h2 { margin-top: 0; color: var(--rc-ink); }
.error-banner { display: flex; align-items: center; justify-content: center; gap: 12px; color: #fca5a5; }
.pagination { display: flex; justify-content: center; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 20px; }
.pagination button { min-width: 42px; }
.pagination button.is-current { border-color: var(--rc-ink-label); background: rgba(255,255,255,.25); }
.pagination-ellipsis { color: rgba(255,255,255,.45); padding: 0 4px; }
.detail-backdrop { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 24px; background: rgba(0,0,0,.72); }
.detail-card { position: relative; width: min(760px, 100%); max-height: 85vh; overflow: auto; padding: 24px; background: #11111b; border: 1px solid rgba(255,255,255,.35); border-radius: 0; }
.cleanup-dialog { width: min(560px, 100%); padding: 24px; background: #11111b; border: 1px solid rgba(248,113,113,.35); border-radius: 0; }
.cleanup-dialog h2 { margin: 8px 0 12px; }
.cleanup-dialog p { color: rgba(255,255,255,.68); }
.cleanup-progress { color: #bbf7d0 !important; }
.dialog-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 24px; }
.cleanup-confirm { border-color: rgba(248,113,113,.45); color: #fecaca; }
.detail-close { position: absolute; top: 10px; right: 14px; border: 0; background: transparent; color: var(--rc-ink); font-size: 28px; }
.detail-card dl { display: grid; grid-template-columns: 110px 1fr; gap: 8px; margin: 20px 0; }
.detail-card dt { color: rgba(255,255,255,.5); }
.detail-card dd { margin: 0; word-break: break-word; }
.detail-card pre { padding: 14px; overflow: auto; white-space: pre-wrap; background: #09090f; border-radius: 0; color: var(--rc-ink-soft); }

@keyframes pulse {
  from { background-position: 100% 0; }
  to { background-position: -100% 0; }
}

@media (max-width: 760px) {
  .page-header { flex-direction: column; }
  .header-actions { justify-content: flex-start; }
  .page-summary { width: 100%; margin-left: 0; }
  .event-card { grid-template-columns: 70px minmax(0, 1fr); }
  .pilot-name { grid-column: 2; text-align: left; }
}
@media (max-width: 1100px), (pointer: coarse) {
  .filters {
    display: grid; grid-template-columns: repeat(auto-fit,minmax(min(204px,100%),1fr)); align-items: end; gap: 12px;
    > * { min-width: 0; }
    label { font-size: 13px; }
    :is(input:not([type=checkbox]),select,button) { max-width: 100%; min-width: 0; min-height: 44px; box-sizing: border-box; }
    :is(input:not([type=checkbox]),select) { font-size: 16px; }
  }
}
</style>
