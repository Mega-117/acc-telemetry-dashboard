// Review 21/12: the pure parts of run_visual.mjs, tested in tests/architecture/harnessScripts.test.ts.
import { realpathSync } from 'node:fs'

/** Files before the first option; the option and everything after it belong to Playwright. */
export function splitArguments(argv) {
  const first = argv.findIndex(a => a.startsWith('-'))
  if (first < 0) return { changed: argv, playwright: [] }
  // a bare '--' only separates the files from Playwright's arguments
  return { changed: argv.slice(0, first), playwright: argv.slice(argv[first] === '--' ? first + 1 : first) }
}

/** The checkout folder of the process listening on 3600 (Windows), or null when it cannot be told. */
export function checkoutOf(commandLine) {
  const m = String(commandLine || '').match(/([A-Za-z]:[^"]*?)[\\/]node_modules[\\/]/)
  if (!m) return null
  try { return realpathSync(m[1]).toLowerCase() } catch { return null }
}

