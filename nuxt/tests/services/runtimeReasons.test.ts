import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '~/i18n'
import { runtimeText } from '~/services/i18n/runtimeReasons'
import { gridApplyOutcome } from '~/services/overlay/tyreEngineerViewModel'
import { readableReason } from '~/services/overlay/controlKStatus'

// Owner 09/12: the program's Italian sentences shown in the interface language.
describe('runtime sentences in the interface language', () => {
  afterEach(() => setLocale('it'))
  it('Italian stays as sent', () => {
    expect(runtimeText('Benzina 16 → 10 L.')).toBe('Benzina 16 → 10 L.')
  })
  it('English translates the known sentences, with their values', () => {
    setLocale('en')
    expect(runtimeText('Benzina 16 → 10 L.')).toBe('Fuel 16 → 10 L.')
    expect(runtimeText('PSI non leggibili su questo schermo (riquadri PSI non trovati): nessuna pressione toccata. Controlla il setup.'))
      .toBe('PSI not readable on this screen (riquadri PSI non trovati): no pressure touched.')
    expect(runtimeText('Ritorno al menu Pausa in corso: riprova tra un attimo.')).toBe('Returning to the Pause menu: try again in a moment.')
    expect(runtimeText('frase sconosciuta')).toBe('frase sconosciuta')
  })
  it('the Box outcome and the status line use it', () => {
    setLocale('en')
    const outcome = gridApplyOutcome({ ok: true, pressures: { ok: true }, fuel: { ok: true, reason: 'Benzina 16 → 10 L.' } } as never)
    expect(outcome.text).toContain('Fuel 16 → 10 L.')
    expect(readableReason('Automazione carburante già in corso.')).toBe('Fuel automation already running.')
  })
})
