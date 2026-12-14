import assert from 'node:assert/strict'
import test from 'node:test'
import { chatErrorCode, isChatRateLimited } from '../src/utils/chatErrors.ts'

test('TS-11: reconoce el límite de mensajes del tiempo real', () => {
  assert.equal(isChatRateLimited(new Error('TOO_MANY_REQUESTS')), true)
  assert.equal(isChatRateLimited(new Error('FORBIDDEN')), false)
  assert.equal(isChatRateLimited(new Error('Falta conexión con la sala.')), false)
  assert.equal(isChatRateLimited(undefined), false)
})

test('TS-11: solo toma como código los textos en mayúsculas de TS-05', () => {
  assert.equal(chatErrorCode(new Error('DATABASE_ERROR')), 'DATABASE_ERROR')
  assert.equal(chatErrorCode(new Error('operation has timed out')), undefined)
})
