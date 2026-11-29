import assert from 'node:assert/strict'
import test from 'node:test'
import { getAccessToken, getRefreshToken, saveSessionTokens, tokenUid } from '../src/services/session.ts'

test('una sesión nueva sin refresh token descarta el de la cuenta anterior', () => {
  const values = new Map()
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  try {
    saveSessionTokens({ idToken: 'anterior', refreshToken: 'renovacion-anterior' })
    saveSessionTokens({ idToken: 'nueva' })
    assert.equal(getAccessToken(), 'nueva')
    assert.equal(getRefreshToken(), null)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  }
})

test('identifica al titular de un ID token y descarta tokens simulados o incompletos', () => {
  const payload = Buffer.from(JSON.stringify({ sub: 'cuenta-nueva' })).toString('base64url')
  assert.equal(tokenUid('header.' + payload + '.firma'), 'cuenta-nueva')
  assert.equal(tokenUid('token_sim_123'), null)
  assert.equal(tokenUid(null), null)
})
