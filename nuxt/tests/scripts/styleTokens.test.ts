// PIP-805: the style guide reads every token group from _variables.scss; an empty group is reported, never hidden.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { missingGroups, parseTokens, unresolvedTokens } from '../../stories/styleTokens'

const scss = readFileSync(fileURLToPath(new URL('../../app/assets/scss/_variables.scss', import.meta.url)), 'utf8')

describe('style guide tokens', () => {
  it('finds every group in the real variables file, and every value can be drawn', () => {
    const tokens = parseTokens(scss)
    expect(missingGroups(tokens)).toEqual([])
    expect(unresolvedTokens(tokens)).toEqual([])
    expect(tokens.find(t => t.name === 'shadow-glow')?.value).toBe('0 0 20px rgba(139, 92, 246, 0.3)')
    expect(tokens.find(t => t.name === 'link-color')?.value).toBe('#e10600')
  })

  it('a Sass function the guide cannot draw is reported', () => {
    expect(unresolvedTokens(parseTokens('$bg-card: darken(#111, 5%);'))).toEqual(['bg-card'])
  })

  it('reads name, value and group; skips the -rgb helpers and comments', () => {
    const tokens = parseTokens('$bg-card: #111; // card\n$bg-card-rgb: 1, 2, 3;\n$font-size-xs: 0.75rem; // 12px\n$spacing-md: 16px;')
    expect(tokens).toEqual([
      { name: 'bg-card', value: '#111', group: 'colori' },
      { name: 'font-size-xs', value: '0.75rem', group: 'dimensioni del testo' },
      { name: 'spacing-md', value: '16px', group: 'spaziature' },
    ])
  })

  it('a file without a group says which one is missing', () => {
    expect(missingGroups(parseTokens('$bg-card: #111;'))).toContain('ombre')
  })
})
