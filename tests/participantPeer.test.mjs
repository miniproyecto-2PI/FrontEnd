import assert from 'node:assert/strict'
import test from 'node:test'
import { pickParticipantPeer } from '../src/utils/participantPeer.ts'

const peer = (peerId, status, cameraEnabled = true, micEnabled = true) => ({ peerId, status, media: { cameraEnabled, micEnabled } })

test('tras una recarga se escucha la conexión nueva y no la vieja que quedó en espera', () => {
  const old = peer('viejo', 'retrying')
  const fresh = peer('nuevo', 'connected')
  assert.equal(pickParticipantPeer([old, fresh]), fresh)
})

test('mientras la nueva aún conecta, no gana una conexión fallida', () => {
  assert.equal(pickParticipantPeer([peer('viejo', 'failed'), peer('nuevo', 'connecting', false, false)]).peerId, 'nuevo')
})

test('entre varias conectadas prefiere la que tiene cámara y luego la más reciente', () => {
  const peers = [peer('a', 'connected', true), peer('b', 'connected', false), peer('c', 'connected', true)]
  assert.equal(pickParticipantPeer(peers).peerId, 'c')
  assert.equal(pickParticipantPeer([peer('a', 'connected', false, true), peer('b', 'connected', false, false)]).peerId, 'a')
})

test('sin conexiones no elige ninguna y con una sola la devuelve', () => {
  assert.equal(pickParticipantPeer([]), undefined)
  assert.equal(pickParticipantPeer([peer('a', 'failed')]).peerId, 'a')
})
