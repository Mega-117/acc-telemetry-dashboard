// PIP-809 (21/12): the charts of the pilot UI. Palette: the series colours are the session tokens (sessionPalette,
// PIP-654) - qualify yellow, race red, average/practice blue - always with the same meaning. The real chart
// components with sample data: normal, few points, empty, loading. Each story marks its root with data-story.
import TrackTimesChart from '../../app/components/charts/TrackTimesChart.vue'
import ProgressChart from '../../app/components/stats/ProgressChart.vue'
import type { SessionDocument } from '../../app/types/telemetry'

export default { title: 'Grafici/Grafici', tags: ['!autodocs'] }

const frame = (inner: string, width = 760) => `<div data-story style="padding: 24px; display: grid; gap: 24px; width: ${width}px">${inner}</div>`
const code = 'font: 12px/1.4 ui-monospace, Consolas, monospace; color: var(--rc-ink-muted)'

export const Palette = {
  render: () => ({
    setup: () => ({ code, series: [
      { token: '--rc-qualify', name: 'Qualifica', use: 'miglior giro in qualifica' },
      { token: '--rc-race', name: 'Gara', use: 'miglior giro in gara' },
      { token: '--rc-practice', name: 'Prove / media', use: 'prove libere e passo medio in gara' },
      { token: '--rc-ink-faint', name: 'Riferimento', use: 'assi, griglia, valori senza significato di sessione' },
    ] }),
    template: frame(`
      <p style="margin: 0; color: var(--rc-ink-soft); font-size: 13px; max-width: 70ch">Ogni serie ha un colore con un solo significato, lo stesso in tutta l'app: i colori delle sessioni vengono dai token (utils/sessionPalette.ts). Assi e griglia restano grigi e leggeri, l'unità è scritta sull'asse, il tooltip mostra il valore esatto, e ogni grafico ha anche l'elenco dei valori leggibile come testo.</p>
      <div v-for="s in series" :key="s.token" data-test="token" style="display: grid; grid-template-columns: 56px 1fr; gap: 12px; align-items: center">
        <svg width="56" height="18" aria-hidden="true"><line x1="2" y1="9" x2="54" y2="9" :style="{ stroke: 'var(' + s.token + ')' }" stroke-width="3" /><circle cx="28" cy="9" r="4" :style="{ fill: 'var(' + s.token + ')' }" /></svg>
        <div><strong style="font-size: 13px">{{ s.name }}</strong> <span :style="code">{{ s.token }} · {{ s.use }}</span></div>
      </div>`),
  }),
}

const day = (d: number) => `2026-12-${String(d).padStart(2, '0')}`
// A realistic GT3 progress at Monza: qualifying from 1:47.9 to 1:47.3, race laps about half a second slower.
const history = [3, 5, 8, 10, 12, 15, 17, 19].map((d, i) => ({ date: day(d), dateStart: `${day(d)}T20:00:00Z`, sessionId: `s${i}`,
  bestQualy: `1:47.${String(900 - i * 80).padStart(3, '0')}`, bestRace: i % 2 ? `1:48.${String(400 - i * 37).padStart(3, '0')}` : undefined }))
// The day the chart counts its periods back from: fixed, so the story looks the same on any date (review 21/12).
const CHART_NOW = Date.UTC(2026, 11, 20, 18)

export const TempiDellaPista = {
  render: () => ({ components: { TrackTimesChart }, setup: () => ({ history, now: CHART_NOW }), template: frame(`<TrackTimesChart :history="history" :now-ms="now" />`) }),
}
export const TempiDellaPistaPochiDati = {
  render: () => ({ components: { TrackTimesChart }, setup: () => ({ history: history.slice(0, 1), now: CHART_NOW }), template: frame(`<TrackTimesChart :history="history" :now-ms="now" />`) }),
}
export const TempiDellaPistaVuoto = {
  render: () => ({ components: { TrackTimesChart }, setup: () => ({ now: CHART_NOW }), template: frame(`<TrackTimesChart :history="[]" :now-ms="now" />`) }),
}
export const TempiDellaPistaInCaricamento = {
  render: () => ({ components: { TrackTimesChart }, setup: () => ({ now: CHART_NOW }), template: frame(`<TrackTimesChart :history="[]" :loading="true" :now-ms="now" />`) }),
}

const NOW = new Date(2026, 11, 20, 18, 0).getTime()
const session = (d: number, race: number, qualy?: number): SessionDocument => ({
  meta: { date_start: new Date(2026, 11, d, 20).toISOString(), track: 'monza', car: 'ferrari_296_gt3', session_type: 2, gameId: 'acc' },
  summary: { totalTime: 3_600_000, laps: 20, lapsValid: 18, bestLap: race, best_race_ms: race, ...(qualy ? { best_qualy_ms: qualy } : {}) },
} as unknown as SessionDocument)
const sessions = [[2, 108_900, 107_400], [5, 108_300], [8, 107_950, 107_100], [11, 108_100], [14, 107_600, 106_900], [17, 107_420], [19, 107_210, 106_700]]
  .map(([d, r, q]) => session(d!, r!, q))

export const StaiMigliorando = {
  render: () => ({ components: { ProgressChart }, setup: () => ({ sessions, now: NOW }), template: frame(`<ProgressChart :sessions="sessions" :now-ms="now" />`, 640) }),
}
export const StaiMigliorandoVuoto = {
  render: () => ({ components: { ProgressChart }, setup: () => ({ now: NOW }), template: frame(`<ProgressChart :sessions="[]" :now-ms="now" />`, 640) }),
}
