// The one frontend test run of the gate and of CI (24/12, PIP-811): every test once, with coverage, side by side.
// Before, the same 529 files ran twice: once in parallel without coverage, once in a row with it.
// The two files that use the Realtime Database emulator run after the others, one at a time: they share one database.
import { defineConfig } from 'vitest/config'
import base from './vitest.config'

export const EMULATOR_FILES = ['tests/firebase/pitwallRealtime.emulator.test.ts', 'tests/firebase/pitwallSocial.emulator.test.ts']

const { plugins, resolve, test } = base as Required<Pick<typeof base, 'plugins' | 'resolve' | 'test'>>
const { include, exclude: _exclude, coverage, maxWorkers, ...common } = test

export default defineConfig({
  test: {
    coverage,
    maxWorkers,
    projects: [
      { plugins, resolve, test: { ...common, name: 'unit', include, exclude: ['tests/firebase/**'], sequence: { groupOrder: 0 } } },
      { plugins, resolve, test: { ...common, name: 'emulator', include: EMULATOR_FILES, maxWorkers: 1, fileParallelism: false, sequence: { groupOrder: 1 } } },
    ],
  },
})
