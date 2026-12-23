// PIP-805: the quality ratchet keeps old problems listed and blocks new ones; it never absorbs growth.
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ESM script without types
import { agreedReading, compareCounts, lintStyles, nextBaseline, normalizePath } from '../../scripts/quality_ratchet.mjs'

describe('quality ratchet', () => {
  it('a worsening counts only from two identical readings (gate 21/12: .nuxt rewritten under Knip)', () => {
    const inflated = { 'page.vue': 1, 'real.vue': 1 }, normal = { 'real.vue': 1 }
    expect(agreedReading([inflated, normal])).toBeNull()                     // a third reading is needed
    expect(agreedReading([inflated, normal, { 'real.vue': 1 }])).toEqual(normal)
    expect(agreedReading([inflated, { 'real.vue': 1, 'page.vue': 1 }])).toEqual(inflated)   // a real new file stays red
    expect(agreedReading([inflated, normal, {}])).toBeNull()                  // all different: no conclusion
  })

  it('flags a file that gets worse and a new file with problems, and lists improvements', () => {
    const { worse, better } = compareCounts({ 'a.vue': 3, 'b.vue': 2 }, { 'a.vue': 4, 'b.vue': 1, 'c.vue': 1 })
    expect(worse.map((w: { file: string }) => w.file).sort()).toEqual(['a.vue', 'c.vue'])
    expect(better).toEqual([{ file: 'b.vue', before: 2, now: 1 }])
  })

  it('a file that improves while another gets worse still fails', () => {
    expect(compareCounts({ 'a.vue': 5, 'b.vue': 1 }, { 'a.vue': 0, 'b.vue': 2 }).worse).toHaveLength(1)
  })

  it('an unreadable file keeps its baseline, is not counted as fixed and fails the check', () => {
    const { better, worse } = compareCounts({ 'a.vue': 20 }, {}, ['a.vue'])
    expect(better).toEqual([])
    expect(worse).toEqual([{ file: 'a.vue', before: 20, now: 'illeggibile' }])
    expect(() => nextBaseline({ 'a.vue': 20 }, {}, ['a.vue'])).toThrow(/illeggibili/)
  })

  it('an unreadable file the baseline does not know fails: it was never checked', () => {
    expect(compareCounts({}, {}, ['main.scss']).worse).toEqual([{ file: 'main.scss', before: 0, now: 'illeggibile' }])
    expect(() => nextBaseline({}, {}, ['main.scss'])).toThrow(/illeggibili/)
  })

  it('the real Stylelint config reads SCSS and counts literals, also in rgba() and border/background', async () => {
    const { default: stylelint } = await import('stylelint')
    const configFile = fileURLToPath(new URL('../../stylelint.tokens.config.cjs', import.meta.url))
    const count = async (code: string, codeFilename: string) => (await stylelint.lint({ code, codeFilename, configFile }))
      .results[0]!.warnings.filter(w => w.rule === 'scale-unlimited/declaration-strict-value').length
    expect(await count('$x: 1;\n.a { color: rgba(1,2,3,.5); .b { color: $brand; } }', 'x.scss')).toBe(1)
    expect(await count('.a { border: 1px solid #fff; color: var(--c); background: rgba(var(--c-rgb), .4); }', 'x.scss')).toBe(1)
  })

  it('the baseline update records improvements and drops fixed files', () => {
    expect(nextBaseline({ 'a.vue': 3, 'b.vue': 2 }, { 'a.vue': 1 })).toEqual({ 'a.vue': 1 })
  })

  it('the baseline update refuses growth, even if the total stays the same', () => {
    expect(() => nextBaseline({ 'a.vue': 3, 'b.vue': 2 }, { 'a.vue': 4, 'b.vue': 1 })).toThrow(/peggiorati/)
    expect(() => nextBaseline({ 'a.vue': 1 }, { 'a.vue': 1, 'new.vue': 1 })).toThrow(/nuovi/)
  })

  it('a fixed file cannot pay for a new problem elsewhere; a rename needs an explicit accept', () => {
    expect(() => nextBaseline({ 'a.ts': 1 }, { 'b.ts': 1 })).toThrow(/percorsi nuovi/)
    expect(nextBaseline({ 'old.vue': 2 }, { 'new.vue': 2 }, [], true)).toEqual({ 'new.vue': 2 })
  })

  it('paths are compared with forward slashes on every system', () => {
    expect(normalizePath('app\\components\\A.vue')).toBe('app/components/A.vue')
    expect(normalizePath('./app/x.ts')).toBe('app/x.ts')
  })
})

describe('quality ratchet as a command', () => {
  it('really runs when launched as a script (Codex/Fable 17/12: through a junction it exited 0 silently)', async () => {
    const { spawnSync } = await import('node:child_process')
    const script = fileURLToPath(new URL('../../scripts/quality_ratchet.mjs', import.meta.url))
    const out = spawnSync(process.execPath, [script, 'nessun-controllo'], { encoding: 'utf8' })
    expect(out.status).toBe(2)
    expect(out.stderr).toContain('uso: quality_ratchet.mjs')
  })
  it('counts the same hand-written colors with Windows and Linux line endings (23/12: red only on GitHub)', async () => {
    const { default: stylelint } = await import('stylelint')
    const file = '<style scoped lang="scss">\n.a {\n  color: #fff;\n  background:\n    // note\n    linear-gradient(to right, transparent 85%, rgba(1, 2, 3, 0.9) 100%),\n\n    // note\n    linear-gradient(to top, transparent 0%, rgba(1, 2, 3, 0.7) 80%);\n}\n</style>\n'
    const count = async (text: string) => (await lintStyles(stylelint, 'app/components/Fixture.vue', text)).warnings.length
    expect(await count(file)).toBe(2)
    expect(await count(file.replaceAll('\n', '\r\n'))).toBe(2)
  })
})
