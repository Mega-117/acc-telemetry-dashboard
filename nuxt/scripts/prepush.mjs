// Input is the list of ref updates on stdin from Git, including earlier
// local commits. This is early feedback. CI still checks the entire suite.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { testsNaming } from './testsNaming.mjs'

const file = fileURLToPath(import.meta.url)
const nuxt = dirname(dirname(file))
const root = dirname(nuxt)
const zero = /^0+$/
const oid = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const full = ['run', '--reporter=dot']

export function planPush(input, git, folder = nuxt) {
  const bases = new Set()
  for (const line of input.split(/\r?\n/).filter(Boolean)) {
    const [, local, ref, remote] = line.split(' ')
    if (!oid.test(local) || !oid.test(remote)) throw new Error('Invalid Git ref update')
    if (zero.test(local) || !/^refs\/heads\/(develop|main|test-claude)$/.test(ref)) continue
    if (git('rev-parse', 'HEAD').trim() !== local)
      throw new Error('Check out the commit being pushed before testing it')
    bases.add(remote)
  }
  if (!bases.size) return []
  if (git('status', '--porcelain', '--untracked-files=normal').trim())
    throw new Error('Run the push checks from a clean frontend checkout')
  const paths = new Set()
  for (const base of bases) {
    if (zero.test(base)) return full
    const names = git('diff', '--no-renames', '--name-only', '-z', base, 'HEAD', '--')
    for (const path of names.split('\0').filter(Boolean)) {
      if (/^(?:\.github\/workflows\/|\.(?:node|python)-version$|ci-checks\.json$|scripts\/ci_checks\.py$)/.test(path)) {
        paths.add('tests/config/ciPublicationContract.test.ts')
        continue
      }
      // The import graph inside nuxt cannot account for external files read from disk.
      if (!path.startsWith('nuxt/')) return full
      const rel = path.slice(5)
      if (!/^(app|tests|public|scripts)\//.test(rel) || !existsSync(join(folder, rel))) return full
      paths.add(rel)
    }
  }
  if (!paths.size) return []
  const related = [...new Set([...paths, ...testsNaming(folder, [...paths])])]
  if (related.join(' ').length > 16000 || related.some(name => name.includes(','))) return full
  return ['related', '--run', '--reporter=dot', ...related]
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(file)) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const plan = planPush(readFileSync(0, 'utf8'), git)
  if (plan.length) {
    const result = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', ...plan], {
      cwd: nuxt, stdio: 'inherit',
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  }
}
