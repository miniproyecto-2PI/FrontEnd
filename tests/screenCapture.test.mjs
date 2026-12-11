import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activateScreenCapture } from '../src/utils/screenCapture.ts'

function fixture(overrides = {}) {
  const calls = []
  const next = { source: 'Nueva ventana' }
  const previous = { source: 'Ventana anterior' }
  const actions = {
    canActivate: () => true,
    reserve: async () => { calls.push('reserve') },
    unreserve: () => { calls.push('unreserve') },
    activate: capture => { calls.push(['activate', capture]) },
    release: capture => { calls.push(['release', capture]) },
    ...overrides,
  }
  return { calls, next, previous, actions }
}

test('compartir por primera vez reserva y activa la captura', async () => {
  const { calls, next, actions } = fixture()
  assert.equal(await activateScreenCapture(next, null, actions), true)
  assert.deepEqual(calls, ['reserve', ['activate', next]])
})

test('cambiar de ventana activa la nueva antes de liberar la anterior, sin tocar la reserva', async () => {
  const { calls, next, previous, actions } = fixture()
  assert.equal(await activateScreenCapture(next, previous, actions), true)
  assert.deepEqual(calls, [['activate', next], ['release', previous]])
})

test('un reemplazo obsoleto no cambia la reserva ni activa o libera la captura vigente', async () => {
  const { calls, next, previous, actions } = fixture({ canActivate: () => false })
  assert.equal(await activateScreenCapture(next, previous, actions), false)
  assert.deepEqual(calls, [])
})

test('revierte la reserva si se cancela mientras espera el ACK inicial', async () => {
  const { calls, next, actions } = fixture()
  let valid = true
  actions.canActivate = () => valid
  actions.reserve = async () => { calls.push('reserve'); valid = false }
  assert.equal(await activateScreenCapture(next, null, actions), false)
  assert.deepEqual(calls, ['reserve', 'unreserve'])
})
