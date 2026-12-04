import { useRef } from 'react'
import type { ReactNode, RefObject } from 'react'

/**
 * Menú desplegable de la sala sobre <details>: abre con clic, Enter o Espacio,
 * pone el foco en la primera opción, se recorre con flechas/Inicio/Fin y se
 * cierra con Esc o al salir con Tab, devolviendo el foco al botón.
 */
export function RoomMenu({ label, icon, menuLabel, placement = 'up', className = '', summaryClassName = '', summaryRef, children }: {
  /** Texto visible del botón. */
  label: ReactNode
  icon?: ReactNode
  /** Nombre accesible del menú (y del botón si el texto no basta). */
  menuLabel: string
  placement?: 'up' | 'down'
  className?: string
  summaryClassName?: string
  summaryRef?: RefObject<HTMLElement | null>
  /** Recibe `close` para cerrar el menú y devolver el foco al botón. */
  children: (close: () => void) => ReactNode
}) {
  const menu = useRef<HTMLDetailsElement>(null)
  const ownSummary = useRef<HTMLElement>(null)
  const summary = summaryRef ?? ownSummary

  function close() {
    if (!menu.current?.open) return
    menu.current.open = false
    summary.current?.focus()
  }

  return (
    <details ref={menu} className={`room-more ${className}`}
      onToggle={(event) => {
        if (!event.currentTarget.open) return
        const first = event.currentTarget.querySelector<HTMLElement>('[role^=menuitem]')
        requestAnimationFrame(() => first?.focus())
      }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}>
      <summary ref={summary} className={`study-exit room-more-trigger ${summaryClassName}`} aria-label={menuLabel} title={menuLabel}>
        {icon}{label}
      </summary>
      <div className="room-more-panel" data-placement={placement} role="menu" aria-label={menuLabel}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]'))
          if (!items.length) return
          event.preventDefault()
          const index = items.indexOf(document.activeElement as HTMLElement)
          const next = event.key === 'Home' ? 0
            : event.key === 'End' ? items.length - 1
            : event.key === 'ArrowDown' ? (index < 0 ? 0 : (index + 1) % items.length)
            : (index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length)
          items[next].focus()
        }}>
        {children(close)}
      </div>
    </details>
  )
}
