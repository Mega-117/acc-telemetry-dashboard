// PIP-809 (21/12): the guard of the design system. In the pilot's surfaces a control written by hand instead of the
// common component (RcButton, RcSelect, RcSegmented, RcCheckbox, RcSlider, RcTextField, RcModal) may not grow: each
// file keeps at most the count it had when the catalog was made (design-system-baseline.json). A new page starts at 0.
// When a page moves to the common components its count goes down and the baseline must follow (staleBaseline).
// Admin, coach, dev pages and the Pit Wall concept stay out (owner 21/12: pilot only).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

// Each rule looks at one opening tag (name + attributes, read with quotes respected, so `:disabled="a > b"` does not
// cut it short); comments are removed first (review 21/12: Codex + Opus).
type Tag = { name: string, attrs: string }
export const RULES = {
  'rc-btn': { test: (t: Tag) => /^(button|a|NuxtLink)$/.test(t.name) && /(^|[\s'"])rc-btn(?=[\s'"]|$)/.test(t.attrs), use: 'RcButton' },
  select: { test: (t: Tag) => t.name === 'select', use: 'RcSelect' },
  'rc-switch': { test: (t: Tag) => /(^|[\s'"])rc-switch(?=[\s'"]|$)/.test(t.attrs), use: 'RcSegmented' },
  checkbox: { test: (t: Tag) => t.name === 'input' && /\btype="checkbox"/.test(t.attrs), use: 'RcCheckbox' },
  range: { test: (t: Tag) => t.name === 'input' && /\btype="range"/.test(t.attrs), use: 'RcSlider' },
  dialog: { test: (t: Tag) => /\brole="dialog"/.test(t.attrs), use: 'RcModal' },
} as const
export type RuleId = keyof typeof RULES
export type Counts = Record<string, Partial<Record<RuleId, number>>>

/** The opening tags of a template, attributes read with quotes respected. */
export function openingTags(template: string): Tag[] {
  const src = template.replace(/<!--[\s\S]*?-->/g, '')
  const tags: Tag[] = []
  const open = /<([A-Za-z][\w-]*)/g
  let m: RegExpExecArray | null
  while ((m = open.exec(src))) {
    let i = open.lastIndex, quote: string | null = null
    for (; i < src.length; i++) {
      const c = src[i]!
      if (quote) { if (c === quote) quote = null } else if (c === '"' || c === "'") quote = c; else if (c === '>') break
    }
    tags.push({ name: m[1]!, attrs: src.slice(open.lastIndex, i) })
    open.lastIndex = i
  }
  return tags
}

// The common components themselves are where the hand-written markup belongs (the rest of components/ui is counted).
const COMMON = /components\/ui\/(Rc\w+|RacingSwitch|PaginationControls|BaseButton|BaseInput|FormError)\.vue$/
const OUT_OF_SCOPE = /(^|\/)(admin|dev|coach|concept)(\/|-|\.vue$)|(^|\/)(dev-|admin-|test-)|ChatterboxVoiceLabPanel\.vue$/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.vue')) out.push(p)
  }
  return out
}

/** Count of hand-written controls per pilot file (template part only), files with none left out. */
export function countControls(appDir: string): Counts {
  const counts: Counts = {}
  for (const file of walk(appDir)) {
    const rel = relative(appDir, file).split(sep).join('/')
    if (OUT_OF_SCOPE.test(rel) || COMMON.test(rel)) continue
    const tags = openingTags(readFileSync(file, 'utf8').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''))
    for (const [id, rule] of Object.entries(RULES) as [RuleId, (typeof RULES)[RuleId]][]) {
      const n = tags.filter(t => rule.test(t)).length
      if (n) (counts[rel] ??= {})[id] = n
    }
  }
  return counts
}

/** Baseline entries above what the files have now: the baseline must come down with them, or the controls removed
 * could come back unnoticed (review 21/12). */
export function staleBaseline(current: Counts, baseline: Counts): string[] {
  const stale: string[] = []
  for (const [file, rules] of Object.entries(baseline)) {
    for (const [id, allowed] of Object.entries(rules) as [RuleId, number][]) {
      const n = current[file]?.[id] ?? 0
      if (n < allowed) stale.push(`${file}: ${id} ${allowed} -> ${n}, abbassa scripts/design-system-baseline.json`)
    }
  }
  return stale
}

/** The files and rules where the count went above the baseline, with the component to use instead. */
export function overBaseline(current: Counts, baseline: Counts): string[] {
  const problems: string[] = []
  for (const [file, rules] of Object.entries(current)) {
    for (const [id, n] of Object.entries(rules) as [RuleId, number][]) {
      const allowed = baseline[file]?.[id] ?? 0
      if (n > allowed) problems.push(`${file}: ${n} ${id} scritti a mano (prima ${allowed}) - usa ${RULES[id].use}`)
    }
  }
  return problems
}
