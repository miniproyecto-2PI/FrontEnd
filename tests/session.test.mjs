import assert from 'node:assert/strict'
import test from 'node:test'
import {
  blockTabSessionRestore,
  canRestoreTabSession,
  clearSessionTokens,
  getAccessToken,
  getActiveUser,
  getRefreshToken,
  hasUnexpiredAccessToken,
  saveActiveUser,
  saveSessionTokens,
  tokenUid,
} from '../src/services/session.ts'

/** Simula el almacenamiento del navegador y lo instala como global. */
function installStorage(legacyValues = {}) {
  const sessionValues = new Map()
  const localValues = new Map(Object.entries(legacyValues))
  const makeStorage = (values) => ({
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  })

  const previousSession = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const previousLocal = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: makeStorage(sessionValues) })
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: makeStorage(localValues) })

  return {
    sessionValues,
    localValues,
    restore() {
      if (previousSession) Object.defineProperty(globalThis, 'sessionStorage', previousSession)
      else delete globalThis.sessionStorage
      if (previousLocal) Object.defineProperty(globalThis, 'localStorage', previousLocal)
      else delete globalThis.localStorage
    },
  }
}

test('migra la sesión heredada de localStorage a sessionStorage y limpia la copia compartida', () => {
  const storage = installStorage({
    estudiemos_auth_token: 'token-heredado',
    estudiemos_refresh_token: 'refresh-heredado',
    estudiemos_active_session: '{"uid":"cuenta-heredada"}',
  })
  try {
    assert.equal(getAccessToken(), 'token-heredado')
    assert.equal(getRefreshToken(), 'refresh-heredado')
    assert.equal(getActiveUser(), '{"uid":"cuenta-heredada"}')
    assert.equal(storage.sessionValues.size, 3)
    assert.equal(storage.localValues.size, 0)
  } finally {
    storage.restore()
  }
})

test('guarda tokens y usuario activo en sessionStorage, no en localStorage', () => {
  const storage = installStorage()
  try {
    saveSessionTokens({ idToken: 'token-a', refreshToken: 'refresh-a' })
    saveActiveUser('{"uid":"cuenta-a"}')

    assert.equal(storage.sessionValues.get('estudiemos_auth_token'), 'token-a')
    assert.equal(storage.sessionValues.get('estudiemos_refresh_token'), 'refresh-a')
    assert.equal(storage.sessionValues.get('estudiemos_active_session'), '{"uid":"cuenta-a"}')
    assert.equal(storage.localValues.size, 0)
  } finally {
    storage.restore()
  }
})

test('una sesión nueva sin refresh token descarta el de la cuenta anterior', () => {
  const storage = installStorage()
  try {
    saveSessionTokens({ idToken: 'anterior', refreshToken: 'renovacion-anterior' })
    saveSessionTokens({ idToken: 'nueva' })
    assert.equal(getAccessToken(), 'nueva')
    assert.equal(getRefreshToken(), null)
  } finally {
    storage.restore()
  }
})

test('identifica al titular de un ID token y descarta tokens simulados o incompletos', () => {
  const payload = Buffer.from(JSON.stringify({ sub: 'cuenta-nueva' })).toString('base64url')
  assert.equal(tokenUid('header.' + payload + '.firma'), 'cuenta-nueva')
  assert.equal(tokenUid('token_sim_123'), null)
  assert.equal(tokenUid(null), null)
})

test('no ofrece tokens expirados o sin vencimiento en la recuperación entre pestañas', () => {
  const signed = claims => 'header.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.firma'
  assert.equal(hasUnexpiredAccessToken(signed({ sub: 'ana', exp: 60 }), 59_999), true)
  assert.equal(hasUnexpiredAccessToken(signed({ sub: 'ana', exp: 60 }), 60_000), false)
  assert.equal(hasUnexpiredAccessToken(signed({ sub: 'ana' }), 1), false)
})

test('una pestaña solo puede restaurar una sesión si no tiene cuenta ni cerró sesión explícitamente', () => {
  const storage = installStorage()
  try {
    assert.equal(canRestoreTabSession(), true)
    saveSessionTokens({ idToken: 'token-de-otra-cuenta' })
    assert.equal(canRestoreTabSession(), false)
    clearSessionTokens()
    saveActiveUser('{"uid":"cuenta-b"}')
    assert.equal(canRestoreTabSession(), false)
    saveActiveUser(null)
    blockTabSessionRestore()
    assert.equal(canRestoreTabSession(), false)
    saveSessionTokens({ idToken: 'nuevo-acceso-explícito' })
    clearSessionTokens()
    assert.equal(canRestoreTabSession(), true)
    assert.equal(storage.localValues.size, 0)
  } finally { storage.restore() }
})
