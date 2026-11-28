import { describe, expect, it } from 'vitest'
import { usagePageName } from '~/services/usage/usagePages'

describe('PIP-778 usagePageName', () => {
  it('names the app pages and nothing else', () => {
    expect(usagePageName('/')).toBe('panoramica')
    expect(usagePageName('/panoramica')).toBe('panoramica')
    expect(usagePageName('/sessioni')).toBe('sessioni')
    expect(usagePageName('/sessioni/abc123?tab=telemetria')).toBe('sessione')
    expect(usagePageName('/piste/monza/')).toBe('pista')
    expect(usagePageName('/statistiche')).toBe('statistiche')
    expect(usagePageName('/piloti/xyz')).toBe('piloti')
    for (const other of ['/training-overlay', '/overlay-surface', '/admin/utilizzo', '/dev', '/tyres-overlay']) {
      expect(usagePageName(other)).toBeNull()
    }
  })
})
