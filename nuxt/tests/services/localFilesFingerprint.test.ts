import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localFilesFingerprint } from '~/services/telemetry/localFilesFingerprint'

describe('localFilesFingerprint (owner 03/12: Dati re-read every session every 10 s)', () => {
  const a = { name: 'session_a.json', mtime: 1000, size: 50 }
  const b = { name: 'session_b.json', mtime: 2000, size: 70 }

  it('is the same for the same files in any order', () => {
    expect(localFilesFingerprint([a, b])).toBe(localFilesFingerprint([b, a]))
  })

  it('changes when the logger rewrites a session (new lap: time and size) or a session appears', () => {
    const base = localFilesFingerprint([a, b])
    expect(localFilesFingerprint([a, { ...b, mtime: 2500 }])).not.toBe(base)
    expect(localFilesFingerprint([a, { ...b, size: 90 }])).not.toBe(base)
    expect(localFilesFingerprint([a, b, { name: 'session_c.json', mtime: 3000, size: 10 }])).not.toBe(base)
  })

  it('is null when the list cannot be trusted, so the page reloads as before', () => {
    expect(localFilesFingerprint(null)).toBeNull()
    expect(localFilesFingerprint([{ name: 'x.json', mtime: Number.NaN, size: 1 }])).toBeNull()
    expect(localFilesFingerprint([{ name: 1, mtime: 1, size: 1 }])).toBeNull()
  })

  it('the Dati page uses it before reloading the local sessions', () => {
    const page = readFileSync(resolve(__dirname, '../../app/pages/dati.vue'), 'utf8')
    const refresh = page.slice(page.indexOf('async function refreshLocal'))
    expect(refresh.indexOf('localFilesFingerprint(')).toBeGreaterThan(0)
    expect(refresh.indexOf('localFilesFingerprint(')).toBeLessThan(refresh.indexOf('loader.loadFromLocalFiles('))
    expect(refresh).toContain('print === lastLocalPrint && skippedPolls < FULL_RELOAD_EVERY_POLLS - 1')
  })

  it('Codex 03/12: a full reload at least once a minute, and the fingerprint counts as seen only after its reload applied', () => {
    const page = readFileSync(resolve(__dirname, '../../app/pages/dati.vue'), 'utf8')
    expect(page).toContain('const FULL_RELOAD_EVERY_POLLS = 6')
    const refresh = page.slice(page.indexOf('async function refreshLocal'), page.indexOf('watch(stintNumber'))
    const firstAssign = refresh.indexOf('lastLocalPrint = print')
    expect(firstAssign).toBeGreaterThan(refresh.indexOf('loader.loadFromLocalFiles('))
    expect(refresh).toContain('if (!result) { lastLocalPrint = null; return }')
    expect(refresh.indexOf('if (!result) { lastLocalPrint = null; return }')).toBeLessThan(refresh.indexOf('full.value = result'))
    expect(refresh).toContain('lastLocalPrint = request === revision && full.value ? print : null')
  })
})
