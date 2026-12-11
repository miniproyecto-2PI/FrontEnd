import assert from 'node:assert/strict'
import { test } from 'node:test'
import { requestTabSession, respondToTabSessions, restoreTabSession } from '../src/services/tabSession.ts'

const ana = { uid: 'ana', idToken: 'token-ana', refreshToken: 'refresh-ana' }
const bruno = { uid: 'bruno', idToken: 'token-bruno', refreshToken: null }
function room() {
  const nodes = []
  const messages = []
  const connect = () => {
    const listeners = new Set()
    nodes.push(listeners)
    return {
      addEventListener: (_, listener) => listeners.add(listener),
      removeEventListener: (_, listener) => listeners.delete(listener),
      postMessage: message => {
        messages.push(message)
        for (const others of nodes) if (others !== listeners) for (const handler of others) handler({ data: message })
      },
    }
  }
  return { connect, messages }
}
const options = { discoveryMs: 5, responseMs: 20 }

test('una pestaña nueva recupera la sesión inequívoca, no modifica la pestaña origen', async () => {
  const { connect, messages } = room()
  respondToTabSessions(connect(), 'origen', () => ana)
  respondToTabSessions(connect(), 'otra-pestana-ana', () => ana)
  const session = await requestTabSession(connect(), 'req-a', new AbortController().signal, options)
  assert.deepEqual(session, ana)
  assert.equal(messages.filter(m => m.type === 'session').length, 1)
  assert.ok(messages.filter(m => m.type === 'offer').every(m => !('idToken' in m)))
})

test('si hay cuentas distintas no solicita credenciales ni elige una sin aviso', async () => {
  const { connect, messages } = room()
  respondToTabSessions(connect(), 'pestana-ana', () => ana)
  respondToTabSessions(connect(), 'pestana-bruno', () => bruno)
  const session = await requestTabSession(connect(), 'req-a', new AbortController().signal, options)
  assert.equal(session, null)
  assert.ok(messages.every(m => ['discover', 'offer'].includes(m.type)))
})

test('si se cerró la sesión después de anunciarla no se entregan credenciales', async () => {
  const { connect, messages } = room()
  let active = ana
  respondToTabSessions(connect(), 'origen', () => active)
  const pending = requestTabSession(connect(), 'req-a', new AbortController().signal, options)
  active = null
  assert.equal(await pending, null)
  assert.ok(messages.every(m => m.type !== 'session'))
})

test('un intento abortado termina sin transferir la sesión', async () => {
  const { connect, messages } = room()
  respondToTabSessions(connect(), 'origen', () => ana)
  const controller = new AbortController()
  const pending = requestTabSession(connect(), 'req-a', controller.signal, options)
  controller.abort()
  assert.equal(await pending, null)
  assert.ok(messages.every(m => m.type !== 'session'))
})

test('sin otra pestaña activa termina la espera sin iniciar sesión', async () => {
  const { connect } = room()
  assert.equal(await requestTabSession(connect(), 'req-a', new AbortController().signal, options), null)
})

test('solo guarda una sesión que la API confirmó para ese mismo UID', async () => {
  const writes = []
  const options = { signal: new AbortController().signal, canRestore: () => true,
    request: async () => ana, validate: async () => ({ uid: 'bruno' }), store: (...args) => writes.push(args) }
  assert.equal(await restoreTabSession(options), null)
  assert.deepEqual(writes, [])
  assert.equal(await restoreTabSession({ ...options, validate: async () => null }), null)
  assert.deepEqual(writes, [])
  const confirmed = { uid: ana.uid, profileComplete: true }
  assert.deepEqual(await restoreTabSession({ ...options, validate: async () => confirmed }), confirmed)
  assert.deepEqual(writes, [[ana, confirmed]])
})

test('no inicia un reemplazo si ya hay cuenta o si se inició una mientras se validaba', async () => {
  let empty = false
  let requests = 0
  let writes = 0
  const options = { signal: new AbortController().signal, canRestore: () => empty,
    request: async () => { requests++; return ana },
    validate: async () => { empty = false; return { uid: ana.uid } }, store: () => { writes++ } }
  assert.equal(await restoreTabSession(options), null)
  assert.equal(requests, 0)
  empty = true
  assert.equal(await restoreTabSession(options), null)
  assert.equal(requests, 1)
  assert.equal(writes, 0)
})
