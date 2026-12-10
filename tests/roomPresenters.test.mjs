import assert from 'node:assert/strict'
import test from 'node:test'
import { initialPresentations, updatePresentations } from '../src/utils/roomPresenters.ts'

const ana = { peerId: 'A', uid: 'ana', name: 'Ana' }
const bruno = { peerId: 'B', uid: 'bruno', name: 'Bruno' }

test('un snapshot plural habilita múltiples presentadores y conserva al otro cuando uno sale', () => {
  let state = initialPresentations({ presenters: [ana] })
  state = updatePresentations(state, { started: bruno })
  state = updatePresentations(state, { started: bruno })
  assert.deepEqual(state, { multiple: true, presenters: [ana, bruno] })
  assert.deepEqual(updatePresentations(state, { stopped: ana.peerId }), { multiple: true, presenters: [bruno] })
})

test('el snapshot legado conserva la restricción de una sola pantalla', () => {
  const state = initialPresentations({ presenter: ana })
  assert.deepEqual(state, { multiple: false, presenters: [ana] })
  assert.deepEqual(updatePresentations(state, { started: bruno }), { multiple: false, presenters: [bruno] })
  assert.deepEqual(initialPresentations({ presenters: [] }), { multiple: true, presenters: [] })
})
