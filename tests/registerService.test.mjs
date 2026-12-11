import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

// Run the actual register service, replacing only browser-specific inputs.
const hook = registerHooks({ resolve(specifier, context, nextResolve) {
  const mock = specifier === '../config/firebase'
    ? 'export const auth=null, googleProvider=null, isFirebaseConfigured=false'
    : specifier === './apiClient'
      ? 'export const getApiBaseUrl=()=>"https://api.example.test"'
      : undefined
  if (mock) return { url: 'data:text/javascript,' + encodeURIComponent(mock), shortCircuit: true }
  if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !specifier.endsWith('.ts')) {
    return nextResolve(specifier + '.ts', context)
  }
  return nextResolve(specifier, context)
} })
const { registerUser, purgeLegacyRegisteredUsers } = await import('../src/services/authService.ts')
hook.deregister()

const form = { nombres: 'Ana', apellidos: 'Pérez', username: 'ana_01', email: 'ana@example.test',
  avatar: 'avatar-01', password: 'fake-test-123', confirmPassword: 'fake-test-123' }
const profile = { uid: 'uid-ana', firstName: 'Ana', lastName: 'Pérez', username: 'ana_01',
  email: form.email, avatar: 'avatar-01', provider: 'password', profileComplete: true, createdAt: '2026-12-04' }
const session = { idToken: `header.${Buffer.from(JSON.stringify({ sub: profile.uid })).toString('base64url')}.signature`,
  refreshToken: 'test-refresh-token' }
const confirmed = () => Response.json({ success: true, data: { profile, session } }, { status: 201 })

function storage(t) {
  const maps = {}
  for (const name of ['localStorage', 'sessionStorage']) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name)
    const data = new Map()
    maps[name] = data
    Object.defineProperty(globalThis, name, { configurable: true, value: {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
      removeItem: key => data.delete(key),
    } })
    t.after(() => { if (old) Object.defineProperty(globalThis, name, old); else delete globalThis[name] })
  }
  return maps
}

test('espera a la API; un 503 no crea cuenta y un reintento confirmado sí', async t => {
  const { localStorage } = storage(t)
  let firstResponse
  const pending = new Promise(resolve => { firstResponse = resolve })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => ++calls === 1 ? pending : confirmed())
  let finished = false
  const first = registerUser(form).finally(() => { finished = true })
  await Promise.resolve()
  assert.equal(finished, false)
  firstResponse(Response.json({ error: { code: 'SERVICE_UNAVAILABLE' } }, { status: 503 }))
  await assert.rejects(first, { code: 'NETWORK_ERROR' })
  assert.equal(localStorage.size, 0)
  assert.equal((await registerUser(form)).user.uid, profile.uid)
  assert.equal(localStorage.size, 0)
})

test('un timeout del registro informa error y no escribe credenciales', async t => {
  const { localStorage } = storage(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(globalThis, 'fetch', async (_url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }))
  const result = assert.rejects(registerUser(form), { code: 'NETWORK_ERROR', message: /tardó/i })
  t.mock.timers.tick(40_000)
  await result
  assert.equal(localStorage.size, 0)
})

test('un 404 o una desconexión permiten reintentar sin guardar perfiles locales', async t => {
  const { localStorage } = storage(t)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    if (++calls === 1) return new Response(null, { status: 404 })
    throw new TypeError('Fetch falló')
  })
  await assert.rejects(registerUser(form), { code: 'NETWORK_ERROR' })
  await assert.rejects(registerUser(form), { code: 'NETWORK_ERROR' })
  assert.equal(localStorage.size, 0)
})

test('preserva los conflictos de usuario y correo que sí informa la API', async t => {
  const { localStorage } = storage(t)
  const codes = ['USERNAME_TAKEN', 'EMAIL_IN_USE']
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code: codes.shift() } }, { status: 409 }))
  await assert.rejects(registerUser(form), { code: 'USERNAME_TAKEN', field: 'username' })
  await assert.rejects(registerUser(form), { code: 'EMAIL_ALREADY_IN_USE', field: 'email' })
  assert.equal(localStorage.size, 0)
})

test('rechaza un 2xx sin confirmación y perfil de esa cuenta', async t => {
  const { localStorage } = storage(t)
  const bodies = [{ success: false, data: { profile } }, { success: true, data: {} },
    { success: true, data: { profile: { ...profile, email: 'otro@example.test' } } }]
  t.mock.method(globalThis, 'fetch', async () => Response.json(bodies.shift()))
  for (let i = 0; i < 3; i++) await assert.rejects(registerUser(form), { code: 'NETWORK_ERROR' })
  assert.equal(localStorage.size, 0)
})

test('la cuenta confirmada sigue siendo válida aunque falle el login automático', async t => {
  const { localStorage } = storage(t)
  t.mock.method(globalThis, 'fetch', async url => url.endsWith('/register')
    ? Response.json({ success: true, data: profile }, { status: 201 }) : new Response(null, { status: 503 }))
  const answer = await registerUser(form)
  assert.equal(answer.user.uid, profile.uid)
  assert.equal(answer.sessionStarted, false)
  assert.equal(localStorage.size, 0)
})

test('limpia el registro local antiguo sin afectar otras claves', t => {
  const { localStorage } = storage(t)
  localStorage.set('estudiemos_registered_users', '[{"password":"fake-test-123"}]')
  localStorage.set('tema', 'oscuro')
  purgeLegacyRegisteredUsers()
  assert.deepEqual([...localStorage], [['tema', 'oscuro']])
})
