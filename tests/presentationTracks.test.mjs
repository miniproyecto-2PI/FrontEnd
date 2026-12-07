import { test } from 'node:test'
import assert from 'node:assert/strict'
import { selectPresentationTracks } from '../src/utils/presentationTracks.ts'

const track = kind => ({ kind, readyState: 'live' })
const mic = track('audio')
const camera = track('video')
const screen = track('video')
const mixed = track('audio')

test('la presentación reemplaza solo el video si no se pide audio de pantalla', () => {
  assert.deepEqual(selectPresentationTracks([mic, camera], screen), [mic, screen])
})

test('el audio de presentación se envía por un solo emisor, sin duplicar el micrófono', () => {
  assert.deepEqual(selectPresentationTracks([mic, camera], screen, mixed), [mixed, screen])
})

test('no restituye una cámara que quedó apagada ni transmite una captura terminada', () => {
  assert.deepEqual(selectPresentationTracks([mic, { ...camera, readyState: 'ended' }], null), [mic])
  assert.deepEqual(selectPresentationTracks([mic, camera], { ...screen, readyState: 'ended' }, mixed), [mic, camera])
})
