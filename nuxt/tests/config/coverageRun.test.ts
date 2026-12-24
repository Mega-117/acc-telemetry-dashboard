import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import coverageRun, { EMULATOR_FILES } from '../../vitest.coverage.config'
import base from '../../vitest.config'

const nuxt = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url))
const run = coverageRun.test as Record<string, any>
const plain = base.test as Record<string, any>
const project = (name: string) => run.projects.find((p: any) => p.test.name === name).test

describe('the single test run of the gate', () => {
  it('collects what the normal run collects, plus the emulator files', () => {
    expect(run.projects.map((p: any) => p.test.name)).toEqual(['unit', 'emulator'])
    expect(project('unit').include).toEqual(plain.include)
    expect(project('unit').exclude).toEqual(['tests/firebase/**'])
    expect(project('emulator').include).toEqual(EMULATOR_FILES)
    expect(EMULATOR_FILES).toEqual(['tests/firebase/pitwallRealtime.emulator.test.ts', 'tests/firebase/pitwallSocial.emulator.test.ts'])
    for (const file of EMULATOR_FILES) expect(existsSync(nuxt(file)), file).toBe(true)
    // the normal configuration names the same two when the emulator is on
    const named = [...readFileSync(nuxt('vitest.config.ts'), 'utf8').matchAll(/'(pitwall\w+\.emulator\.test\.ts)'/g)].map(m => `tests/firebase/${m[1]}`)
    expect(named).toEqual(EMULATOR_FILES)
  })

  it('keeps thresholds, setup and time limits of the normal run', () => {
    expect(run.coverage).toBe(plain.coverage)
    for (const key of ['environment', 'globals', 'setupFiles', 'testTimeout'])
      for (const name of ['unit', 'emulator']) expect(project(name)[key], key).toEqual(plain[key])
  })

  it('runs the emulator files alone, one after the other', () => {
    expect(project('emulator')).toMatchObject({ maxWorkers: 1, fileParallelism: false })
    expect(project('emulator').sequence.groupOrder).toBeGreaterThan(project('unit').sequence.groupOrder)
    expect(JSON.parse(readFileSync(nuxt('package.json'), 'utf8')).scripts['test:coverage']).toContain('--config vitest.coverage.config.ts --coverage')
  })
})
