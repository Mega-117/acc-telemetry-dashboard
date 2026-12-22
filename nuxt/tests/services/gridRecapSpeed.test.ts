import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { playAudioWithWatchdog } from '~/services/audio/audioPlayback'
import { createVoicePlaybackQueue } from '~/services/audio/voicePlaybackQueue'
import { createSpotterVoiceState, decideSpotterEpisodes, GRID_RECAP_RATE } from '~/services/spotter/spotterRadioVoice'
import radio from '~/config/spotterRadio.json'

// PIP-816 (rule P4, owner 22/12): the recap on the grid at 1.25 of the natural voice, in every voice; nothing else.
const said = (kind: string, voice: string) => decideSpotterEpisodes(createSpotterVoiceState(null as never), [{ id: `e-${kind}-${voice}`, kind, parts: ['spGripOttimale'],
  decision: 'announce', at: 100, deadline: 160 }] as never, { enabled: true, canRun: true, nowSec: 101, voice })[0]!.cues[0]!

describe('the grid recap is faster', () => {
  it.each(['if_sara', 'im_nicola', 'af_heart', 'am_michael'])('%s: the recap only', (voice) => {
    expect(said('briefing_fuel', voice).rate! * radio.speed).toBeCloseTo(1.25)
    for (const kind of ['recap_best', 'side_by_side', 'box_ask']) expect(said(kind, voice).rate).toBeUndefined()
  })
  it('the speed reaches the player, set before it starts', async () => {
    const audio = { play: vi.fn(async () => { expect(audio.playbackRate).toBeCloseTo(GRID_RECAP_RATE); audio.onended?.() }), pause: vi.fn(), duration: 1,
      playbackRate: 1, defaultPlaybackRate: 1, onended: null as null | (() => void), onerror: null, ondurationchange: null }
    const queue = createVoicePlaybackQueue({ createAudio: () => audio as never, play: (a, label, cue) => playAudioWithWatchdog(a as never, { label, rate: cue?.rate }) })
    queue.enqueue(said('briefing_fuel', 'if_sara'))
    await vi.waitFor(() => expect(audio.play).toHaveBeenCalled())
    expect(audio.defaultPlaybackRate).toBeCloseTo(GRID_RECAP_RATE)
  })
  it('the page hands the kind to the sentence, so its silences are the short ones', () => {
    expect(readFileSync('app/pages/spotter-audio-runtime.vue', 'utf8')).toContain('resolveSpotterSentencePaths({ kind: episode.kind,')
  })
})
