import assert from 'node:assert/strict'
import test, { beforeEach } from 'node:test'

const store = new Map()
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key),
}
const { forgetJoinedRoom, listJoinedRooms, refreshJoinedRoom, rememberJoinedRoom } = await import('../src/services/joinedRooms.ts')

const room = (id, ownerId = 'anfitrion', name = `Sala ${id}`) => ({ id, name, ownerId, createdAt: '2026-12-01T10:00:00.000Z' })

beforeEach(() => store.clear())

test('E2-03: recuerda las salas ajenas, la más reciente primero y sin duplicados', () => {
  rememberJoinedRoom('yo', room('AAAA1111'))
  rememberJoinedRoom('yo', room('BBBB2222'))
  rememberJoinedRoom('yo', room('AAAA1111'))
  assert.deepEqual(listJoinedRooms('yo').map(({ id }) => id), ['AAAA1111', 'BBBB2222'])
})

test('E2-03: no guarda las salas propias ni mezcla cuentas', () => {
  rememberJoinedRoom('yo', room('PROPIA11', 'yo'))
  rememberJoinedRoom('otra', room('CCCC3333'))
  assert.deepEqual(listJoinedRooms('yo'), [])
  assert.equal(listJoinedRooms('otra').length, 1)
})

test('E2-03: actualiza el nombre, olvida salas y tolera datos dañados', () => {
  rememberJoinedRoom('yo', room('AAAA1111'))
  refreshJoinedRoom('yo', room('AAAA1111', 'anfitrion', 'Repaso del parcial'))
  assert.equal(listJoinedRooms('yo')[0].name, 'Repaso del parcial')
  forgetJoinedRoom('yo', 'AAAA1111')
  assert.deepEqual(listJoinedRooms('yo'), [])
  store.set('estudiemos_joined_rooms:yo', '{no es json')
  assert.deepEqual(listJoinedRooms('yo'), [])
})

test('E2-03: guarda como máximo 12 salas', () => {
  for (let i = 0; i < 15; i++) rememberJoinedRoom('yo', room(`SALA${String(i).padStart(4, '0')}`))
  assert.equal(listJoinedRooms('yo').length, 12)
  assert.equal(listJoinedRooms('yo')[0].id, 'SALA0014')
})
