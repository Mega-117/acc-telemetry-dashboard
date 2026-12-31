// The one frontend test run of the gate and of CI (24/12, PIP-811): every test once, with coverage, side by side.
// Before, the same 529 files ran twice: once in parallel without coverage, once in a row with it.
// The two files that use the Realtime Database emulator run after the others, one at a time: they share one database.
import { defineConfig } from 'vitest/config'
import { batchIncludes } from './scripts/batch-v8.mjs'
import base from './vitest.config'

// These four guards inspect sources with ESLint and import no application code.
// The shared local run keeps them. On GitHub the static job runs them in parallel.
export const ESLINT_FILES = ['NoUnusedDebt', 'ProjectResolution', 'SessionDetailTypes', 'VuePlugin']
  .map(name => `tests/config/eslint${name}.test.ts`)

export const EMULATOR_FILES = ['tests/firebase/pitwallRealtime.emulator.test.ts', 'tests/firebase/pitwallSocial.emulator.test.ts']

const { plugins, resolve, test } = base as Required<Pick<typeof base, 'plugins' | 'resolve' | 'test'>>
const { include, exclude: _exclude, coverage, maxWorkers, ...common } = test

export default defineConfig({
  test: {
    coverage: {
      ...coverage,
      include: batchIncludes(coverage.include),
    },
    maxWorkers,
    projects: [
      { plugins, resolve, test: { ...common, name: 'unit', include, exclude: ['tests/firebase/**', ...ESLINT_FILES], sequence: { groupOrder: 0 } } },
      { plugins, resolve, test: { ...common, name: 'guards', include: ESLINT_FILES, sequence: { groupOrder: 0 } } },
      { plugins, resolve, test: { ...common, name: 'emulator', include: EMULATOR_FILES, maxWorkers: 1, fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
  },
})
