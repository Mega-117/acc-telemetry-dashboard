import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs check scripts, no type declarations
import { compileOne, scssBlocks } from '../../scripts/check_styles.mjs'
// @ts-expect-error plain .mjs check scripts, no type declarations
import { autoImportProblems, checkPreparation } from '../../scripts/check_auto_imports.mjs'

const file = path.resolve(__dirname, '../../app/components/Fake.vue')

describe('check_styles: what only the dev server used to show', () => {
  it('fails on a :deep() selector with a suffix (LapChoiceDialog, 31/10)', () => {
    const problems = compileOne('.dialog :deep(.btn) { color: red; &--ghost { color: blue; } }', file, 29)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatch(/Fake\.vue:30 {2}error .*can't have a suffix/)
  })

  it('fails on deprecated global functions (map-get, lighten)', () => {
    const problems = compileOne('$m: (a: red); .x { color: map-get($m, a); background: lighten(#333, 10%); }', file)
    expect(problems.join('\n')).toMatch(/deprecation \[global-builtin\]/)
    expect(problems.join('\n')).toMatch(/deprecation \[color-functions\]/)
  })

  it('passes the module forms and resolves the ~/ and @/ aliases', () => {
    const code = "@use 'sass:map'; @use 'sass:color'; @use '~/assets/scss/variables' as *; @use '@/assets/scss/variables' as v;\n$m: (a: red); .x { color: map.get($m, a); background: color.adjust(#333, $lightness: 10%); }"
    expect(compileOne(code, file)).toEqual([])
  })

  it('fails like Vite on a bare @use that only resolves next to the file', () => {
    expect(compileOne("@use 'variables' as *; .x { color: red; }", file).join(' ')).toMatch(/error .*Can't find stylesheet/)
  })

  it('finds only the scss style blocks of a component, with their first line', () => {
    const blocks = scssBlocks('<template>\n<div/>\n</template>\n<style>\n.a{}\n</style>\n<style scoped lang="scss">\n.b { .c {} }\n</style>')
    expect(blocks).toEqual([{ code: '\n.b { .c {} }\n', line: 7 }])
  })
})

describe('check_auto_imports', () => {
  it('stops the CI typecheck on a duplicate reported by the shared prepare', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'ci-auto-import-'))
    try {
      for (const script of ['typecheck.mjs', 'check_auto_imports.mjs']) {
        copyFileSync(path.resolve(__dirname, '../../scripts', script), path.join(root, script))
      }
      writeFileSync(path.join(root, 'checkBuildDir.mjs'),
        "export const prepareCheckDir = () => ({ status: 0, output: 'WARN Duplicated imports: fixture' })")
      const result = spawnSync(process.execPath, [path.join(root, 'typecheck.mjs'), '--check-auto-imports'],
        { encoding: 'utf8', timeout: 5000 })
      expect(result.error).toBeUndefined()
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('check_auto_imports: 1 auto-import problem(s)')
      expect(result.stderr).toContain('Duplicated imports: fixture')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects failed, missing and truncated preparation before the type check', () => {
    for (const status of [1, null, 'SIGTERM']) {
      expect(() => checkPreparation({ status, output: 'types' })).toThrow(/prepare/)
    }
    expect(() => checkPreparation({ status: 0, output: 'types', error: new Error('truncated') })).toThrow(/truncated/)
    expect(() => checkPreparation({ status: 0 })).toThrow()
    for (const warning of ['WARN Duplicated imports "A"', 'WARN failed to resolve module']) {
      expect(() => checkPreparation({ status: 0, output: warning })).toThrow(/auto-import/)
    }
    expect(() => checkPreparation({ status: 0, output: 'Types generated' })).not.toThrow()
  })
  it('reports duplicated and unresolved auto-imports from the prepare output', () => {
    const output = [
      '\u001b[33m[11:20:27]  WARN  [unimport] failed to resolve "app/utils/~/utils/x", skip scanning\u001b[39m',
      '[11:20:27]  WARN  Duplicated imports "localDay", the one from "a.ts" has been ignored and "b.ts" is used',
      'ℹ Types generated in .nuxt',
    ].join('\n')
    expect(autoImportProblems(output)).toEqual([
      '[unimport] failed to resolve "app/utils/~/utils/x", skip scanning',
      'Duplicated imports "localDay", the one from "a.ts" has been ignored and "b.ts" is used',
    ])
    expect(autoImportProblems('ℹ Types generated in .nuxt')).toEqual([])
  })
})
