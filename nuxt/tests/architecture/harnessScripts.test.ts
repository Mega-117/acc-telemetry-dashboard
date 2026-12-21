// Review 21/12 (Astra + Opus, rules checked by Sol): the quick check and the catalog photos never pass without checking.
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script, no types
import { checkoutOf, splitArguments } from '../../scripts/visualArgs.mjs'
// @ts-expect-error plain .mjs script, no types
import { testsNaming } from '../../scripts/testsNaming.mjs'

const NUXT = join(__dirname, '..', '..')

describe('catalog photos (run_visual)', () => {
  it('options go to Playwright, never read as changed files', () => {
    expect(splitArguments(['--update-snapshots'])).toEqual({ changed: [], playwright: ['--update-snapshots'] })
    expect(splitArguments(['nuxt/app/A.vue', '--', '--grep', 'two words', '--update-snapshots']))
      .toEqual({ changed: ['nuxt/app/A.vue'], playwright: ['--grep', 'two words', '--update-snapshots'] })
    expect(splitArguments(['nuxt/app/A B.vue'])).toEqual({ changed: ['nuxt/app/A B.vue'], playwright: [] })
  })
  it('a Storybook is recognised as this checkout only from the folder its process runs from', () => {
    const mine = `"node"   "${NUXT}\\node_modules\\.bin\\\\..\\@nuxt\\cli\\bin\\nuxi.mjs" dev --host localhost --port 3600`
    expect(checkoutOf(mine)).toBe(realpathSync(NUXT).toLowerCase())
    expect(checkoutOf('"node" "C:\\elsewhere\\nuxt\\node_modules\\nuxi.mjs" dev')).toBeNull() // folder that does not exist
    expect(checkoutOf('')).toBeNull()
  })
})

describe('quick check (precommit_fast)', () => {
  const src = readFileSync(join(NUXT, 'scripts', 'precommit_fast.mjs'), 'utf8')
  it('a change that only deletes files is still checked (the exit looks at every changed file)', () => {
    expect(src).toMatch(/'--no-renames', '--diff-filter=ACMRD'/)
    expect(src).toMatch(/if \(!changed\.length\) process\.exit\(0\)/)
    expect(src).not.toMatch(/filter\(f => f\.startsWith\('nuxt\/'\) && existsSync/)
  })
  it('file names reach eslint, vitest and vue-tsc without a shell; the photos are chosen by run_visual alone', () => {
    expect(src).toMatch(/shell: process\.platform === 'win32' && cmd === npm/)
    expect(src).not.toMatch(/\bnpx\b.*eslint|npx\.cmd/)
    expect(src).toMatch(/\['foto e accessibilità del catalogo', process\.execPath, \[join\(NUXT, 'scripts', 'run_visual\.mjs'\), \.\.\.changed\]\]/)
  })
})

// review 21/12 evening (Astra): a file read by path has no import edge - its tests are found by the path they name
describe('tests that name a changed file', () => {
  it('the mail action page script, deleted or not, runs its own test', () => {
    expect(testsNaming(NUXT, ['public/azione/azione.js'])).toContain('tests/config/accountActionPage.test.ts')
    expect(testsNaming(NUXT, [['public', 'never', 'there.js'].join('/')])).not.toContain('tests/config/accountActionPage.test.ts')
  })
  // review 21/12 evening (Fable): a test that reads a component as text has no import edge either, and spells its path
  // its own way ('../../app/...', join('app', ...)): the file name is enough. Tests that read whole folders always run.
  it('a test that reads a component as text runs when the component changes; one that reads folders always', () => {
    const tests = testsNaming(NUXT, ['app/components/pages/PanoramicaPage.vue'])
    expect(tests).toContain('tests/components/overviewSideColumnLayout.test.ts')
    expect(tests).toContain('tests/architecture/composableImports.test.ts')
    expect(tests.length).toBeLessThan(40)
  })
  it('the quick check adds them to the related tests', () => {
    expect(readFileSync(join(NUXT, 'scripts', 'precommit_fast.mjs'), 'utf8')).toMatch(/testsNaming\(NUXT/)
  })
})
