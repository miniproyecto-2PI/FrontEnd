/**
 * Detecta un despliegue nuevo mientras la app sigue abierta.
 *
 * Vite cambia el nombre del bundle en cada build, así que si el index.html del
 * servidor apunta a otro script de entrada, el usuario está viendo una versión
 * anterior. En ese caso se recarga una sola vez para no dejarlo con la interfaz
 * vieja hasta que lo haga a mano.
 */

const RELOAD_KEY = 'estudiemos:version-recargada'

/** Devuelve el src del script de entrada (`<script type="module" src=…>`). */
export function entryScript(html: string): string | null {
  for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) {
    if (!/\btype=["']module["']/i.test(tag)) continue
    const src = tag.match(/\bsrc=["']([^"']+)["']/i)
    if (src) return src[1]
  }
  return null
}

/** Rutas de una sala concreta, donde puede haber una videollamada activa. */
export function isRoomPath(pathname: string): boolean {
  return /^\/salas\/[^/]+/i.test(pathname)
}

/** Decide si conviene recargar sin interrumpir una llamada en curso. */
export function shouldReload(current: string | null, next: string | null, options: {
  pathname: string
  hasBeenActive: boolean
  visible: boolean
  reloadedFor: string | null
}): boolean {
  if (!current || !next || current === next) return false
  if (options.reloadedFor === next) return false
  if (!options.visible) return false
  // Si la persona ya interactuó y está dentro de una sala, recargar cortaría
  // la videollamada; en ese caso se conserva la versión actual.
  if (options.hasBeenActive && isRoomPath(options.pathname)) return false
  return true
}

/**
 * Comprueba la versión al cargar y cada vez que la pestaña vuelve a estar
 * visible (incluido el regreso desde la caché de retroceso). Devuelve una
 * función para dejar de escuchar.
 */
export function watchForNewVersion(): () => void {
  if (import.meta.env.DEV) return () => {}

  const current = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src') ?? null
  if (!current) return () => {}
  let checking = false

  async function check() {
    if (checking || document.visibilityState !== 'visible') return
    checking = true
    try {
      const response = await fetch('/index.html', { cache: 'no-store', headers: { Accept: 'text/html' } })
      if (!response.ok) return
      const next = entryScript(await response.text())
      let reloadedFor: string | null = null
      try { reloadedFor = sessionStorage.getItem(RELOAD_KEY) } catch { /* almacenamiento bloqueado */ }
      const reload = shouldReload(current, next, {
        pathname: window.location.pathname,
        hasBeenActive: navigator.userActivation?.hasBeenActive ?? true,
        visible: true,
        reloadedFor,
      })
      if (!reload) return
      // Evita un bucle si, aun recargando, el navegador sigue sirviendo el HTML anterior.
      try { sessionStorage.setItem(RELOAD_KEY, next!) } catch { /* almacenamiento bloqueado */ }
      window.location.reload()
    } catch {
      // Sin conexión: se vuelve a comprobar cuando la pestaña esté visible.
    } finally {
      checking = false
    }
  }

  const onVisible = () => { if (document.visibilityState === 'visible') void check() }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('pageshow', onVisible)
  void check()

  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('pageshow', onVisible)
  }
}
