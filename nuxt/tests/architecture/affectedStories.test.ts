// Owner 21/12 (harness): a change is photographed on the stories it can change - never fewer.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { affectedStoryFiles } from '../../visual/affectedStories'

const ROOT = resolve(process.cwd())

describe('stories affected by a change', () => {
  it.each([true, false])('reaches all consumers of a cycle, back edge first=%s', (first) => {
    const root = mkdtempSync(resolve(tmpdir(), 'story-cycle-'))
    try {
      mkdirSync(resolve(root, 'stories'))
      for (const name of ['a', 'b', 'other']) {
        writeFileSync(resolve(root, 'stories', `${name}.stories.ts`), `import '../${name}'`)
      }
      writeFileSync(resolve(root, 'a.ts'), first ? "import './b'; import './c'" : "import './c'; import './b'")
      writeFileSync(resolve(root, 'b.ts'), "import './a'")
      for (const name of ['c', 'other']) writeFileSync(resolve(root, `${name}.ts`), '')
      expect(affectedStoryFiles(root, ['c.ts'])?.sort()).toEqual(['stories/a.stories.ts', 'stories/b.stories.ts'])
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  it('a chart component: the chart stories only', () => {
    expect(affectedStoryFiles(ROOT, ['nuxt/app/components/charts/TrackTimesChart.vue'])).toEqual(['stories/grafici/Grafici.stories.ts'])
  })
  it('a file reached through other imports counts (the Box panel states reach the overlay stories)', () => {
    expect(affectedStoryFiles(ROOT, ['app/services/overlay/boxPanelStates.ts'])).toContain('stories/overlay/Overlay.stories.ts')
  })
  it('a story file itself', () => {
    expect(affectedStoryFiles(ROOT, ['stories/racing/Statistiche.stories.ts'])).toEqual(['stories/racing/Statistiche.stories.ts'])
  })
  it('tokens, global styles, common components and the check itself reach every story', () => {
    for (const f of ['app/assets/scss/_rc-tokens.scss', 'app/components/ui/RcButton.vue', '.storybook/preview.ts', 'visual/stories.pw.ts'])
      expect(affectedStoryFiles(ROOT, [f])).toBeNull()
  })
  it('a picture under public/ reaches the stories of the files that name its address (review 21/12 evening, Astra)', () => {
    expect(affectedStoryFiles(ROOT, ['nuxt/public/images/games/acc.png'])).toContain('stories/racing/Sessioni.stories.ts')
    expect(affectedStoryFiles(ROOT, ['public/images/nobody-uses-this.png'])).toEqual([])
  })
  it('a file no story reaches: no story', () => {
    expect(affectedStoryFiles(ROOT, ['app/utils/raceCalendarForm.ts'])).toEqual([])
  })
  // review 21/12 evening (Fable): a stylesheet reaches the page through `<style src>`, a bare import or @use
  it('a stylesheet of a component selects the stories that show it', () => {
    expect(affectedStoryFiles(ROOT, ['app/components/overlay/ControlKEngineerPanel.css'])).toContain('stories/overlay/Overlay.stories.ts')
  })
})
