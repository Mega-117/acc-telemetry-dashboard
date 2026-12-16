/**
 * PIP-807 (owner 16/12): a radio "squelch" tells the driver the spotter is listening (microphone really open) and that
 * the question is closed (button released). Made here with Web Audio, so no file is shipped and nothing waits in the
 * voice queue: it plays over whatever the spotter is saying, which is never lowered or stopped.
 */
export type SquelchKind = 'open' | 'close'

export const SQUELCH_SHAPE: Record<SquelchKind, { seconds: number, centreHz: number, gain: number }> = {
  open: { seconds: 0.16, centreHz: 2200, gain: 0.22 },
  close: { seconds: 0.09, centreHz: 1600, gain: 0.18 },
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
