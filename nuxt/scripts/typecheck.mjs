// The whole type check (app, server, shared, node), as `nuxi typecheck` does, on the types of the checks' own folder
// (checkBuildDir.mjs): it can run while Nuxt dev is open.
//   npm run typecheck
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareCheckDir } from './checkBuildDir.mjs'
import { checkPreparation } from './check_auto_imports.mjs'

const NUXT = join(dirname(fileURLToPath(import.meta.url)), '..')
const prepared = prepareCheckDir(NUXT)
const { status, output } = prepared
// CI consumes the warnings of this exact generation. No cross-run cache.
if (process.argv.includes('--check-auto-imports')) {
  checkPreparation(prepared)
  console.log('check_auto_imports: OK (same nuxi prepare as vue-tsc)')
}
if (status !== 0) {
  process.stderr.write(`typecheck: nuxi prepare non riuscito (${status})\n${output.slice(-4000)}\n`)
  process.exit(1)
}
const r = spawnSync(process.execPath, [join(NUXT, 'node_modules', 'vue-tsc', 'bin', 'vue-tsc.js'), '-b', '--noEmit', 'tsconfig.check.json'], { cwd: NUXT, stdio: 'inherit' })
process.exit(r.status ?? 1)
