// PIP-809 (21/12): the tokens of app/assets/scss/_rc-tokens.scss, read from the file itself (one source): the
// catalog never keeps its own copy of a colour or a size.
export interface RcToken { name: string, value: string, note: string, group: string }

/** `--rc-name: value; // note` lines, grouped by the `// Group` comment line above them. */
export function parseRcTokens(scss: string): RcToken[] {
  const tokens: RcToken[] = []
  let group = ''
  for (const line of scss.split(/\r?\n/)) {
    const heading = line.match(/^\s{2}\/\/\s*(.+)$/)
    if (heading) { group = heading[1]!.replace(/\s*\(.*$/, '').trim(); continue } // 'Session colours (also ...)' -> 'Session colours'
    const m = line.match(/^\s*(--rc-[a-z0-9-]+)\s*:\s*([^;]+);\s*(?:\/\/\s*(.*))?$/i)
    if (m) tokens.push({ name: m[1]!, value: m[2]!.trim(), note: (m[3] ?? '').trim(), group })
  }
  return tokens
}
