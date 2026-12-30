// PIP-805: every story at the four desktop sizes of the owner's screens; serious or critical accessibility
// problems fail. A story is checked only after its own root (data-story or a token) is visible: an empty or
// broken page never passes as "no differences" (Codex 17/12).
// PIP-809 (21/12): the stories are read from the stories files and checked against the catalog (index.json), not
// kept in a list by hand - a new story is checked as soon as it exists (Codex 21/12, gap F). Docs pages are skipped.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
// Storybook's own id rules (accents kept, letters and digits split): the ids cannot drift from the catalog's (review 21/12)
import { storyNameFromExport, toId } from 'storybook/internal/csf'
import { affectedStoryFiles } from './affectedStories'

const SIZES = [
  { name: '1366', width: 1366, height: 768 },
  { name: '1920', width: 1920, height: 1080 },
  { name: '2560', width: 2560, height: 1440 },
  { name: '3440', width: 3440, height: 1440 },
]
// The catalog sections of the pilot UI (Introduzione is a docs page; Storico is the old theme, kept but not checked).
const SECTIONS = ['basi', 'componenti', 'pattern', 'grafici', 'racing', 'overlay-e-hud', 'pagine']

/** Story ids from the stories files: `export default { title }` + every `export const Name`, as Storybook names them. */
function storyIds(): string[] {
  const dir = resolve(process.cwd(), 'stories') // ESM: no __dirname; the check runs from nuxt/
  const walk = (d: string): string[] => readdirSync(d).flatMap(n => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : n.endsWith('.stories.ts') ? [join(d, n)] : [])
  // RACERCORE_VISUAL_CHANGED (one changed file per line, from nuxt/ or the repository root): only the stories those
  // files can change (owner 21/12: quick checks); unset = every story, as in the full gate
  const changed = (process.env.RACERCORE_VISUAL_CHANGED ?? '').split(/\r?\n/).filter(Boolean)
  const only = changed.length ? affectedStoryFiles(process.cwd(), changed) : null
  const files = walk(dir).filter(f => !only || only.includes(f.slice(process.cwd().length + 1).split('\\').join('/')))
  const ids: string[] = []
  for (const f of files) {
    const src = readFileSync(f, 'utf8')
    const title = src.match(/export default \{[^}]*title:\s*'([^']+)'/)?.[1]
    // never a story file left out in silence (review 21/12 evening): a partial check has no catalog to compare with
    if (!title) throw new Error(`${f}: titolo non leggibile, scrivere export default { title: '...' }`)
    for (const m of src.matchAll(/^export const (\w+)\s*=/gm)) ids.push(toId(title, storyNameFromExport(m[1]!)))
  }
  return ids.filter(id => SECTIONS.some(s => id.startsWith(`${s}-`)))
}
const IDS = storyIds()
// Accessibility problems that are in the app components themselves, not in the catalog (found when the catalog showed
// them, 21/12): they stay visible here and are fixed in their own task, with the owner's yes because they change what
// the pilot sees in game. Any other rule, or these rules on another story, still fails.
const KNOWN_A11Y: Record<string, string[]> = {
  'racing-sessioni-e-attività--lista-sessioni': ['color-contrast'],
  'overlay-e-hud-in-gioco--conto-alla-rovescia': ['label-content-name-mismatch'],
  'overlay-e-hud-in-gioco--hud-gomme-danni-meteo': ['aria-prohibited-attr'],
  'overlay-e-hud-in-gioco--classifica': ['aria-prohibited-attr'],
}

test('the stories found in the files are the stories of the catalog', async ({ request }) => {
  test.skip(!!process.env.RACERCORE_VISUAL_CHANGED, 'a partial check covers only the affected stories')
  const index = await (await request.get('/_storybook/index.json')).json()
  const inCatalog = Object.entries(index.entries).filter(([, e]: [string, any]) => e.type === 'story').map(([id]) => id)
    .filter(id => SECTIONS.some(s => id.startsWith(`${s}-`)))
  expect(IDS.slice().sort()).toEqual(inCatalog.sort())
})

// 22/12: opens a story and waits for it. The page says itself what went wrong: a file the catalog's dev server did not
// deliver leaves it empty for good (gates of 21/12 and 22/12: one story of 193 missing after 30 s, then after 60 s).
// Only that, and only before the story has ever appeared, opens the page again, once: an image difference is never
// repeated (Astra + Opus 21/12). Without that proof the empty page fails and lists what it saw.
async function openStory(page: Page, id: string, firstWait = 30_000) {
  const broken: string[] = []
  page.on('requestfailed', r => broken.push(`${r.failure()?.errorText} ${r.url()}`))
  page.on('response', (r) => { if (r.status() >= 500) broken.push(`${r.status()} ${r.url()}`) })
  page.on('pageerror', e => broken.push(e.message))
  await page.goto(`/_storybook/iframe.html?id=${id}&viewMode=story`)
  const root = page.locator('[data-story], [data-test="token"]').first()
  const appeared = await root.waitFor({ state: 'visible', timeout: firstWait }).then(() => true, () => false)
  if (!appeared && broken.some(b => /^(5\d\d|net::\S+) |dynamically imported module/.test(b))) {
    console.log(`${id}: riaperta, file non arrivato: ${broken.slice(0, 3).join(' | ')}`)
    await page.reload()
  }
  await expect(root, `pagina vuota; errori visti: ${broken.slice(0, 5).join(' | ') || 'nessuno'}`).toBeVisible({ timeout: 45_000 })
}

test('a story whose file did not arrive is opened again once', async ({ page }) => {
  let lost = 0
  await page.route(/\.stories\./, route => lost++ === 0 ? route.abort() : route.continue())
  await openStory(page, IDS[0]!, 6_000)
  expect(lost).toBeGreaterThan(1)
})

for (const id of IDS) {
  for (const size of SIZES) {
    test(`${id} @ ${size.name}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height })
      await openStory(page, id)
      await expect(page.locator('[data-test="missing"]')).toHaveCount(0)
      await page.evaluate(() => document.fonts.ready)
      // the app fonts are really in use, not a system fallback (Opus 17/12)
      const loaded = await page.evaluate(async () => {
        await Promise.all([document.fonts.load('500 16px Chakra Petch'), document.fonts.load('600 16px Chakra Petch'), document.fonts.load('16px Outfit')])
        return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replaceAll('"', ''))
      })
      expect(loaded).toEqual(expect.arrayContaining(['Chakra Petch', 'Outfit']))
      await expect(page).toHaveScreenshot(`${id}-${size.name}.png`, { fullPage: true })
      if (size.name === '1920') {
        const axe = await new AxeBuilder({ page }).include('#storybook-root').analyze()
        const grave = axe.violations.filter(v => (v.impact === 'serious' || v.impact === 'critical') && !KNOWN_A11Y[id]?.includes(v.id))
        expect(grave.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([])
      }
    })
  }
}
