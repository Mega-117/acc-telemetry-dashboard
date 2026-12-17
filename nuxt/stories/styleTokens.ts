// PIP-805 (17/12): the style guide reads the design tokens from their one source, app/assets/scss/_variables.scss.
export type TokenGroup = 'colori' | 'spaziature' | 'font' | 'dimensioni del testo' | 'pesi' | 'raggi' | 'ombre'
export interface Token { name: string, value: string, group: TokenGroup }

const GROUPS: Array<[RegExp, TokenGroup]> = [
  [/^(bg|theme|accent|racing|link|text)-/, 'colori'],
  [/^spacing-/, 'spaziature'],
  [/^font-size-/, 'dimensioni del testo'],
  [/^font-weight-/, 'pesi'],
  [/^font-/, 'font'],
  [/^radius-/, 'raggi'],
  [/^shadow-/, 'ombre'],
]

export const REQUIRED_GROUPS: TokenGroup[] = ['colori', 'spaziature', 'font', 'dimensioni del testo', 'pesi', 'raggi', 'ombre']

function hexToRgb(hex: string): string | null {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? [...h].map(c => c + c).join('') : h
  if (!/^[0-9a-f]{6}$/i.test(full)) return null
  return [0, 2, 4].map(i => Number.parseInt(full.slice(i, i + 2), 16)).join(', ')
}

/** A value the browser can draw: `$other` replaced by its value, Sass `rgba(#hex, a)` written as CSS. Codex 17/12:
 * `rgba($theme-accent, 0.3)` was shown raw and drew nothing. */
export function resolveValue(value: string, all: Map<string, string>, depth = 0): string {
  if (depth > 10) return value
  const replaced = value.replace(/\$([a-z0-9-]+)/gi, (whole, name: string) => all.has(name) ? resolveValue(all.get(name)!, all, depth + 1) : whole)
  return replaced.replace(/rgba\(\s*(#[0-9a-f]{3,6})\s*,\s*([\d.]+)\s*\)/gi, (whole, hex: string, alpha: string) => {
    const rgb = hexToRgb(hex)
    return rgb ? `rgba(${rgb}, ${alpha})` : whole
  })
}

/** `$name: value;` lines of the SCSS file, grouped. `-rgb` helpers (numbers for rgba()) are not tokens to show. */
export function parseTokens(scss: string): Token[] {
  const raw = new Map<string, string>()
  for (const match of scss.matchAll(/^\s*\$([a-z0-9-]+)\s*:\s*([^;]+);/gim)) raw.set(match[1]!, match[2]!.replace(/\s*\/\/.*$/, '').trim())
  const tokens: Token[] = []
  for (const [name, value] of raw) {
    if (name.endsWith('-rgb')) continue
    const group = GROUPS.find(([re]) => re.test(name))?.[1]
    if (group) tokens.push({ name, value: resolveValue(value, raw), group })
  }
  return tokens
}

/** Tokens the guide cannot draw (a Sass function or a variable it does not know): shown as a problem, never hidden. */
export function unresolvedTokens(tokens: Token[]): string[] {
  return tokens.filter(t => /\$|\b(darken|lighten|mix|adjust|scale-color)\(/.test(t.value)).map(t => t.name)
}

/** Groups with no token: the guide must say so instead of looking complete. */
export function missingGroups(tokens: Token[]): TokenGroup[] {
  return REQUIRED_GROUPS.filter(group => !tokens.some(t => t.group === group))
}
