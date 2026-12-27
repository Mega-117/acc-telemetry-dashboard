// Runs "nuxi prepare" (the same auto-import scan the dev server does) and fails on the warnings that
// otherwise only scroll by in the dev terminal: two exports with the same name in the auto-imported
// folders ("Duplicated imports") and re-exports the scan cannot follow ("failed to resolve").
// Usage: node scripts/check_auto_imports.mjs
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareCheckDir } from './checkBuildDir.mjs'

const nuxtRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The auto-import warnings in a "nuxi prepare" output, one line each. */
export function autoImportProblems(output) {
  // eslint-disable-next-line no-control-regex -- strip terminal colours
  const plain = output.replace(/\u001b\[[0-9;]*m/g, '')
  return plain.split(/\r?\n/)
    .filter(line => /Duplicated imports|failed to resolve/i.test(line))
    .map(line => line.replace(/^.*?WARN\s*/, '').trim())
}

export function checkPreparation({ status, output, error }) {
  if (error) throw error
  if (status !== 0 || typeof output !== 'string') {
    throw new Error(`check_auto_imports: nuxi prepare failed (exit ${status})\n${String(output).slice(-4000)}`)
  }
  const problems = [...new Set(autoImportProblems(output))]
  if (problems.length) {
    throw new Error(`check_auto_imports: ${problems.length} auto-import problem(s)\n${problems.join('\n')}`)
  }
}

function main() {
  checkPreparation(prepareCheckDir(nuxtRoot))
  console.log('check_auto_imports: OK (no duplicated or unresolved auto-imports)')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
