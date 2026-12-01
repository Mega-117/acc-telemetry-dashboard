// Prova 01/12: the lap time as one Kokoro sentence (the joined pieces were heard as three clips).
import { describe, expect, it } from 'vitest'
import { lapTimePrefetchTenths, lapTimeSentenceText, lapTimeVoiceText } from '~/services/overlay/lapTimeAnnouncer'

describe('lapTimeSentenceText', () => {
  it('says the same words as the old whole clips, as one sentence', () => {
    expect(lapTimeSentenceText(1264, true)).toBe('Due, zero sei, punto quattro.')
    expect(lapTimeSentenceText(1264, true)?.toLowerCase()).toBe(lapTimeVoiceText(1264).toLowerCase())
    expect(lapTimeSentenceText(925, true, 'en')?.toLowerCase()).toBe(lapTimeVoiceText(925, 'en').toLowerCase())
  })
  it('an invalid lap says so first; under a minute there are no minutes', () => {
    expect(lapTimeSentenceText(927, false)).toBe('Giro non valido. Uno, trentadue, punto sette.')
    expect(lapTimeSentenceText(457, true)).toBe('Quarantacinque, punto sette.')
    expect(lapTimeSentenceText(457, false, 'en')).toBe('Invalid lap. Forty-five, point seven.')
  })
  it('nothing to say outside the pieces range', () => {
    expect(lapTimeSentenceText(0, true)).toBeNull()
    expect(lapTimeSentenceText(36000, true)).toBeNull()
  })
})

describe('lapTimePrefetchTenths', () => {
  it('the nearest times first, never the lap itself', () => {
    expect(lapTimePrefetchTenths(925)).toEqual([924, 926, 923, 927, 922, 928])
    expect(lapTimePrefetchTenths(1, 2)).toEqual([2, 3])
  })
})
