import { useLayoutEffect, useState } from 'react'
import type { RefObject } from 'react'

export interface ElementSize {
  width: number
  height: number
}

/**
 * Mide el contenedor con ResizeObserver. Se usa en lugar de `window.resize`
 * para reaccionar a la rotación, a los cambios de la barra de controles y al
 * panel de chat, sin provocar saltos.
 */
export function useElementSize(ref: RefObject<HTMLElement | null>): ElementSize {
  const [size, setSize] = useState<ElementSize>({ width: 0, height: 0 })

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    function measure(width: number, height: number) {
      setSize(current => (
        Math.abs(current.width - width) < 0.5 && Math.abs(current.height - height) < 0.5
          ? current : { width, height }
      ))
    }
    measure(element.clientWidth, element.clientHeight)
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(entries => {
      const entry = entries[0]
      if (!entry) return
      const box = entry.contentBoxSize?.[0]
      measure(box?.inlineSize ?? entry.contentRect.width, box?.blockSize ?? entry.contentRect.height)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])

  return size
}
