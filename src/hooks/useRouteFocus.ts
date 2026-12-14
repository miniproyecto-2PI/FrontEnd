import { useEffect, useRef } from 'react'

const RETRIES_MS = [0, 150, 600, 1500]

/**
 * US-15 · Gestión del foco al cambiar de ruta (WCAG 2.4.3): después de navegar, el foco
 * pasa al encabezado principal de la nueva página para que el lector de pantalla la
 * anuncie y el teclado siga desde ahí. Se respeta el foco que la propia página haya
 * puesto dentro de su contenido (p. ej. el campo del ID en /salas/unirse). La primera
 * carga no se toca: ahí el primer Tab debe llegar a «Saltar al contenido».
 */
export function useRouteFocus(pathname: string, skip: boolean) {
  const firstRender = useRef(true)

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    if (skip) return
    let done = false
    const focusHeading = () => {
      if (done) return
      const main = document.getElementById('main-content')
      const active = document.activeElement
      if (main && active && active !== document.body && main.contains(active)) {
        done = true
        return
      }
      const heading = main?.querySelector<HTMLElement>('h1')
      if (!heading) return // La página todavía está cargando: se reintenta.
      if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1')
      heading.focus()
      done = true
    }
    const timers = RETRIES_MS.map((delay) => window.setTimeout(focusHeading, delay))
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [pathname, skip])
}
