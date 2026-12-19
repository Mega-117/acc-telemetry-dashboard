// List 18/12 point 9 (19/12): the last Dati view stays for the same pilot only.
import { describe, expect, it, beforeEach } from 'vitest'
import { datiViewFor, forgetDatiView, rememberDatiView } from '~/services/session-detail/datiPageMemory'

const view = (uid: string) => ({ uid, sessions: [], sessionId: 's1', full: null, stint: 2, lap: 5, updatedAt: '15:20' })

describe('datiPageMemory', () => {
  beforeEach(() => forgetDatiView())
  it('gives the last view back to the same pilot', () => {
    rememberDatiView(view('u1'))
    expect(datiViewFor('u1')).toMatchObject({ sessionId: 's1', stint: 2, lap: 5 })
  })
  it('never to another pilot, nor without a pilot', () => {
    rememberDatiView(view('u1'))
    expect(datiViewFor('u2')).toBeNull()
    expect(datiViewFor(undefined)).toBeNull()
    rememberDatiView(view(''))
    expect(datiViewFor('')).toBeNull()
  })
})
