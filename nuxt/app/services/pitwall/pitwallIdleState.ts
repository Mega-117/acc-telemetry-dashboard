// R2 04/12: the Realtime connection is closed on purpose when nothing uses it (PIP-660, every ~10 minutes after
// the bell check). The diary called that "reconnecting", which read like a network fault. One flag, set by the
// connection owner (config/pitwallRealtime.ts), read by the session diagnostics.
let closedWhileIdle = false

export function setPitwallClosedWhileIdle(value: boolean): void {
  closedWhileIdle = value
}

export function pitwallClosedWhileIdle(): boolean {
  return closedWhileIdle
}

/** The reason written in the diary for a connection change. */
export function pitwallConnectionReason(online: boolean): 'connected' | 'idle-close' | 'reconnecting' {
  if (online) return 'connected'
  return closedWhileIdle ? 'idle-close' : 'reconnecting'
}
