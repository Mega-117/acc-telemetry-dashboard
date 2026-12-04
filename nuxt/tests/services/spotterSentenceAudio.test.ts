import { describe, expect, it } from 'vitest'
import {
  SENTENCE_JOIN, clipEndsClause, composeSpotterSentence, joinSentence, pcmWav, speechBounds,
} from '../../app/services/spotter/spotterSentenceAudio'

const SR = 24000
const tone = (ms: number, amp = 0.3) => Float32Array.from({ length: Math.round(SR * ms / 1000) }, (_, i) => amp * Math.sin(2 * Math.PI * 220 * i / SR))
const quiet = (ms: number) => new Float32Array(Math.round(SR * ms / 1000))
const cat = (...xs: Float32Array[]) => { const o = new Float32Array(xs.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of xs) { o.set(x, k); k += x.length } return o }

/** Longest run of silence inside the speech, in ms. */
function longestInnerSilence(x: Float32Array): number {
  const [a, b] = speechBounds(x, SR)
  let run = 0
  let best = 0
  for (let i = a; i < b; i++) {
    if (Math.abs(x[i]!) < 1e-4) { run++; best = Math.max(best, run) } else run = 0
  }
  return best * 1000 / SR
}

describe('spotter sentence as one clip (iniziativa 29/11)', () => {
  it('trims the edge silence of every piece and joins them with the fixed gap', () => {
    // two pieces with 300 ms of silence around them, as the clips come out of the generator
    const piece = cat(quiet(300), tone(400), quiet(300))
    const out = joinSentence([{ samples: piece, endsClause: false }, { samples: piece, endsClause: false }], SR)
    const gap = longestInnerSilence(out)
    expect(gap).toBeGreaterThanOrEqual(SENTENCE_JOIN.joinMs)
    expect(gap).toBeLessThanOrEqual(SENTENCE_JOIN.joinMs + 2 * SENTENCE_JOIN.keepMs + 1)
  })

  it('leaves a breath only after a comma or a full stop', () => {
    const piece = cat(quiet(200), tone(300), quiet(200))
    const clause = joinSentence([{ samples: piece, endsClause: true }, { samples: piece, endsClause: false }], SR)
    expect(longestInnerSilence(clause)).toBeGreaterThanOrEqual(SENTENCE_JOIN.clauseMs)
    expect(longestInnerSilence(clause)).toBeLessThanOrEqual(SENTENCE_JOIN.clauseMs + 2 * SENTENCE_JOIN.keepMs + 1)
  })

  it('never cuts the speech of a piece', () => {
    const word = tone(500)
    const out = joinSentence([{ samples: cat(quiet(100), word, quiet(100)), endsClause: false }], SR)
    expect(out.length).toBeGreaterThanOrEqual(word.length)
  })

  it('user 01/12 evening: 300 ms of plain silence at both ends of the joined call, the speech untouched', () => {
    const word = tone(400)
    const out = joinSentence([{ samples: cat(quiet(50), word, quiet(50)), endsClause: false }], SR)
    const edge = Math.round(SR * SENTENCE_JOIN.edgeMs / 1000)
    expect(SENTENCE_JOIN.edgeMs).toBe(300)
    const [a, b] = speechBounds(out, SR)
    expect(a).toBeGreaterThanOrEqual(edge)
    expect(out.length - b).toBeGreaterThanOrEqual(edge)
    expect(out.subarray(0, edge).every(v => v === 0)).toBe(true)
    expect(out.subarray(out.length - edge).every(v => v === 0)).toBe(true)
    // no fade: the loudest sample of the speech is the tone's own
    expect(Math.max(...out.map(Math.abs))).toBeCloseTo(Math.max(...word.map(Math.abs)), 5)
  })

  it('owner 04/12: whole-sentence clips keep their own edges - nothing trimmed, no pause added', () => {
    const sentence = cat(quiet(120), tone(400), quiet(150))           // Kokoro's own start and end
    const out = joinSentence([{ samples: sentence, endsClause: true, whole: true }, { samples: sentence, endsClause: true, whole: true }], SR)
    const edge = Math.round(SR * SENTENCE_JOIN.edgeMs / 1000)
    expect(out.length).toBe(2 * edge + 2 * sentence.length)            // both clips entire, nothing between them
    expect(longestInnerSilence(out) * SR / 1000).toBeCloseTo(Math.round(SR * 0.27), -1)   // 150 + 120 ms, as generated
    // a whole clip next to an old piece: the old piece is still trimmed, no pause on either side of the whole one
    const old = cat(quiet(300), tone(200), quiet(300))
    const mixed = joinSentence([{ samples: old, endsClause: true }, { samples: sentence, endsClause: true, whole: true }], SR)
    const keep = Math.round(SR * SENTENCE_JOIN.keepMs / 1000)
    expect(mixed.length).toBe(2 * edge + (tone(200).length + 2 * keep) + sentence.length)
  })

  it('a silent piece is kept whole, not dropped', () => {
    expect(speechBounds(quiet(100), SR)).toEqual([0, quiet(100).length])
  })

  it('clause ends from the catalogue text', () => {
    expect(clipEndsClause('se rientri ora,')).toBe(true)
    expect(clipEndsClause('ti passa.')).toBe(true)
    expect(clipEndsClause('davanti ora c\'è')).toBe(false)
    expect(clipEndsClause(undefined)).toBe(false)
  })

  it('writes a 16-bit mono WAV of the right length', async () => {
    const blob = pcmWav(tone(100), SR)
    const view = new DataView(await blob.arrayBuffer())
    expect(view.getUint32(24, true)).toBe(SR)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(40, true)).toBe(tone(100).length * 2)
  })

  it('composes fetched pieces; one missing piece fails the whole sentence', async () => {
    const decode = async (buf: ArrayBuffer) => ({ sampleRate: SR, getChannelData: () => new Float32Array(buf) })
    const ok = (async () => new Response(cat(quiet(50), tone(200), quiet(50)).buffer)) as unknown as typeof fetch
    const blob = await composeSpotterSentence(['/a.ogg', '/b.ogg'], [true, false], decode, ok)
    expect(blob.type).toBe('audio/wav')
    const missing = (async (p: string) => new Response(null, { status: p === '/b.ogg' ? 404 : 200 })) as unknown as typeof fetch
    await expect(composeSpotterSentence(['/a.ogg', '/b.ogg'], [false, false], decode, missing)).rejects.toThrow('missing voice piece')
  })
})
