#!/usr/bin/env node
// Owner 21/12 (harness): the Storybook photo + accessibility check, ready for the quick check and the gate.
//   node scripts/run_visual.mjs                                  every story (full gate)
//   node scripts/run_visual.mjs nuxt/app/x.vue ...               only the stories those files can change (quick check)
//   node scripts/run_visual.mjs [files] --update-snapshots ...   from the first argument starting with '-' on, the
//                                                                arguments go to Playwright (never read as files)
// Review 21/12 (Astra + Opus, rules checked by Sol): the stories to photograph are chosen by affectedStoryFiles only
// (none touched: Storybook is not even started); a file deleted under app/ or stories/ checks the whole catalog; a
// Storybook already listening on 3600 is reused only when its process runs from this checkout (its command line holds
// the checkout's node_modules), otherwise the check stops with an error - never a green from another checkout.
// The Suite's Nuxt dev can stay open (NUXT_IGNORE_LOCK). Playwright runs through node, without a shell (spaces).
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkoutOf, splitArguments } from './visualArgs.mjs'

const NUXT = join(dirname(fileURLToPath(import.meta.url)), '..')

function listenerCommandLine() {
  try {
    return execFileSync('powershell', ['-NoProfile', '-Command',
      '$c = Get-NetTCPConnection -LocalPort 3600 -State Listen -ErrorAction Stop | Select-Object -First 1; '
      + '(Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)").CommandLine'], { encoding: 'utf8', timeout: 15000 })
  } catch { return '' }
}

async function main() {
  const { changed, playwright } = splitArguments(process.argv.slice(2))
  let env = { ...process.env, NUXT_IGNORE_LOCK: '1' }
  if (changed.length) {
    const fromNuxt = changed.map(f => f.replaceAll('\\', '/').replace(/^nuxt\//, ''))
    const deleted = fromNuxt.some(f => /^(app|stories)\//.test(f) && !existsSync(join(NUXT, f)))
    if (!deleted) {
      const { affectedStoryFiles } = await import('../visual/affectedStories.ts')
      const only = affectedStoryFiles(NUXT, fromNuxt)
      if (only && only.length === 0) {
        process.stdout.write('FOTO DEL CATALOGO: nessuna storia toccata dai file cambiati\n')
        return 0
      }
      env.RACERCORE_VISUAL_CHANGED = changed.join('\n')
    }
  }
  let running = false
  try { running = (await fetch('http://localhost:3600/_storybook/index.json', { signal: AbortSignal.timeout(2000) })).ok } catch {}
  if (running) {
    const theirs = checkoutOf(listenerCommandLine())
    if (theirs !== realpathSync(NUXT).toLowerCase()) {
      process.stderr.write(`FOTO DEL CATALOGO: sulla porta 3600 c'è uno Storybook di un altro checkout (${theirs ?? 'sconosciuto'}): chiudilo e rilancia.\n`)
      return 1
    }
    env = { ...env, RACERCORE_REUSE_STORYBOOK: '1' }
  }
  const cli = join(NUXT, 'node_modules', 'playwright', 'cli.js')
  const r = spawnSync(process.execPath, [cli, 'test', '--config', 'playwright.visual.config.ts', '--reporter=dot', ...playwright],
    { cwd: NUXT, env, stdio: 'inherit' })
  return r.status ?? 1
}

process.exit(await main())
