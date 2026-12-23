import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pageKey, REFERENCES_DEMO_LINK, referencesDemoLink } from '~/services/voice/referencesPage'

describe('asking for the demonstration', () => {
  it('never makes a new page: the one open keeps its track and its text', () => {
    const open = '/dev-voice-lab?section=references&track=Monza'
    expect(pageKey({ fullPath: open + '&demo=1' })).toBe(pageKey({ fullPath: open }))
    expect(pageKey({ fullPath: '/dev-voice-lab?demo=1&section=references' })).toBe('/dev-voice-lab?section=references')
    expect(pageKey({ fullPath: '/sessione?id=3' })).toBe('/sessione?id=3')
    expect(readFileSync('app/app.vue', 'utf8')).toContain('${consultedGame}:${pageKey(route)}')
  })
  it('from the page itself it adds only the request, from elsewhere it goes there', () => {
    expect(referencesDemoLink({ path: '/dev-voice-lab/', query: { section: 'references', track: 'Monza' } })).toEqual({ path: '/dev-voice-lab/', query: { section: 'references', track: 'Monza', demo: '1' } })
    expect(referencesDemoLink({ path: '/panoramica', query: { a: 1 } })).toBe(REFERENCES_DEMO_LINK)
  })
})
