import { describe, expect, it } from 'vitest'
import { planPush } from '../../scripts/prepush.mjs'

const head = 'a'.repeat(40)
const base = 'b'.repeat(40)
const push = (old = base, next = head) => `HEAD ${next} refs/heads/develop ${old}\n`
const zero = '0'.repeat(40)
function git(command: string, ...args: string[]) {
  if (command === 'rev-parse') return head
  if (command === 'status') return ''
  expect(args).toContain('--no-renames')
  if (args.includes('c'.repeat(40))) return 'nuxt/tests/config/coverageRun.test.ts\0'
  return '.node-version\0nuxt/app/components/session-detail/analysis/LapChoiceCard.vue\0'
}

describe('pre-push on the actual Git range', () => {
  it('unions refs and includes the component that broke the Develop CI', () => {
    const plan = planPush(push() + push('c'.repeat(40)), git)
    expect(plan).toContain('app/components/session-detail/analysis/LapChoiceCard.vue')
    expect(plan).toContain('tests/config/coverageRun.test.ts')
    expect(plan[0]).toBe('related')
  })
  it('tests root version files and falls back on unknown external inputs, including mixed pushes', () => {
    const plan = (diff: string) => planPush(push(), (cmd: string, ...args: string[]) =>
      cmd === 'diff' ? diff : git(cmd, ...args))
    for (const path of ['.node-version', '.python-version']) {
      const selected = plan(path + '\0')
      expect(selected[0]).toBe('related')
      expect(selected).toContain('tests/config/ciPublicationContract.test.ts')
    }
    for (const path of ['firebase.json', 'docs/favicon.ico', 'other/input.json'])
      expect(plan(path + '\0')[0]).toBe('run')
    expect(plan('docs/index.html\0nuxt/app/components/session-detail/analysis/LapChoiceCard.vue\0')[0]).toBe('run')
  })
  it('checks all unit files on new branches, deletions and renames', () => {
    expect(planPush(push(zero), git)[0]).toBe('run')
    expect(planPush(push(), (cmd: string, ...args: string[]) =>
      cmd === 'diff' ? 'nuxt/app/gone.ts\0nuxt/app/new.ts\0' : git(cmd, ...args))[0]).toBe('run')
    expect(planPush(push(base, zero), git)).toEqual([])
  })
  it('refuses a different checkout, an unknown base or an invalid ref', () => {
    expect(() => planPush(push(base, base), git)).toThrow(/Check out/)
    expect(() => planPush(push(), (cmd: string, ...args: string[]) =>
      cmd === 'status' ? ' M file' : git(cmd, ...args))).toThrow(/clean/)
    expect(() => planPush('bad', git)).toThrow(/Invalid/)
    expect(() => planPush(push(), (cmd: string, ...args: string[]) => {
      if (cmd === 'diff') throw new Error('missing base')
      return git(cmd, ...args)
    })).toThrow(/missing base/)
  })
})
