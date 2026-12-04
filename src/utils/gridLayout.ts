/**
 * Cálculo puro del acomodo de la grilla de videollamada.
 *
 * La proporción del recuadro manda: nunca se estira un tile para llenar el
 * contenedor. Se prueban proporciones candidatas y números de columnas y se
 * elige el conjunto que maximiza el área del recuadro sin salirse del espacio
 * disponible. El sobrante se reparte como margen y el conjunto se centra.
 */

export type GridOrientation = 'portrait' | 'landscape'
export type FitMode = 'cover' | 'contain'

export interface GridLayoutOptions {
  /** Ancho disponible del contenedor, en píxeles. */
  width: number
  /** Alto disponible del contenedor, en píxeles. */
  height: number
  /** Número de participantes. */
  count: number
  /** Separación entre recuadros. */
  gap?: number
  /** Proporciones candidatas (ancho / alto). */
  ratios?: number[]
  /** Proporción real del video, si se conoce. */
  nativeRatio?: number
  /** Límite de columnas (Retrato usa 1 para 1–2 y 2 para 3+). */
  maxColumns?: number
  /** Ancho mínimo legible; si no cabe, se permite scroll. */
  minTileWidth?: number
  /** Ancho máximo para que un recuadro no crezca sin límite. */
  maxTileWidth?: number
  /** Permite que la grilla crezca y el contenedor haga scroll. */
  allowOverflow?: boolean
}

export interface GridLayout {
  columns: number
  rows: number
  ratio: number
  tileWidth: number
  tileHeight: number
  gap: number
  gridWidth: number
  gridHeight: number
  offsetX: number
  offsetY: number
  /** La grilla no cabe en el alto disponible y debe desplazarse. */
  overflow: boolean
}

const EPSILON = 0.01

/** Proporciones razonables según la orientación del contenedor. */
export function defaultRatios(orientation: GridOrientation, count: number): number[] {
  if (orientation === 'portrait') {
    // 3:4 y 4:5 para pocos; 1:1 cuando la sala se llena.
    return count >= 5 ? [3 / 4, 4 / 5, 1] : [3 / 4, 4 / 5]
  }
  return [16 / 9, 4 / 3]
}

/**
 * Decide si un recuadro puede recortar el video. Solo usamos `cover` cuando la
 * proporción del recuadro se parece a la del feed (≤ 15 % de diferencia).
 */
export function fitForRatio(tileRatio: number, nativeRatio?: number, tolerance = 0.15): FitMode {
  if (!nativeRatio || !Number.isFinite(nativeRatio) || nativeRatio <= 0) return 'cover'
  if (!tileRatio || !Number.isFinite(tileRatio) || tileRatio <= 0) return 'cover'
  return Math.abs(tileRatio - nativeRatio) / nativeRatio <= tolerance ? 'cover' : 'contain'
}

function validRatio(value: number | undefined): value is number {
  return Boolean(value && Number.isFinite(value) && value > 0)
}

function uniqueRatios(values: number[]): number[] {
  const seen = new Set<string>()
  return values.filter(value => {
    if (!validRatio(value)) return false
    const key = value.toFixed(4)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Calcula el mejor acomodo para `count` participantes.
 *
 * Para cada proporción y cada número de columnas se calcula el recuadro más
 * grande que cabe. Gana el de mayor área; en empate, el que deja menos huecos
 * en la última fila y luego el más cercano a la proporción nativa del video.
 */
export function computeGridLayout({
  width,
  height,
  count,
  gap = 8,
  ratios,
  nativeRatio,
  maxColumns,
  minTileWidth = 0,
  maxTileWidth = 0,
  allowOverflow = false,
}: GridLayoutOptions): GridLayout {
  const safeGap = Math.max(0, gap)
  if (count <= 0 || width <= 0 || height <= 0) {
    return {
      columns: 1, rows: Math.max(1, count), ratio: 4 / 3,
      tileWidth: 0, tileHeight: 0, gap: safeGap,
      gridWidth: 0, gridHeight: 0, offsetX: 0, offsetY: 0, overflow: false,
    }
  }

  const orientation: GridOrientation = height >= width ? 'portrait' : 'landscape'
  const nativeCandidate = validRatio(nativeRatio)
    && ((orientation === 'landscape' && nativeRatio >= 1) || (orientation === 'portrait' && nativeRatio <= 1.25))
    ? [nativeRatio] : []
  const candidates = uniqueRatios([
    ...(ratios?.length ? ratios : defaultRatios(orientation, count)),
    ...nativeCandidate,
  ])
  const columnsLimit = Math.max(1, Math.min(count, maxColumns ?? count))

  let best: (GridLayout & { area: number; empty: number; distance: number }) | null = null

  for (let columns = 1; columns <= columnsLimit; columns++) {
    const rows = Math.ceil(count / columns)
    const availableWidth = (width - (columns - 1) * safeGap) / columns
    const availableHeight = (height - (rows - 1) * safeGap) / rows
    if (availableWidth <= 0 || availableHeight <= 0) continue

    for (const ratio of candidates) {
      let tileWidth = Math.min(availableWidth, availableHeight * ratio)
      if (maxTileWidth > 0) tileWidth = Math.min(tileWidth, maxTileWidth)
      if (minTileWidth > 0 && allowOverflow) tileWidth = Math.max(tileWidth, minTileWidth)
      if (!Number.isFinite(tileWidth) || tileWidth <= 0) continue
      const tileHeight = tileWidth / ratio
      const gridWidth = columns * tileWidth + (columns - 1) * safeGap
      const gridHeight = rows * tileHeight + (rows - 1) * safeGap
      const overflow = gridWidth > width + EPSILON || gridHeight > height + EPSILON
      if (overflow && !allowOverflow) continue

      const lastRow = count - (rows - 1) * columns
      const empty = columns - lastRow
      const distance = validRatio(nativeRatio) ? Math.abs(ratio - nativeRatio) / nativeRatio : 0
      const area = tileWidth * tileHeight
      const better = !best
        || area > best.area + EPSILON
        || (Math.abs(area - best.area) <= EPSILON && empty < best.empty)
        || (Math.abs(area - best.area) <= EPSILON && empty === best.empty && distance < best.distance)
      if (better) best = { columns, rows, ratio, tileWidth, tileHeight, gap: safeGap, gridWidth, gridHeight, offsetX: 0, offsetY: 0, overflow, area, empty, distance }
    }
  }

  if (!best) {
    // Sin espacio suficiente: un recuadro mínimo que el contenedor pueda desplazar.
    const ratio = candidates[0] ?? 4 / 3
    const tileWidth = Math.max(minTileWidth, Math.min(width, height * ratio))
    const tileHeight = tileWidth / ratio
    const rows = Math.ceil(count / Math.max(1, columnsLimit))
    return {
      columns: columnsLimit, rows, ratio, tileWidth, tileHeight, gap: safeGap,
      gridWidth: columnsLimit * tileWidth + (columnsLimit - 1) * safeGap,
      gridHeight: rows * tileHeight + (rows - 1) * safeGap,
      offsetX: 0, offsetY: 0, overflow: true,
    }
  }

  const { area: _area, empty: _empty, distance: _distance, ...layout } = best
  void _area
  void _empty
  void _distance
  return {
    ...layout,
    offsetX: Math.max(0, (width - layout.gridWidth) / 2),
    offsetY: Math.max(0, (height - layout.gridHeight) / 2),
  }
}
