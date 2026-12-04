import assert from 'node:assert/strict'
import test from 'node:test'
import { entryScript, isRoomPath, shouldReload } from '../src/utils/appVersion.ts'

const base = { pathname: '/panel', hasBeenActive: false, visible: true, reloadedFor: null }

test('detecta el bundle de entrada con hash', () => {
  const html = '<script type="module" crossorigin src="/assets/index-a1b2c3.js"></script>'
  assert.equal(entryScript(html), '/assets/index-a1b2c3.js')
})

test('ignora scripts que no son el módulo de entrada', () => {
  const html = `
    <script src="/analytics.js"></script>
    <script type="module">console.log('inline')</script>
    <script type="module" src="/src/main.tsx"></script>`
  assert.equal(entryScript(html), '/src/main.tsx')
  assert.equal(entryScript('<p>sin scripts</p>'), null)
})

test('reconoce las rutas de una sala', () => {
  assert.equal(isRoomPath('/salas/8K4M9Q2T'), true)
  assert.equal(isRoomPath('/salas/8K4M9Q2T/chat'), true)
  assert.equal(isRoomPath('/panel'), false)
  assert.equal(isRoomPath('/salas'), false)
})

test('recarga cuando el index apunta a otro bundle', () => {
  assert.equal(shouldReload('/assets/index-viejo.js', '/assets/index-nuevo.js', base), true)
})

test('no recarga si la versión es la misma, no se pudo leer o ya se intentó', () => {
  assert.equal(shouldReload('/assets/index-a.js', '/assets/index-a.js', base), false)
  assert.equal(shouldReload(null, '/assets/index-b.js', base), false)
  assert.equal(shouldReload('/assets/index-a.js', null, base), false)
  assert.equal(shouldReload('/assets/index-a.js', '/assets/index-b.js', { ...base, reloadedFor: '/assets/index-b.js' }), false)
})

test('no recarga mientras la pestaña está oculta', () => {
  assert.equal(shouldReload('/assets/index-a.js', '/assets/index-b.js', { ...base, visible: false }), false)
})

test('no corta una videollamada en curso, pero sí corrige una invitación recién abierta', () => {
  const room = { ...base, pathname: '/salas/8K4M9Q2T' }
  assert.equal(shouldReload('/assets/index-a.js', '/assets/index-b.js', { ...room, hasBeenActive: true }), false)
  assert.equal(shouldReload('/assets/index-a.js', '/assets/index-b.js', { ...room, hasBeenActive: false }), true)
})
