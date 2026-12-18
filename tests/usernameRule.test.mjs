import assert from 'node:assert/strict'
import test from 'node:test'
import { USERNAME_RULE, validateUsername } from '../src/utils/validators.ts'

test('U-P04-01: la regla visible nombra lo que no se admite', () => {
  assert.match(USERNAME_RULE, /3 a 20/)
  assert.match(USERNAME_RULE, /guiones \(-\)/)
  assert.match(USERNAME_RULE, /@/)
})

test('U-P04-01: el error nombra el carácter que sobra', () => {
  assert.match(validateUsername('maria-gomez'), /guion \(-\) no se admite.*guion bajo/)
  assert.match(validateUsername('@gatita'), /No escribas la @/)
  assert.match(validateUsername('nuñez'), /«ñ» no se admite/)
  assert.match(validateUsername('ana#1'), /«#» no se admite/)
})

test('el carácter inválido se avisa aunque el nombre sea corto', () => {
  assert.match(validateUsername('a-'), /guion/)
})

test('se mantienen las reglas de longitud, espacios y nombres válidos', () => {
  assert.equal(validateUsername(''), 'El nombre de usuario es obligatorio.')
  assert.match(validateUsername('ab'), /entre 3 y 20/)
  assert.match(validateUsername('ana maria'), /espacios/)
  assert.equal(validateUsername('maria_gomez.2'), null)
  assert.equal(validateUsername('Mateo_C'), null)
})
