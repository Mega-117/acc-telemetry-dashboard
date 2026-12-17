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

/** `$name: value;` lines of the SCSS file, grouped. `-rgb` helpers (numbers for rgba()) are not tokens to show. */
export function parseTokens(scss: string): Token[] {
  const tokens: Token[] = []
  for (const match of scss.matchAll(/^\s*\$([a-z0-9-]+)\s*:\s*([^;]+);/gim)) {
    const name = match[1]!
    if (name.endsWith('-rgb')) continue
    const group = GROUPS.find(([re]) => re.test(name))?.[1]
    if (group) tokens.push({ name, value: match[2]!.replace(/\s*\/\/.*$/, '').trim(), group })
  }
  return tokens
}

/** Groups with no token: the guide must say so instead of looking complete. */
export function missingGroups(tokens: Token[]): TokenGroup[] {
  return REQUIRED_GROUPS.filter(group => !tokens.some(t => t.group === group))
}
