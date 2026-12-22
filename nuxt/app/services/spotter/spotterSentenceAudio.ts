// Iniziativa 29/11, passo 1: a spotter call is ONE clip. Played piece by piece, each <audio> element added
// its own start-up delay: measured in the app (race 29/11, 280 joins) from 0 to ~950 ms, median 80 ms,
// 1 in 10 over 375 ms ("Gara di … [0.6 s] … dieci minuti"): the user heard the voice "a tratti".
// Here the pieces are decoded, their edge silence trimmed, and joined with a fixed short gap; a longer
// breath only where the text has a comma or a full stop. Pure part (joinSentence, pcmWav) is tested.

export interface SentencePiece {
  samples: Float32Array
  /** The clip text ends a clause ("se rientri ora," / "ti passa."): a short breath follows. */
  endsClause: boolean
  /** Owner 04/12: a whole-sentence clip (spotterRadio.json "whole") keeps its own edges: no trim, no added pause. */
  whole?: boolean
}

export const SENTENCE_JOIN = {
  thresholdDb: -42,   // below this (10 ms windows) is silence
  keepMs: 25,         // silence kept at each edge of a piece, so no consonant is clipped
  joinMs: 40,         // between two pieces of the same clause
  clauseMs: 160,      // after a comma or a full stop
  // User 01/12 evening: the joined call started and ended "tagliata". Plain silence at both ends, no fade.
  edgeMs: 300,
}

/** PIP-816 (rule P4, owner 22/12): the recap on the grid, faster and with shorter silences. */
export const GRID_JOIN = { ...SENTENCE_JOIN, clauseMs: 110, edgeMs: 120 }

/** First and last sample above the threshold (10 ms windows), or the whole clip when all is quiet. */
export function speechBounds(x: Float32Array, sampleRate: number, thresholdDb = SENTENCE_JOIN.thresholdDb): [number, number] {
  const win = Math.max(1, Math.round(sampleRate / 100))
  const limit = 10 ** (thresholdDb / 20)
  let first = -1
  let last = -1
  for (let start = 0; start < x.length; start += win) {
    const end = Math.min(x.length, start + win)
    let sum = 0
    for (let i = start; i < end; i++) sum += x[i]! * x[i]!
    if (Math.sqrt(sum / (end - start)) > limit) {
      if (first < 0) first = start
      last = end
    }
  }
  return first < 0 ? [0, x.length] : [first, last]
}

export function joinSentence(pieces: readonly SentencePiece[], sampleRate: number, options = SENTENCE_JOIN): Float32Array {
  const keep = Math.round(sampleRate * options.keepMs / 1000)
  const edge = new Float32Array(Math.round(sampleRate * (options.edgeMs ?? 0) / 1000))
  const parts: Float32Array[] = [edge]
  pieces.forEach((piece, index) => {
    if (piece.whole) {
      parts.push(piece.samples)
    }
    else {
      const [a, b] = speechBounds(piece.samples, sampleRate, options.thresholdDb)
      parts.push(piece.samples.subarray(Math.max(0, a - keep), Math.min(piece.samples.length, b + keep)))
    }
    if (index < pieces.length - 1 && !piece.whole && !pieces[index + 1]!.whole) {
      const pause = piece.endsClause ? options.clauseMs : options.joinMs
      parts.push(new Float32Array(Math.round(sampleRate * pause / 1000)))
    }
  })
  parts.push(edge)
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) { out.set(p, offset); offset += p.length }
  return out
}

/** 16-bit mono PCM WAV. */
export function pcmWav(samples: Float32Array, sampleRate: number): Blob {
  const data = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(data)
  const write = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)) }
  write(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); write(8, 'WAVE')
  write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true)
  view.setUint16(34, 16, true); write(36, 'data'); view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!))
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true)
  }
  return new Blob([data], { type: 'audio/wav' })
}

export interface DecodedAudio { sampleRate: number, getChannelData: (channel: number) => Float32Array }
export type DecodeAudio = (buffer: ArrayBuffer) => Promise<DecodedAudio>

/** Fetches and decodes the pieces (Opus in Ogg), joins them into one WAV; any missing piece fails the whole. */
export async function composeSpotterSentence(
  paths: readonly string[],
  endsClause: readonly boolean[],
  decode: DecodeAudio,
  fetchImpl: typeof fetch = fetch,
  whole: readonly boolean[] = [],
  join: typeof SENTENCE_JOIN = SENTENCE_JOIN,
): Promise<Blob> {
  const decoded = await Promise.all(paths.map(async (path) => {
    const response = await fetchImpl(path)
    if (!response.ok) throw new Error(`missing voice piece ${path}`)
    return decode(await response.arrayBuffer())
  }))
  const sampleRate = decoded[0]!.sampleRate
  if (decoded.some(d => d.sampleRate !== sampleRate)) throw new Error('voice pieces differ in rate')
  return pcmWav(joinSentence(decoded.map((d, i) => ({ samples: d.getChannelData(0), endsClause: !!endsClause[i], whole: !!whole[i] })), sampleRate, join), sampleRate)
}

/** The clip text ends a clause (comma, full stop, question or exclamation mark). */
export function clipEndsClause(text: string | undefined): boolean {
  return /[,.;:!?]\s*$/.test(text ?? '')
}
