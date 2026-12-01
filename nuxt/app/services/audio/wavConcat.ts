// User 28/11: a composed lap time is ONE clip. The pieces (16-bit mono PCM WAV, same rate, cut from
// carrier phrases) are joined sample by sample, so no gap is left between two audio elements.

export interface PcmWav { sampleRate: number; channels: number; bitsPerSample: number; data: Uint8Array }

function text(view: DataView, offset: number, length: number): string {
  let out = ''
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i))
  return out
}

/** The PCM payload of a WAV; throws on anything that is not plain PCM. */
export function parsePcmWav(buffer: ArrayBuffer): PcmWav {
  const view = new DataView(buffer)
  if (buffer.byteLength < 12 || text(view, 0, 4) !== 'RIFF' || text(view, 8, 4) !== 'WAVE') throw new Error('not a WAV')
  let offset = 12
  let format: Omit<PcmWav, 'data'> | null = null
  while (offset + 8 <= buffer.byteLength) {
    const id = text(view, offset, 4)
    const size = view.getUint32(offset + 4, true)
    const body = offset + 8
    if (id === 'fmt ') {
      if (view.getUint16(body, true) !== 1) throw new Error('WAV is not PCM')
      format = { channels: view.getUint16(body + 2, true), sampleRate: view.getUint32(body + 4, true), bitsPerSample: view.getUint16(body + 14, true) }
    } else if (id === 'data') {
      if (!format) throw new Error('WAV data before format')
      const end = Math.min(buffer.byteLength, body + size)
      return { ...format, data: new Uint8Array(buffer, body, end - body) }
    }
    offset = body + size + (size % 2)
  }
  throw new Error('WAV without data')
}

/** One WAV made of the pieces in order; they must share rate, channels and sample size. */
export function concatPcmWavs(pieces: readonly PcmWav[], edgeMs = 0): Blob {
  if (pieces.length === 0) throw new Error('nothing to join')
  const first = pieces[0]!
  for (const piece of pieces) {
    if (piece.sampleRate !== first.sampleRate || piece.channels !== first.channels || piece.bitsPerSample !== first.bitsPerSample) {
      throw new Error('WAV pieces differ in format')
    }
  }
  // User 01/12 evening: plain silence at both ends of the joined clip (no fade), so the words are never cut.
  if (edgeMs > 0) {
    const align = first.channels * first.bitsPerSample / 8
    const silence = { ...first, data: new Uint8Array(Math.round(first.sampleRate * edgeMs / 1000) * align) }
    pieces = [silence, ...pieces, silence]
  }
  const dataLength = pieces.reduce((sum, piece) => sum + piece.data.byteLength, 0)
  const header = new ArrayBuffer(44)
  const view = new DataView(header)
  const write = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)) }
  const blockAlign = first.channels * first.bitsPerSample / 8
  write(0, 'RIFF'); view.setUint32(4, 36 + dataLength, true); write(8, 'WAVE')
  write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true)
  view.setUint16(22, first.channels, true); view.setUint32(24, first.sampleRate, true)
  view.setUint32(28, first.sampleRate * blockAlign, true); view.setUint16(32, blockAlign, true)
  view.setUint16(34, first.bitsPerSample, true)
  write(36, 'data'); view.setUint32(40, dataLength, true)
  // Copied into one buffer: a Blob part must be backed by a plain ArrayBuffer.
  const body = new Uint8Array(dataLength)
  let offset = 0
  for (const piece of pieces) { body.set(piece.data, offset); offset += piece.data.byteLength }
  return new Blob([header, body.buffer], { type: 'audio/wav' })
}

/** Fetches the pieces (in parallel, kept in order) and joins them; any missing piece fails the whole. */
export async function composeWav(paths: readonly string[], fetchImpl: typeof fetch = fetch, edgeMs = 0): Promise<Blob> {
  const buffers = await Promise.all(paths.map(async (path) => {
    const response = await fetchImpl(path)
    if (!response.ok) throw new Error(`missing voice piece ${path}`)
    return parsePcmWav(await response.arrayBuffer())
  }))
  return concatPcmWavs(buffers, edgeMs)
}
