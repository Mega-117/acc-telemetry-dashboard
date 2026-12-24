// PIP-821: a unit test never talks to a real service. On 24/12 the PIP-550 test faked the login but its beta seat check
// went to the real Firestore: green with a fast line, 40 s and a red without one. Every connection that does not stay
// on this PC is refused before it starts, and the test that asked for it fails with the address (a client that resolves
// the name by itself, like Firestore's, shows the number). Not covered: a bare DNS question or UDP; no test uses them.
import net from 'node:net'
import { afterEach } from 'vitest'

const LOCAL = /^(localhost|127(\.\d{1,3}){3}|::1|::ffff:127(\.\d{1,3}){3}|0\.0\.0\.0|::)$/i
// one list for the whole process: the setup may be loaded again while the first guard stays in place
const shared = globalThis as { racercoreRefusedHosts?: Set<string> }
const refused = shared.racercoreRefusedHosts ??= new Set<string>()

/** Host of a net.connect call; null when it stays on this PC (a pipe, a local port). */
export function externalHost(args: unknown[]): string | null {
  // net.connect hands its arguments over already normalized, as one array
  const list = Array.isArray(args[0]) ? args[0] : args
  const first = list[0]
  let host: unknown
  if (first && typeof first === 'object') {
    const options = first as { path?: unknown, host?: unknown }
    host = options.path ? undefined : options.host
  }
  else if (typeof first === 'number' || /^\d+$/.test(String(first))) host = typeof list[1] === 'string' ? list[1] : undefined
  return typeof host === 'string' && host && !LOCAL.test(host.replace(/^\[|\]$/g, '')) ? host : null
}

/** The addresses refused since the last call; the guard's own test reads them so that it does not fail itself. */
export function takeRefused(): string[] {
  const hosts = [...refused]
  refused.clear()
  return hosts
}

type Guarded = typeof net.Socket.prototype.connect & { guarded?: boolean }
const original = net.Socket.prototype.connect as Guarded
if (!original.guarded) {
  const connect = function (this: net.Socket, ...args: unknown[]) {
    const host = externalHost(args)
    if (!host) return Reflect.apply(original, this, args)
    refused.add(host)
    const error = Object.assign(new Error(`rete esterna vietata nei test: ${host}`), { code: 'ECONNREFUSED' })
    process.nextTick(() => this.destroy(error))
    return this
  } as unknown as Guarded
  connect.guarded = true
  net.Socket.prototype.connect = connect
}

afterEach(() => {
  const hosts = takeRefused()
  if (hosts.length) throw new Error(`Il test cerca un servizio vero: ${hosts.join(', ')}. Usa un finto (vi.mock) o l'emulatore.`)
})
