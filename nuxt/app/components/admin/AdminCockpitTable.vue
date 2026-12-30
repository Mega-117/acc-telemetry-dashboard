<script setup lang="ts">
import { getClientHeartbeatStatus } from '~/services/monitoring/clientHeartbeatService'
import type { AdminCockpitRow } from '~/repositories/adminCockpitRepository'

const props = defineProps<{
  rows: AdminCockpitRow[]
  loading?: boolean
  error?: string
  // PIP-547: Windows dichiarato nei pacchetti, per installazione; manca per le versioni precedenti.
  osByInstallation?: Record<string, string>
}>()

const emit = defineEmits<{
  retry: []
}>()

function formatTimestamp(value: string | null | undefined, fallback = 'Non disponibile'): string {
  if (!value) return fallback
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('it-IT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function pilotName(row: AdminCockpitRow): string {
  const fullName = [row.pilot.firstName, row.pilot.lastName].filter(Boolean).join(' ')
  return fullName || row.pilot.nickname || 'Utente'
}

function contactState(value: string | null | undefined) {
  const status = getClientHeartbeatStatus(value)
  if (status === 'recent') return { tone: 'success', label: 'Contatto recente' }
  if (status === 'stale') return { tone: 'warning', label: 'Contatto oltre 2 ore' }
  return { tone: 'neutral', label: 'Contatto sconosciuto' }
}
// PIP-540: the threshold explained where it is shown.
const CONTACT_HINT = 'Il programma invia un segnale ogni 60 minuti: oltre 2 ore vuol dire che almeno un invio atteso non è arrivato.'

/** PIP-540: the runtime health in plain words; the raw codes stay visible below. */
function healthLabel(value: string | null | undefined): string {
  const tone = semanticTone(value)
  if (tone === 'success') return 'Operativa'
  if (tone === 'danger') return 'Problema segnalato'
  if (tone === 'warning') return 'In verifica'
  return 'Non noto'
}

function semanticTone(value: string | null | undefined): string {
  const normalized = String(value || '').toLowerCase()
  if (['healthy', 'ready', 'completed', 'current'].some((state) => normalized.includes(state))) {
    return 'success'
  }
  if (['degraded', 'error', 'failed', 'blocked'].some((state) => normalized.includes(state))) {
    return 'danger'
  }
  if (['pending', 'partial', 'repair', 'running', 'migrat'].some((state) => normalized.includes(state))) {
    return 'warning'
  }
  return 'neutral'
}

function diagnosticCodes(row: AdminCockpitRow): string[] {
  if (!row.installation) return []
  return [...new Set([
    row.installation.health.reasonCode,
    row.installation.migration.code,
  ].filter((value): value is string => Boolean(value)))]
}

const skeletonRows = Array.from({ length: 6 }, (_, index) => index)
</script>

<template>
  <section class="table-panel" aria-labelledby="cockpit-table-title">
    <div class="table-panel__heading">
      <div>
        <h2 id="cockpit-table-title">Installazioni runtime</h2>
        <p>Fotografia read-only ordinata per ultimo contatto.</p>
      </div>
      <span class="row-count">{{ rows.length }} righe</span>
    </div>

    <div v-if="error" class="state-panel state-panel--error" role="alert">
      <div>
        <strong>{{ rows.length > 0 ? 'Aggiornamento non riuscito' : 'Fotografia non disponibile' }}</strong>
        <p>{{ error }}</p>
      </div>
      <button type="button" @click="emit('retry')">Riprova</button>
    </div>

    <div v-if="!error && !loading && rows.length === 0" class="state-panel" role="status">
      <strong>Nessun report runtime</strong>
      <p>Le installazioni compariranno dopo il primo report della RuntimeWindow.</p>
    </div>

    <div
      v-if="rows.length > 0 || (loading && !error)"
      class="table-scroll"
      tabindex="0"
      aria-label="Tabella installazioni; scorri orizzontalmente per tutte le colonne"
    >
      <table :aria-busy="loading ? 'true' : 'false'">
        <thead>
          <tr>
            <th scope="col">Utente</th>
            <th scope="col">Installazione</th>
            <th scope="col" title="Lette dal segnale periodico di questa installazione">Versioni installazione</th>
            <th scope="col">Installazione registrata il</th>
            <th scope="col">Ultimo avvio della Suite</th>
            <th scope="col">Ultima apertura Dashboard</th>
            <th scope="col">Ultimo contatto segnalato</th>
            <th scope="col">Update</th>
            <th scope="col">Stato e migrazione</th>
            <th scope="col">Errori sintetici</th>
          </tr>
        </thead>
        <tbody v-if="loading && rows.length === 0">
          <tr v-for="index in skeletonRows" :key="index" class="skeleton-row" aria-hidden="true">
            <td v-for="column in 10" :key="column"><span class="skeleton-line"></span></td>
          </tr>
        </tbody>
        <tbody v-else>
          <tr v-for="row in props.rows" :key="row.rowId" :class="{ 'row--missing': !row.installation }">
            <td>
              <div class="pilot-cell">
                <strong>{{ pilotName(row) }}</strong>
                <span class="mono">{{ row.pilot.uid }}</span>
                <span>{{ row.pilot.role || 'ruolo sconosciuto' }} · {{ row.installationCount }} installazioni</span>
                <span v-if="!row.directoryAvailable" class="text-warning">Fuori dalla finestra directory</span>
              </div>
            </td>
            <template v-if="row.installation">
              <td>
                <code>{{ row.installation.installationId }}</code>
                <span class="secondary">{{ row.installation.channel || 'canale sconosciuto' }}</span>
              </td>
              <td>
                <strong class="mono">{{ row.installation.suiteVersion || 'n/d' }}</strong>
                <span class="secondary mono">
                  L {{ row.installation.components.launcher || '—' }} ·
                  W {{ row.installation.components.webapp || '—' }}
                </span>
                <span class="secondary mono">
                  G {{ row.installation.components.logger || '—' }} ·
                  K {{ row.installation.components.kokoroRuntime || '—' }}
                </span>
                <span class="secondary os-line">{{ props.osByInstallation?.[row.installation.installationId] || 'Windows: non ancora noto' }}</span>
              </td>
              <td>
                <time class="mono" :datetime="row.installation.installationRegisteredAt || undefined">
                  {{ formatTimestamp(row.installation.installationRegisteredAt) }}
                </time>
              </td>
              <td>
                <time class="mono" :datetime="row.installation.lastSuiteLaunchAt || undefined">
                  {{ formatTimestamp(row.installation.lastSuiteLaunchAt, 'Mai registrato') }}
                </time>
              </td>
              <td>
                <time class="mono" :datetime="row.installation.lastDashboardOpenedAt || undefined">
                  {{ formatTimestamp(row.installation.lastDashboardOpenedAt, 'Mai registrato') }}
                </time>
              </td>
              <td>
                <time class="mono" :datetime="row.installation.lastContactAt || undefined">
                  {{ formatTimestamp(row.installation.lastContactAt) }}
                </time>
                <span class="status-line" :title="CONTACT_HINT">
                  <i class="status-dot" :class="`status-dot--${contactState(row.installation.lastContactAt).tone}`"></i>
                  {{ contactState(row.installation.lastContactAt).label }}
                </span>
              </td>
              <td>
                <span class="status-line">
                  <i class="status-dot" :class="`status-dot--${semanticTone(row.installation.updateState)}`"></i>
                  {{ row.installation.updateState }}
                </span>
                <time v-if="row.installation.lastCheckAt" class="secondary mono" :datetime="row.installation.lastCheckAt">
                  Check {{ formatTimestamp(row.installation.lastCheckAt) }}
                </time>
              </td>
              <td>
                <span class="status-line">
                  <i class="status-dot" :class="`status-dot--${semanticTone(row.installation.health.status)}`"></i>
                  {{ healthLabel(row.installation.health.status) }}
                </span>
                <span class="secondary mono">{{ row.installation.health.status }} · {{ row.installation.health.phase }}</span>
                <span class="secondary">
                  Migrazione {{ row.installation.migration.status }} ·
                  <span class="tabular">{{ row.installation.migration.progress }}%</span>
                </span>
                <span class="secondary">{{ row.installation.migration.phase }}</span>
              </td>
              <td>
                <span v-if="diagnosticCodes(row).length === 0" class="secondary">Nessun codice</span>
                <code v-for="code in diagnosticCodes(row)" v-else :key="code">{{ code }}</code>
              </td>
            </template>
            <td v-else colspan="9">
              <span class="status-line">
                <i class="status-dot status-dot--neutral"></i>
                Nessun report per-installazione nella fotografia corrente
              </span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="!error" class="scroll-hint">Su finestre strette, scorri la tabella orizzontalmente.</p>
  </section>
</template>

<style scoped lang="scss">
@use '@/assets/scss/variables' as *;

.table-panel {
  overflow: hidden;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 0;
}

.table-panel__heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: $spacing-md;
  padding: $spacing-md;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08); border-image: var(--rc-rule-x-soft) 1;
}

h2 {
  margin: 0;
  color: $text-primary;
  font-family: $font-primary;
  font-size: $font-size-lg;
  font-weight: $font-weight-semibold;
  letter-spacing: -0.02em;
}

.table-panel__heading p,
.state-panel p {
  margin: $spacing-xs 0 0;
  color: $text-muted;
  font-size: $font-size-xs;
}

.row-count,
.tabular {
  font-variant-numeric: tabular-nums;
}

.row-count {
  color: $text-muted;
  font-size: $font-size-xs;
}

.table-scroll {
  overflow-x: auto;
  outline: none;
}

.table-scroll:focus-visible {
  box-shadow: inset 0 0 0 2px var(--theme-accent);
}

/* PIP-588: fixed columns fit a 1440 px screen; below that the table scrolls inside its box. */
table {
  width: 100%;
  min-width: 1280px;
  table-layout: fixed;
  border-collapse: collapse;
  color: $text-secondary;
  font-family: $font-primary;
  font-size: $font-size-xs;
}

th,
td {
  padding: $spacing-sm 10px;
  text-align: left;
  vertical-align: top;
  border-bottom: 1px solid transparent;
  // Long ids and codes wrap inside their fixed column instead of widening the table.
  overflow-wrap: anywhere;
}

th {
  position: sticky;
  top: 0;
  z-index: $z-base;
  color: $text-secondary;
  font-weight: $font-weight-medium;
  white-space: normal;
  line-height: 1.25;
  background: $bg-secondary;
}

th:nth-child(1) { width: 14%; }
th:nth-child(2) { width: 10%; }
th:nth-child(3) { width: 13%; }
th:nth-child(n + 4):nth-child(-n + 7) { width: 9%; }
th:nth-child(8) { width: 8%; }
th:nth-child(9) { width: 11%; }
th:nth-child(10) { width: 8%; }

tbody tr {
  transition: background-color 80ms ease-out;
}

@media (hover: hover) and (pointer: fine) {
  tbody tr:hover {
    background: rgba(var(--theme-accent-rgb), 0.055);
  }
}

tbody tr:last-child td {
  border-bottom: 0;
}

td > strong,
td > span,
td > time,
td > code {
  display: block;
}

.pilot-cell {
  display: grid;
  min-width: 0;
  gap: $spacing-xs;
}

.pilot-cell strong {
  color: $text-primary;
  font-weight: $font-weight-medium;
}

.mono,
code {
  font-family: var(--rc-font-body); font-variant-numeric: tabular-nums;
  font-variant-numeric: tabular-nums slashed-zero;
}

code {
  // PIP-588: ids and error codes wrap within the fixed column; never cut with an ellipsis.
  display: block;
  max-width: 100%;
  color: var(--rc-ink-soft);
  font-size: 11px;
  overflow-wrap: anywhere;
}

.secondary {
  margin-top: $spacing-xs;
  color: $text-muted;
}

.status-line {
  display: inline-flex;
  align-items: center;
  gap: $spacing-sm;
  color: $text-secondary;
}

.status-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  border-radius: 0;
  background: $text-disabled;
}

.status-dot--success { background: $accent-success; }
.status-dot--warning { background: $accent-warning; }
.status-dot--danger { background: $accent-danger; }
.status-dot--neutral { background: $text-muted; }
.text-warning { color: #fbbf24; }
.row--missing { background: rgba(255, 255, 255, 0.012); }

.state-panel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: $spacing-md;
  min-height: 120px;
  padding: $spacing-lg;
  color: $text-secondary;
}

.state-panel strong {
  color: $text-primary;
}

.state-panel--error {
  border-left: 2px solid $accent-danger;
}

.state-panel button {
  min-height: 44px;
  padding: $spacing-sm $spacing-md;
  color: $text-primary;
  font: inherit;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 0;
  cursor: pointer;
}

.state-panel button:focus-visible {
  outline: 2px solid var(--theme-accent);
  outline-offset: 2px;
}

.skeleton-line {
  display: block;
  width: 100%;
  height: 12px;
  border-radius: 0;
  background: rgba(255, 255, 255, 0.075);
  animation: skeleton-pulse 1.2s ease-in-out infinite;
}

@keyframes skeleton-pulse {
  50% { opacity: 0.45; }
}

.scroll-hint {
  display: none;
  margin: 0;
  padding: $spacing-sm $spacing-md;
  color: $text-muted;
  font-size: 11px;
  border-top: 1px solid rgba(255, 255, 255, 0.06); border-image: var(--rc-rule-x-soft) 1;
}

@media (max-width: $breakpoint-xl) {
  .scroll-hint { display: block; }
}

@media (prefers-reduced-motion: reduce) {
  tbody tr { transition: none; }
  .skeleton-line { animation-duration: 2.4s; }
}
table tr { background: var(--rc-rule-x-soft) bottom / 100% 1px no-repeat; }
</style>
