import { describe, expect, it } from 'vitest'
import { voiceSettingsNote } from '~/services/usage/voiceSettingsNote'

// PIP-784 point 8 (owner 08/12): voice, language and alerts kept on, as numbers the diary keeps.
describe('voice settings note', () => {
  it('codes voice, language and each alert as a mask of sessions', () => {
    expect(voiceSettingsNote({ voice: 'af_heart', locale: 'en', laps: ['practice'], references: [],
      pressure: ['practice', 'qualify'], target: ['practice', 'qualify', 'race'], spotter: true }))
      .toEqual({ event: 'voice.settings', voice: 2, lang: 1, laps: 1, refs: 0, pressure: 3, target: 7, spotter: 1 })
    expect(voiceSettingsNote({ voice: 'someone_else', locale: 'it', laps: [], references: ['race'], pressure: [], target: [], spotter: false }))
      .toMatchObject({ voice: 9, lang: 0, refs: 4, spotter: 0 })
  })
})
