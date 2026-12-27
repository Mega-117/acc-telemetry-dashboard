// Owner 21/12 (checks that never disturb the open app): `nuxi prepare` empties the build folder it writes. In `.nuxt`
// that broke the Nuxt dev beside it - the Suite then opened an empty page and did not even start the logger. The
// checks prepare their own folder; Nuxt dev is the only one that empties `.nuxt`.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const CHECK_DIR = '.nuxt-check'
/** The only files Knip reads, always from `.nuxt` (its path is fixed in Knip's Nuxt plugin). */
export const KNIP_READS = ['imports.d.ts', 'components.d.ts', 'types/nitro-routes.d.ts', 'types/nitro-imports.d.ts']

/** Copies what Knip reads into `.nuxt`, only where it differs: nothing there is deleted. Returns the files written. */
export function shareWithKnip(root) {
  return KNIP_READS.filter((file) => {
    const target = join(root, '.nuxt', file)
    const text = readFileSync(join(root, CHECK_DIR, file), 'utf8')
    if (existsSync(target) && readFileSync(target, 'utf8') === text) return false
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text)
    return true
  })
}

/** `nuxi prepare` in the checks' folder: { status, output }. */
export function prepareCheckDir(root) {
  // The package exports no subpaths: the file the "nuxi" bin points to.
  const nuxi = join(root, 'node_modules', '@nuxt', 'cli', 'bin', 'nuxi.mjs')
  const run = spawnSync(process.execPath, [nuxi, 'prepare'], { cwd: root, encoding: 'utf8', timeout: 180_000, env: { ...process.env, CI: '1', ACC_NUXT_BUILD_DIR: CHECK_DIR } })
  if (run.error) throw run.error
  if (run.status === 0) shareWithKnip(root)
  return { status: run.status ?? run.signal ?? 1, output: `${run.stdout ?? ''}\n${run.stderr ?? ''}` }
}
