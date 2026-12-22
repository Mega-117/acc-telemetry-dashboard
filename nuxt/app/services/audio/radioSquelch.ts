/**
 * PIP-807 (owner 16/12): a radio "squelch" tells the driver the spotter is listening (microphone really open) and that
 * the question is closed (button released). Made here with Web Audio, so no file is shipped and nothing waits in the
 * voice queue: it plays over whatever the spotter is saying, which is never lowered or stopped.
 */
export type SquelchKind = 'open' | 'close'

export const SQUELCH_SHAPE: Record<SquelchKind, { seconds: number, centreHz: number, gain: number }> = {
  open: { seconds: 0.2, centreHz: 2200, gain: 0.95 },
  close: { seconds: 0.14, centreHz: 1600, gain: 0.9 },
}

export function playRadioSquelch(kind: SquelchKind, makeContext: () => AudioContext = () => new AudioContext()) {
  const shape = SQUELCH_SHAPE[kind]
  const ctx = makeContext()
  const length = Math.max(1, Math.round(ctx.sampleRate * shape.seconds))
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    const t = i / length
    // white noise with a short attack and a fast decay: a radio click with a little hiss
    const envelope = Math.min(1, t * 25) * Math.pow(1 - t, 2)
    data[i] = (Math.random() * 2 - 1) * envelope
  }
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = shape.centreHz
  band.Q.value = 1.2
  const volume = ctx.createGain()
  volume.gain.value = shape.gain
  source.connect(band).connect(volume).connect(ctx.destination)
  source.onended = () => { void ctx.close().catch(() => {}) }
  source.start()
  return { seconds: shape.seconds }
}

/**
 * Open = "Radio Sign Off / Squelch" by JovianSounds, chosen by the owner on 22/12 (freesound.org/s/524205, CC0: free to
 * ship). Close = our own click (the Suite's scripts/spotter/make_radio_click.py). The synthetic one stays as the fallback when the file cannot play.
 */
export const SQUELCH_FILES: Record<SquelchKind, string> = { open: '/voice/fx/radio-open.ogg', close: '/voice/fx/radio-close.ogg' }
/** Owner 22/12, 22:10: "molto di piu' basso". The two files have different levels: with these both are heard at about -19 dB. */
export const SQUELCH_VOLUME: Record<SquelchKind, number> = { open: 0.85, close: 0.3 }

export function playRadioSquelchFile(kind: SquelchKind, makeAudio: (path: string) => HTMLAudioElement,
  fallback: (kind: SquelchKind) => unknown = playRadioSquelch) {
  let audio: HTMLAudioElement
  try { audio = makeAudio(SQUELCH_FILES[kind]) } catch { fallback(kind); return }
  audio.volume = SQUELCH_VOLUME[kind]
  void audio.play().catch(() => { try { fallback(kind) } catch { /* no audio device: silent */ } })
}
