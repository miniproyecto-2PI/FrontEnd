import assert from 'node:assert/strict'
import test from 'node:test'
import { computeGridLayout, fitForRatio } from '../src/utils/gridLayout.ts'

const portraitPhone = { width: 390, height: 844 }
const landscapePhone = { width: 844, height: 390 }
const tabletPortrait = { width: 820, height: 1180 }
const desktop = { width: 1440, height: 900 }

function fits(layout, container) {
  assert.ok(layout.tileWidth > 0, 'el recuadro debe tener ancho')
  assert.ok(layout.tileHeight > 0, 'el recuadro debe tener alto')
  assert.ok(layout.gridWidth <= container.width + 0.01, 'la grilla no debe exceder el ancho')
  assert.ok(layout.gridHeight <= container.height + 0.01, 'la grilla no debe exceder el alto')
  const ratio = layout.tileWidth / layout.tileHeight
  assert.ok(Math.abs(ratio - layout.ratio) < 0.01, 'el recuadro respeta su proporción')
}

for (const [name, container] of Object.entries({ portraitPhone, landscapePhone, tabletPortrait, desktop })) {
  for (const count of [1, 2, 3, 4, 5, 6, 9]) {
    test(`${name} con ${count} participantes no estira ni desborda`, () => {
      const layout = computeGridLayout({ ...container, count })
      fits(layout, container)
      assert.equal(layout.columns * layout.rows >= count, true)
    })
  }
}

test('en vertical con 2 personas queda uno arriba y otro abajo', () => {
  const layout = computeGridLayout({ ...portraitPhone, count: 2 })
  assert.equal(layout.columns, 1)
  assert.equal(layout.rows, 2)
  fits(layout, portraitPhone)
})

test('en horizontal con 2 personas quedan lado a lado', () => {
  const layout = computeGridLayout({ ...landscapePhone, count: 2 })
  assert.equal(layout.columns, 2)
  assert.equal(layout.rows, 1)
  fits(layout, landscapePhone)
})

test('en vertical con 4 personas arma 2x2', () => {
  const layout = computeGridLayout({ ...portraitPhone, count: 4 })
  assert.equal(layout.columns, 2)
  assert.equal(layout.rows, 2)
  fits(layout, portraitPhone)
})

test('el modo retrato respeta una columna para 1–2 y dos para 3+', () => {
  const one = computeGridLayout({ ...portraitPhone, count: 2, ratios: [3 / 4, 4 / 5], maxColumns: 1 })
  assert.equal(one.columns, 1)
  fits(one, portraitPhone)

  const many = computeGridLayout({ ...portraitPhone, count: 5, ratios: [3 / 4, 4 / 5], maxColumns: 2, minTileWidth: 140, allowOverflow: true })
  assert.equal(many.columns, 2)
  fits(many, portraitPhone)
})

test('el ancho mínimo del retrato nunca se rompe', () => {
  const layout = computeGridLayout({
    ...portraitPhone, count: 9, ratios: [3 / 4, 4 / 5], maxColumns: 2,
    minTileWidth: 140, allowOverflow: true,
  })
  assert.ok(layout.tileWidth >= 140)
  assert.ok(layout.gridHeight > portraitPhone.height)
})

test('el retrato limita el ancho máximo y centra el recuadro', () => {
  const layout = computeGridLayout({
    ...tabletPortrait, count: 1, ratios: [3 / 4], maxColumns: 1, maxTileWidth: 420,
  })
  assert.ok(layout.tileWidth <= 420)
  assert.ok(Math.abs(layout.tileWidth / layout.tileHeight - 0.75) < 0.01)
  assert.ok(layout.offsetX > 0)
})

test('se centra el conjunto y la última fila incompleta', () => {
  const layout = computeGridLayout({ ...desktop, count: 5 })
  assert.ok(layout.offsetX >= 0)
  assert.ok(layout.offsetY >= 0)
  assert.ok(layout.gridWidth <= desktop.width)
  assert.ok(layout.gridHeight <= desktop.height)
})

test('cover solo cuando la proporción del recuadro se parece al video', () => {
  assert.equal(fitForRatio(16 / 9, 16 / 9), 'cover')
  assert.equal(fitForRatio(4 / 3, 16 / 9), 'contain')
  assert.equal(fitForRatio(3 / 4, 0.72), 'cover')
  assert.equal(fitForRatio(16 / 9, 9 / 16), 'contain')
  assert.equal(fitForRatio(16 / 9), 'cover')
})

test('con tamaño cero no lanza y devuelve una grilla vacía', () => {
  const layout = computeGridLayout({ width: 0, height: 0, count: 3 })
  assert.equal(layout.tileWidth, 0)
  assert.equal(layout.columns, 1)
})
