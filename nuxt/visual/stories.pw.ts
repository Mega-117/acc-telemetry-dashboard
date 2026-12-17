// PIP-805: every story at the four desktop sizes of the owner's screens; serious or critical accessibility
// problems fail. A story is checked only after its own root (data-story or a token) is visible: an empty or
// broken page never passes as "no differences" (Codex 17/12).
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const SIZES = [
  { name: '1366', width: 1366, height: 768 },
  { name: '1920', width: 1920, height: 1080 },
  { name: '2560', width: 2560, height: 1440 },
  { name: '3440', width: 3440, height: 1440 },
]
const EXPECTED_STORIES = 6 // stories/*.stories.ts on 17/12: a story that disappears must be noticed

test('the catalog lists the expected stories', async ({ request }) => {
  const index = await (await request.get('/_storybook/index.json')).json()
  const stories = Object.values(index.entries).filter((e: any) => e.type === 'story')
  expect(stories.length).toBe(EXPECTED_STORIES)
})

for (const id of ['componenti-base--pulsanti', 'componenti-base--campi-di-testo', 'componenti-base--interruttori',
  'componenti-base--errori-del-modulo', 'componenti-base--paginazione', 'guida-di-stile-token--tutti']) {
  for (const size of SIZES) {
    test(`${id} @ ${size.name}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height })
      await page.goto(`/_storybook/iframe.html?id=${id}&viewMode=story`)
      const root = page.locator('[data-story], [data-test="token"]').first()
      await expect(root).toBeVisible({ timeout: 30_000 })
      await expect(page.locator('[data-test="missing"]')).toHaveCount(0)
      await page.evaluate(() => document.fonts.ready)
      // the app fonts are really in use, not a system fallback (Opus 17/12)
      const loaded = await page.evaluate(async () => {
        await Promise.all([document.fonts.load('16px Inter'), document.fonts.load('16px Outfit')])
        return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replaceAll('"', ''))
      })
      expect(loaded).toEqual(expect.arrayContaining(['Inter', 'Outfit']))
      await expect(page).toHaveScreenshot(`${id}-${size.name}.png`, { fullPage: true })
      if (size.name === '1920') {
        const axe = await new AxeBuilder({ page }).include('#storybook-root').analyze()
        const grave = axe.violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
        expect(grave.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([])
      }
    })
  }
}
