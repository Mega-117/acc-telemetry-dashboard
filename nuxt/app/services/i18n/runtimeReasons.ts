// Owner 09/12 ("Box in inglese", then the rest): the desktop program answers Box, fuel and Setup automations with
// Italian sentences (they are also diary and audit text, so they stay Italian there). The panel shows them in the
// interface language: in English the known sentences are translated here; an unknown one is shown as sent.
import { useI18n } from '~/i18n'

type Rule = [RegExp, (m: RegExpMatchArray) => string]

const RULES: Rule[] = [
  [/^Setup impostato\. Menu Pausa confermato\.$/, () => 'Setup written. Pause menu confirmed.'],
  [/^Setup impostato\. Ritorno al menu Pausa in corso\.$/, () => 'Setup written. Returning to the Pause menu.'],
  [/^Setup impostato, ma il menu Pausa non è confermato: controlla la schermata\.$/, () => 'Setup written, but the Pause menu is not confirmed: check the screen.'],
  [/^Condotti letti\. Menu Pausa confermato\.$/, () => 'Ducts read. Pause menu confirmed.'],
  [/^Condotti letti\. Ritorno al menu Pausa in corso\.$/, () => 'Ducts read. Returning to the Pause menu.'],
  [/^Benzina (\d+) → (\d+) L\.$/, m => `Fuel ${m[1]} → ${m[2]} L.`],
  [/^Benzina non toccata\.$/, () => 'Fuel left as it is.'],
  [/^Benzina non verificata: setup fermato\.$/, () => 'Fuel not verified: setup stopped.'],
  [/^Benzina non calcolabile: impostala a mano\.$/, () => 'Fuel cannot be calculated: set it by hand.'],
  [/^Benzina non impostata\.$/, () => 'Fuel not set.'],
  [/^Non impostata: il setup si è fermato prima\.$/, () => 'Not set: the setup stopped before.'],
  [/^La sessione è cambiata: benzina non scritta\.$/, () => 'The session changed: fuel not written.'],
  [/^La sessione è cambiata dal clic: nessun valore toccato\. Riapri Box\.$/, () => 'The session changed since the click: nothing touched. Reopen Box.'],
  [/^Automazione carburante già in corso\.$/, () => 'Fuel automation already running.'],
  [/^Tempo della sessione non disponibile: scegli i minuti\.$/, () => 'Session time not available: choose the minutes.'],
  [/^Capacità serbatoio non disponibile\.$/, () => 'Tank capacity not available.'],
  [/^Carburante Setup non stabile o pacchetti fermi\.$/, () => 'Setup fuel not stable or data stopped.'],
  [/^Obiettivo oltre la capacita del serbatoio\.$/, () => 'Target above the tank capacity.'],
  [/^Valore finale carburante non verificato\.$/, () => 'Final fuel value not verified.'],
  [/^Anteprima cambiata: controlla i litri e riprova\.$/, () => 'Preview changed: check the litres and try again.'],
  [/^Nessuna proposta di partenza in questo momento\.$/, () => 'No start proposal right now.'],
  [/^La proposta è cambiata: controlla quella nuova e conferma di nuovo\.$/, () => 'The proposal changed: check the new one and confirm again.'],
  [/^Le pressioni sono cambiate col meteo: controlla quelle nuove e conferma di nuovo\.$/, () => 'Pressures changed with the weather: check the new ones and confirm again.'],
  [/^I condotti consigliati sono cambiati col meteo: controllali e reimposta\.$/, () => 'The recommended ducts changed with the weather: check them and set again.'],
  [/^Proposta già in applicazione\.$/, () => 'Proposal already being applied.'],
  [/^Pressioni della proposta non disponibili\.$/, () => 'Proposal pressures not available.'],
  [/^Mescola montata non letta dal gioco: nessun valore toccato\.$/, () => 'Fitted compound not read from the game: nothing touched.'],
  [/^Pressioni lette dopo diverse da quelle della proposta\.( Controlla il setup\.)?$/, m => `Pressures read afterwards differ from the proposal.${m[1] ? ' Check the setup.' : ''}`],
  [/^Menu Pausa con la voce SETUP non riconosciuto: apri il menu pausa ai box o in griglia\.( Controlla il setup\.)?$/, () => 'Pause menu with SETUP not recognised: open the pause menu in the pits or on the grid.'],
  [/^Il Setup non si è aperto dopo Invio sulla voce SETUP\.( Controlla il setup\.)?$/, m => `The Setup did not open after Enter on SETUP.${m[1] ? ' Check the setup.' : ''}`],
  [/^Dati ACC, sessione o vettura non validi: sequenza fermata\.( Controlla il setup\.)?$/, () => 'ACC data, session or car not valid: sequence stopped.'],
  [/^Finestra ACC spostata o ridimensionata\.( Controlla il setup\.)?$/, () => 'ACC window moved or resized.'],
  [/^Ritorno al menu Pausa in corso: riprova tra un attimo\.$/, () => 'Returning to the Pause menu: try again in a moment.'],
  [/^PSI non leggibili su questo schermo \((.*)\): nessuna pressione toccata\.( Controlla il setup\.)?$/, m => `PSI not readable on this screen (${m[1]}): no pressure touched.`],
  [/^Gomme da (asciutto|bagnato) non confermate dal gioco: pressioni non toccate\.( Controlla il setup\.)?$/, m => `${m[1] === 'bagnato' ? 'Wet' : 'Dry'} tyres not confirmed by the game: pressures not touched.`],
  [/^Il gioco non segue ancora il setup \(set gomme 0\): mescola e pressioni non toccate\.( Controlla il setup\.)?$/, () => 'The game does not follow the setup yet (tyre set 0): compound and pressures not touched.'],
]

/** A desktop-program sentence in the interface language (unknown sentences unchanged). */
export function runtimeText(text: string | null | undefined): string {
  const value = String(text ?? '')
  if (useI18n().locale.value !== 'en' || !value) return value
  const trimmed = value.trim()
  for (const [pattern, english] of RULES) {
    const match = trimmed.match(pattern)
    if (match) return english(match)
  }
  return value
}
