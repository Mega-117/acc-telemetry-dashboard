// @vitest-environment node
import net from 'node:net'
import { expect, it } from 'vitest'
import { externalHost, takeRefused } from './noExternalNetwork'

const failure = (connect: () => net.Socket) => new Promise<string>(resolve => connect().once('error', e => resolve(e.message)))

it('refuses an outside address at once and remembers it, however it is asked', async () => {
  expect(await failure(() => net.connect(443, 'firestore.googleapis.com'))).toContain('rete esterna vietata')
  expect(await failure(() => net.connect({ host: '8.8.8.8', port: 53 }))).toContain('8.8.8.8')
  expect(takeRefused()).toEqual(['firestore.googleapis.com', '8.8.8.8'])
  await expect(fetch('https://example.com')).rejects.toThrow()
  expect(takeRefused()).toEqual(['example.com'])
})

it('leaves this PC alone: a local server, an emulator, a pipe', async () => {
  const server = net.createServer(s => s.end('ok')).listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  const { port } = server.address() as net.AddressInfo
  const answer = await new Promise<string>(resolve => net.connect(port, '127.0.0.1').once('data', d => resolve(String(d))))
  server.close()
  expect(answer).toBe('ok')
  expect(takeRefused()).toEqual([])
  expect([externalHost([{ path: '\\\\.\\pipe\\x' }]), externalHost([8080]), externalHost([8080, 'localhost']), externalHost(['/tmp/s'])]).toEqual([null, null, null, null])
})
