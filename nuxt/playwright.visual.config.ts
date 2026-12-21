// PIP-805 (17/12): visual and accessibility checks of the Storybook stories (no login, no data).
// Run with `npm run check:visual`. Reference images live in visual/__screenshots__ and change only with
// `npm run check:visual -- --update-snapshots`; the owner approves new images before they are committed.
// Windows only (fonts and rendering differ on the Linux CI), so this runs in the local gate, not on GitHub.
import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'visual',
  testMatch: '*.pw.ts',
  snapshotPathTemplate: 'visual/__screenshots__/{arg}{ext}',
  updateSnapshots: 'none',
  // owner 21/12: 4 browsers side by side on the PC (about 1.5 min instead of 5); the images match the one-at-a-time run
  workers: 4,
  fullyParallel: true, // the tests of the one stories file run side by side too
  // full gate 21/12 (3rd run, lanes): one story of 193 never appeared in 30 s on the loaded PC, 4/4 green alone.
  // One retry for such a hiccup; an image that differs differs on the retry too, so it still fails.
  retries: 1,
  timeout: 60_000,
  reporter: [['list']],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.001, animations: 'disabled', caret: 'hide', timeout: 20_000 } },
  use: { baseURL: 'http://localhost:3600', deviceScaleFactor: 1, colorScheme: 'dark', locale: 'it-IT' },
  webServer: {
    command: 'npm run storybook',
    url: 'http://localhost:3600/_storybook/index.json',
    // Codex 17/12: never test a Storybook already running from who knows which checkout; reuse only on request
    reuseExistingServer: process.env.RACERCORE_REUSE_STORYBOOK === '1',
    timeout: 240_000,
  },
})
