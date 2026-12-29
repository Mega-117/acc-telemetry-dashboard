// Review 21/12 (Astra + Opus, rules checked by Sol): the quick check and the catalog photos never pass without checking.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain .mjs script, no types
import { checkoutOf, splitArguments } from '../../scripts/visualArgs.mjs'
// @ts-expect-error plain .mjs script, no types
import { testsNaming } from '../../scripts/testsNaming.mjs'
// @ts-expect-error plain .mjs script, no types
import { CHECK_DIR, KNIP_READS, shareWithKnip } from '../../scripts/checkBuildDir.mjs'
// @ts-expect-error plain .mjs script, no types
import { runPhases, runPool } from '../../scripts/runPool.mjs'

const NUXT = join(__dirname, '..', '..')

describe('catalog photos (run_visual)', () => {
  it('options go to Playwright, never read as changed files', () => {
    expect(splitArguments(['--update-snapshots'])).toEqual({ changed: [], playwright: ['--update-snapshots'] })
    expect(splitArguments(['nuxt/app/A.vue', '--', '--grep', 'two words', '--update-snapshots']))
      .toEqual({ changed: ['nuxt/app/A.vue'], playwright: ['--grep', 'two words', '--update-snapshots'] })
    expect(splitArguments(['nuxt/app/A B.vue'])).toEqual({ changed: ['nuxt/app/A B.vue'], playwright: [] })
  })
  // Windows only: the command line has a Windows path, which no folder of the Linux runner can match (23/12, CI red)
  it.runIf(process.platform === 'win32')('a Storybook is recognised as this checkout from the folder its process runs from', () => {
    const mine = `"node"   "${NUXT}\\node_modules\\.bin\\\\..\\@nuxt\\cli\\bin\\nuxi.mjs" dev --host localhost --port 3600`
    expect(checkoutOf(mine)).toBe(realpathSync(NUXT).toLowerCase())
  })
  it('a Storybook that cannot be told is never taken for this checkout', () => {
    expect(checkoutOf('"node" "C:\\elsewhere\\nuxt\\node_modules\\nuxi.mjs" dev')).toBeNull() // folder that does not exist
    expect(checkoutOf('')).toBeNull()
  })
})

describe('quick check (precommit_fast)', () => {
  it.each([false, true])('reports failures before draining the pool and skips expensive work unless diagnostic=%s', async (diagnostic) => {
    const events: string[] = []
    const result = await runPhases([['prep'], ['guard', 'peer'], ['types'], ['photos']], 2, async (name: string) => {
      if (name === 'peer') await new Promise(resolve => setTimeout(resolve, 5))
      events.push(name)
      return { name, code: name === 'guard' ? null : 0 }
    }, diagnostic, () => events.push('error'))
    expect(events).toEqual(['prep', 'guard', 'error', 'peer', ...diagnostic ? ['types', 'photos'] : []])
    expect(result.skipped).toEqual(diagnostic ? [] : ['types', 'photos'])
    expect(result.results.some((r: { code: number }) => r.code !== 0)).toBe(true)
  })

  it('runs each phase once on success, also with no cheap checks', async () => {
    const { results, skipped } = await runPhases([['prep'], [], ['types'], ['photos']], 1, async (name: string) => ({ name, code: 0 }), false, () => {})
    expect(results.map((r: { name: string }) => r.name)).toEqual(['prep', 'types', 'photos'])
    expect(skipped).toEqual([])
  })

  const src = readFileSync(join(NUXT, 'scripts', 'precommit_fast.mjs'), 'utf8')
  it('a change that only deletes files is still checked (the exit looks at every changed file)', () => {
    expect(src).toMatch(/'--no-renames', '--diff-filter=ACMRD'/)
    expect(src).toMatch(/if \(!changed\.length\) process\.exit\(0\)/)
    expect(src).not.toMatch(/filter\(f => f\.startsWith\('nuxt\/'\) && existsSync/)
  })
  // PIP-828 (29/12): on 28/12 the quick check passed and the full plan stopped at its first check, the one missing here
  it('runs the structure contracts of the full plan, with the very same command', () => {
    const plan = JSON.parse(readFileSync(join(NUXT, '..', 'ci-checks.json'), 'utf8'))
    const [program, ...args] = plan.groups.frontend.find((check: { id: string }) => check.id === 'pipeline').argv
    const command = `'${program}', [${args.map((arg: string) => `'${arg}'`).join(', ')}]]`
    const line = src.split('\n').find(text => text.includes(command))
    expect(line?.trimStart().startsWith('[')).toBe(true) // an entry of the list of guards, not a comment about it
    expect(src).toMatch(/guards\.filter\(\(\[name\]\) => name !== PREPARE\)/) // every guard but the preparation runs, this one too
  })
  it('file names reach eslint, vitest and vue-tsc without a shell; the photos are chosen by run_visual alone', () => {
    expect(src).toMatch(/shell: process\.platform === 'win32' && cmd === npm/)
    expect(src).not.toMatch(/\bnpx\b.*eslint|npx\.cmd/)
    expect(src).toMatch(/\[PHOTOS, process\.execPath, \[join\(NUXT, 'scripts', 'run_visual\.mjs'\), \.\.\.changed\]\]/)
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

// Owner 21/12: the checks run side by side and in their own folder - `nuxi prepare` empties the folder it writes, and in
// `.nuxt` it left the open Suite with an empty window
describe('checks beside an open Nuxt dev', () => {
  it('the pool runs every job, never more than the limit together, and keeps the order', async () => {
    let running = 0
    let most = 0
    const out = await runPool([30, 5, 20, 1, 10], 2, async (ms: number) => {
      most = Math.max(most, ++running)
      await new Promise(r => setTimeout(r, ms))
      running--
      return ms
    })
    expect(out).toEqual([30, 5, 20, 1, 10])
    expect(most).toBe(2)
    expect(await runPool([], 4, async () => 1)).toEqual([])
  })
  it('what Knip reads is copied into .nuxt only where it differs, and nothing there is deleted', () => {
    const root = mkdtempSync(join(tmpdir(), 'check-dir-'))
    try {
      for (const dir of [CHECK_DIR, '.nuxt']) mkdirSync(join(root, dir, 'types'), { recursive: true })
      mkdirSync(join(root, '.nuxt', 'dist'))
      writeFileSync(join(root, '.nuxt', 'dist', 'entry.js'), 'dev')
      for (const f of KNIP_READS) writeFileSync(join(root, CHECK_DIR, f), `new ${f}`)
      writeFileSync(join(root, '.nuxt', KNIP_READS[0]), `new ${KNIP_READS[0]}`)
      expect(shareWithKnip(root)).toEqual(KNIP_READS.slice(1))
      expect(shareWithKnip(root)).toEqual([])
      expect(readFileSync(join(root, '.nuxt', 'dist', 'entry.js'), 'utf8')).toBe('dev')
    }
    finally { rmSync(root, { recursive: true, force: true }) }
  })
  it('no check prepares or type-checks in the folder of Nuxt dev, and Storybook has its own', () => {
    const read = (...p: string[]) => readFileSync(join(NUXT, ...p), 'utf8')
    expect(CHECK_DIR).not.toBe('.nuxt')
    expect(read('scripts', 'checkBuildDir.mjs')).toMatch(/ACC_NUXT_BUILD_DIR: CHECK_DIR/)
    for (const f of ['precommit_fast.mjs', 'check_auto_imports.mjs', 'typecheck.mjs']) expect(read('scripts', f), f).not.toMatch(/\.nuxt\/|'prepare'/)
    expect(JSON.parse(read('package.json')).scripts.typecheck).toBe('node scripts/typecheck.mjs')
    expect(read('tsconfig.check.json').replaceAll(`./${CHECK_DIR}/`, './.nuxt/').match(/"path": "[^"]+"/g)).toEqual(read('tsconfig.json').match(/"path": "[^"]+"/g))
    expect(read('nuxt.config.ts')).toMatch(/storybook \? '\.nuxt-storybook' : ''/)
    expect(read('nuxt.config.ts')).toMatch(/storybook \? \{ cacheDir: 'node_modules\/\.cache\/vite-storybook' \}/)
  })
  it('the types are prepared before the checks that read them, and the photos run last and alone', () => {
    const src = readFileSync(join(NUXT, 'scripts', 'precommit_fast.mjs'), 'utf8')
    const order = ['=== PREPARE),', '!== PREPARE),', '!== PHOTOS),', '=== PHOTOS),', 'await runPhases(phases, workers, run'].map(s => src.indexOf(s))
    expect(order.every((at, i) => at > (order[i - 1] ?? 0))).toBe(true)
  })
})
