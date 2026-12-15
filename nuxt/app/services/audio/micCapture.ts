// PIP-801 (owner 14/12): the driver's question, recorded only while "Parla con lo spotter" is held.
// The microphone opens at the press and closes at the release; the audio stays in memory and leaves as 16 kHz mono
// 16-bit PCM for the local speech service (never written to disk).

export interface MicRecording { stop(): Promise<Int16Array> }

/** Float samples at `rate` -> 16 kHz 16-bit (linear interpolation; speech needs no more). */
export function toPcm16k(chunks: Float32Array[], rate: number): Int16Array {
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const input = new Float32Array(total)
  let at = 0
  for (const c of chunks) { input.set(c, at); at += c.length }
  const outLength = Math.floor(total * 16000 / rate)
  const out = new Int16Array(outLength)
  for (let i = 0; i < outLength; i += 1) {
    const pos = i * rate / 16000, j = Math.floor(pos), f = pos - j
    const v = (input[j] ?? 0) * (1 - f) + (input[j + 1] ?? input[j] ?? 0) * f
    out[i] = Math.max(-32768, Math.min(32767, Math.round(v * 32767)))
  }
  return out
}

export function pcmToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

export async function startMicRecording(maxSeconds = 15, meter?: (level: number) => void): Promise<MicRecording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  let context: AudioContext | undefined
  try {
    context = new AudioContext()
    return connectRecording(stream, context, maxSeconds, meter)
  } catch (error) {
    for (const track of stream.getTracks()) track.stop()
    await context?.close().catch(() => {})
    throw error
  }
}

function connectRecording(stream: MediaStream, ctx: AudioContext, maxSeconds: number, meter?: (level: number) => void): MicRecording {
  const source = ctx.createMediaStreamSource(stream)
  const node = ctx.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  let samples = 0
  node.onaudioprocess = (e) => {
    if (samples > maxSeconds * ctx.sampleRate) return
    const data = new Float32Array(e.inputBuffer.getChannelData(0))
    if (meter) {
      let sum = 0
      for (const sample of data) sum += sample * sample
      meter(Math.min(1, Math.sqrt(sum / data.length) * 8))
    }
    chunks.push(data)
    samples += data.length
  }
  source.connect(node)
  node.connect(ctx.destination)
  const rate = ctx.sampleRate
  let closed: Promise<void> | null = null
  // (Sol 14/12: the microphone closes by itself at the cap - a release lost never leaves it open)
  const close = () => {
    closed ??= (async () => {
      for (const track of stream.getTracks()) track.stop()
      node.disconnect(); source.disconnect()
      await ctx.close().catch(() => {})
    })()
    return closed
  }
  const cap = setTimeout(() => { void close() }, maxSeconds * 1000 + 500)
  return {
    async stop() {
      clearTimeout(cap)
      await close()
      const pcm = toPcm16k(chunks, rate)
      return pcm.length > maxSeconds * 16000 ? pcm.slice(0, maxSeconds * 16000) : pcm   // (Astra 14/12: kept at the cap, never dropped)
    },
  }
}
