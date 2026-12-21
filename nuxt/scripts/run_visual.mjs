#!/usr/bin/env node
// Owner 21/12 (harness): the Storybook photo + accessibility check, ready for the quick check and the gate.
//   node scripts/run_visual.mjs                     every story (full gate)
//   node scripts/run_visual.mjs nuxt/app/x.vue ...  only the stories those files can change (quick check)
// A Storybook already running on 3600 from this checkout is reused (no 1-minute start); the Suite's Nuxt dev can stay
// open (NUXT_IGNORE_LOCK).
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const NUXT = join(dirname(fileURLToPath(import.meta.url)), '..')
const changed = process.argv.slice(2)
let running = false
try { running = (await fetch('http://localhost:3600/_storybook/index.json', { signal: AbortSignal.timeout(2000) })).ok } catch {}
const env = { ...process.env, NUXT_IGNORE_LOCK: '1', ...(running ? { RACERCORE_REUSE_STORYBOOK: '1' } : {}),
  ...(changed.length ? { RACERCORE_VISUAL_CHANGED: changed.join('\n') } : {}) }
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const r = spawnSync(npx, ['playwright', 'test', '--config', 'playwright.visual.config.ts', '--reporter=dot'], { cwd: NUXT, env, stdio: 'inherit', shell: process.platform === 'win32' })
process.exit(r.status ?? 1)
