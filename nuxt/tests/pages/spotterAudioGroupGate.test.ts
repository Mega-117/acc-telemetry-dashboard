// Sol 14/12 (PIP-799/800): a group switched off while a call waits in the audio queue silences it too - the
// sentence gate checks the group when the call is about to start, not only when it arrives.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('spotter audio window', () => {
  it('checks the call\'s group again right before it starts', () => {
    const source = readFileSync(resolve(__dirname, '../../app/pages/spotter-audio-runtime.vue'), 'utf8')
    const gate = source.slice(source.indexOf('const sentence = spotterSentenceGate('), source.indexOf('const sentence = spotterSentenceGate(') + 260)
    expect(gate).toContain('spotterKindEnabled(episode.kind, spotterGroups.value, boxProposalsEnabled.value)')
  })
})
