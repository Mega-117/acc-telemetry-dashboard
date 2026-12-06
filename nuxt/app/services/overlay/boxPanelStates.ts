// PIP-786 (owner 06/12): every state of the Ctrl+K Box panel, with fake data, for the dev gallery page
// (/dev-box-panel) and the layout test. Development only: imported by the dev page and the tests, never by the app.
import type { TyreEngineerViewModel } from '~/services/overlay/tyreEngineerViewModel'

type Api = Record<string, (...args: never[]) => Promise<unknown>>
export interface BoxPanelState {
  id: string
  title: string
  engineer: TyreEngineerViewModel
  api: Api
  /** the stop pop-up (shown by itself while driving), not the full Box screen */
  popup?: boolean
  /** after mount, click Imposta (the apply answer decides the state shown) */
  clickApply?: boolean
}

const never = () => new Promise<never>(() => {})
const known = async () => ({ ok: true, ducts: { front: 4, rear: 4 }, pads: null })
const ducts = async () => ({ ok: true, advice: { front: { duct: 3, reason: 'brakes', brake_mean: 520, core: 80 },
  rear: { duct: 4, reason: 'brakes', brake_mean: 480, core: 78 }, warnings: [] },
box: { grid: { cold: [26.0, 26.4, 25.5, 25.9], expectedHot: [30.5, 30.5, 30.5, 30.5], source: 'simulation' } } })
const KEY = '["donington","ferrari_296_gt3","dev",1,0]'
const fuelOk = async (o: { mode: string, minutes: number }) => o.mode === 'auto'
  ? { ok: true, sessionUsable: true, litres: 42, needed: 42, capped: false, coveredMin: 28, contextKey: KEY }
  : { ok: true, sessionUsable: true, litres: 8 + 2 * o.minutes, needed: 8 + 2 * o.minutes, capped: false, contextKey: KEY }
const fuelFull = async () => ({ ok: true, sessionUsable: true, litres: 120, needed: 303, capped: true, coveredMin: 180, tankMin: 66, contextKey: KEY })
const fuelNotReady = async () => ({ ok: false, sessionUsable: null, reason: 'Mancano consumo, riferimento giro o capacità serbatoio.' })

const grid = (over: Record<string, unknown> = {}) => ({
  id: 'g1', compound: 'WET', pressures: { cold: [26.0, 26.4, 25.5, 25.9], expectedHot: [30.5, 30.5, 30.5, 30.5], target: 30.5 },
  ducts: { front: 3, rear: 4, reason: 'brakes', confidence: 'high' }, fuelStartL: null, fuelLaps: null, fuelCappedByTank: false,
  timeline: null, fuelSplit: null, fuelCanSplit: false, fuelNotRace: true, stops: null, rulesKnown: true, forecast: null, ...over,
})
const vm = (over: Partial<TyreEngineerViewModel> = {}): TyreEngineerViewModel => ({
  grid: null, stop: null, refuelRequired: null, tyreChangeRequired: null, rulesFromGame: true, driverSwapRequired: false,
  stintMinutes: null, raceStarted: false, raceId: 'dev', ...over,
} as TyreEngineerViewModel)
const raceGrid = (stopMin: number[]) => grid({ compound: 'DRY', fuelNotRace: false, fuelStartL: 47, stops: stopMin.length,
  timeline: { raceMin: 30, windowMin: [5, 27], stopMin, fuelPerMinL: 1.5, formationL: 2, tankL: 120, lapMin: 1.5 } })
const stop = { id: 's1', reason: 'mandatory', compound: 'DRY', tyres: true, tyresRequired: false, tyresMandatory: false,
  fuelMandatory: true, repairAvailable: true, stopOnly: false,
  pressures: { cold: [25.5, 26.4, 25.2, 25.8], expectedHot: [27, 27, 27, 27], target: 27 },
  fuelAddL: 18, repair: false, repairWhy: 'pace', repairLossSPerLap: 0.4, repairS: 9, rientra: true, optionalTyreExtraS: null }

const base: Api = { engineerSetupKnown: known, engineerDucts: ducts, engineerFuelChoice: fuelOk as never }

export const BOX_PANEL_STATES: BoxPanelState[] = [
  { id: 'quali-ready', title: 'Qualifica · pronto', engineer: vm({ grid: grid() as never }), api: base },
  { id: 'quali-full', title: 'Qualifica · serbatoio non basta', engineer: vm({ grid: grid() as never }), api: { ...base, engineerFuelChoice: fuelFull as never } },
  { id: 'quali-not-ready', title: 'Qualifica · conto non pronto', engineer: vm({ grid: grid() as never }), api: { ...base, engineerFuelChoice: fuelNotReady as never } },
  { id: 'calculating', title: 'Box sta calcolando', engineer: vm({ grid: grid() as never }), api: { ...base, engineerDucts: never } },
  { id: 'applying', title: 'Box sta scrivendo', engineer: vm({ grid: grid() as never }), api: { ...base, engineerApplyGrid: never }, clickApply: true },
  { id: 'done-ok', title: 'Esito ok', engineer: vm({ grid: grid() as never }), clickApply: true,
    api: { ...base, engineerApplyGrid: async () => ({ ok: true, compound: { to: 'WET' }, pressures: { ok: true }, fuel: { ok: true, litres: 120, capped: true, reason: 'Benzina 8 → 120 L.' } }) } },
  { id: 'done-error', title: 'Esito errore (testo lungo)', engineer: vm({ grid: grid() as never }), clickApply: true,
    api: { ...base, engineerApplyGrid: async () => ({ ok: false, reason: 'In pausa in pista il Setup non c\'è: torna ai box per usare le automazioni.', pressures: { ok: false } }) } },
  { id: 'race-grid', title: 'Gara · griglia, 1 sosta', engineer: vm({ grid: raceGrid([22]) as never }), api: base },
  { id: 'race-3-stops', title: 'Gara · 3 soste vicine', engineer: vm({ grid: raceGrid([22, 23, 25]) as never }), api: base },
  { id: 'race-stop', title: 'Gara · sosta proposta', engineer: vm({ stop: stop as never, raceStarted: true }), api: base },
  { id: 'race-stop-popup', title: 'Gara · pop-up della sosta', engineer: vm({ stop: stop as never, raceStarted: true }), api: base, popup: true },
  { id: 'race-stop-popup-calc', title: 'Gara · pop-up, Box calcola', engineer: vm({ stop: stop as never, raceStarted: true }), api: { ...base, engineerDucts: never }, popup: true },
  { id: 'no-proposal', title: 'Nessuna proposta', engineer: vm({ raceStarted: false }), api: base },
]
