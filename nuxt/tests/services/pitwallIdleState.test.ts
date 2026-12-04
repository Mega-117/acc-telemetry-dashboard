import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pitwallConnectionReason, setPitwallClosedWhileIdle } from '../../app/services/pitwall/pitwallIdleState'

describe('R2 04/12: the idle close is not written as a reconnection', () => {
  it('names the cause of an offline change', () => {
    setPitwallClosedWhileIdle(false)
    expect(pitwallConnectionReason(true)).toBe('connected')
    expect(pitwallConnectionReason(false)).toBe('reconnecting')
    setPitwallClosedWhileIdle(true)
    expect(pitwallConnectionReason(false)).toBe('idle-close')
    expect(pitwallConnectionReason(true)).toBe('connected')
    setPitwallClosedWhileIdle(false)
  })

  it('is wired: the owner of the connection sets the flag, the session diary reads it', () => {
    const config = readFileSync(resolve(process.cwd(), 'app/config/pitwallRealtime.ts'), 'utf8')
    expect(config).toContain('setPitwallClosedWhileIdle(true)')
    expect(config).toContain('setPitwallClosedWhileIdle(false)')
    const session = readFileSync(resolve(process.cwd(), 'app/services/pitwall/pitwallRealtimeSession.ts'), 'utf8')
    expect(session).toContain('reason: pitwallConnectionReason(online)')
  })
})
