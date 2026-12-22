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
 * PIP-807 phase 6 (owner 16/12: "il rumore della radio fa un po' cagare"): a real radio open/close sound - recorded
 * clips from CrewChief (MIT, sounds/fx/listen_start_sound, listen_end_sound; licence to be rechecked before a
 * distributed build). The synthetic one stays as the fallback when the file cannot play.
 */
export const SQUELCH_FILES: Record<SquelchKind, string> = { open: '/voice/fx/radio-open.ogg', close: '/voice/fx/radio-close.ogg' }

export function playRadioSquelchFile(kind: SquelchKind, makeAudio: (path: string) => HTMLAudioElement,
  fallback: (kind: SquelchKind) => unknown = playRadioSquelch) {
  let audio: HTMLAudioElement
  try { audio = makeAudio(SQUELCH_FILES[kind]) } catch { fallback(kind); return }
  audio.volume = 1          // owner 22/12: louder, twice - the files are now the recorded click on a dense band of radio hiss, 10 dB over the first
  void audio.play().catch(() => { try { fallback(kind) } catch { /* no audio device: silent */ } })
}
