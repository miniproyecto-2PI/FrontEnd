import { useEffect, useId, useRef, useState } from 'react'
import { copyText } from '../../utils/copyText'
import { useAnnouncer } from '../ui/LiveAnnouncer'

type Copied = 'link' | 'id'

const inviteIcon = <svg aria-hidden="true" className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
  <circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6m-3-3h6" />
</svg>
const linkIcon = <svg aria-hidden="true" className="size-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
  <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" />
</svg>
const idIcon = <svg aria-hidden="true" className="size-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
  <rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" />
</svg>
const checkIcon = <svg aria-hidden="true" className="size-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round">
  <path d="M5 13l4 4L19 7" />
</svg>

export function roomLink(roomId: string) {
  return `${window.location.origin}/salas/${encodeURIComponent(roomId)}`
}

/**
 * U-P02-03 y U-P04-02: una sola acción «Invitar» para compartir la sala. La opción principal copia el
 * enlace (abre la sala directamente) y la alternativa copia el ID (se escribe en el panel). Cada opción
 * dice para qué sirve. Menú accesible: abre con clic, Enter o Espacio, se recorre con flechas e
 * Inicio/Fin y se cierra con Esc o al salir con Tab, devolviendo el foco al botón.
 */
export function InviteMenu({ roomId, roomName, placement = 'down', align = 'end', className = '' }: {
  roomId: string
  roomName: string
  placement?: 'up' | 'down'
  align?: 'start' | 'end'
  className?: string
}) {
  const announce = useAnnouncer()
  const menu = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  const fallback = useRef<HTMLInputElement>(null)
  const fallbackId = useId()
  const [copied, setCopied] = useState<Copied>()
  const [failed, setFailed] = useState<Copied>()
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => { if (failed) fallback.current?.select() }, [failed])

  function close() {
    if (!menu.current?.open) return
    menu.current.open = false
    summary.current?.focus()
  }

  async function copy(kind: Copied) {
    const ok = await copyText(kind === 'link' ? roomLink(roomId) : roomId)
    if (!ok) {
      setFailed(kind)
      announce(kind === 'link' ? 'No pudimos copiar el enlace. Selecciónalo y cópialo manualmente.'
        : 'No pudimos copiar el ID. Selecciónalo y cópialo manualmente.', 'assertive')
      return
    }
    setFailed(undefined)
    setCopied(kind)
    close()
    announce(kind === 'link' ? 'Enlace de la sala copiado. Quien lo abra entrará directamente a la sala.'
      : `ID copiado: ${roomId.split('').join(' ')}. Se escribe en el panel, en «Unirme con ID».`)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(undefined), 2500)
  }

  const option = 'flex w-full min-h-12 items-start gap-3 rounded-lg px-3 py-2 text-left text-[#1f4e79] hover:bg-[#EAF5FF] focus-visible:bg-[#EAF5FF]'

  return (
    <details ref={menu} className={`invite-menu group relative ${className}`}
      onToggle={(event) => {
        if (!event.currentTarget.open) { setFailed(undefined); return }
        const first = event.currentTarget.querySelector<HTMLElement>('[role=menuitem]')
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
      <summary ref={summary} aria-haspopup="menu"
        className={`inline-flex min-h-11 cursor-pointer list-none items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition-colors [&::-webkit-details-marker]:hidden ${
          copied ? 'border-[#005044] bg-[#e8f5ef] text-[#005044]'
            : 'border-[#1f4e79] bg-white text-[#1f4e79] hover:bg-[#D6E3F2] group-open:bg-[#D6E3F2]'}`}>
        {copied ? checkIcon : inviteIcon}
        <span>{copied === 'link' ? 'Enlace copiado' : copied === 'id' ? 'ID copiado' : 'Invitar'}</span>
        <span className="sr-only"> a la sala {roomName}</span>
        {!copied && <svg aria-hidden="true" className="size-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" /></svg>}
      </summary>
      <div role="menu" aria-label={`Invitar a la sala ${roomName}`}
        className={`absolute z-40 w-[min(19rem,calc(100vw-1.5rem))] rounded-xl border border-[#C2C6D5] bg-white p-1.5 text-sm shadow-[0_10px_30px_#001e2d26] ${
          placement === 'down' ? 'top-[calc(100%+0.4rem)]' : 'bottom-[calc(100%+0.4rem)]'} ${align === 'end' ? 'right-0' : 'left-0'}`}
        onKeyDown={(event) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]'))
          event.preventDefault()
          const index = items.indexOf(document.activeElement as HTMLElement)
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
            : event.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length
          items[next]?.focus()
        }}>
        <button type="button" role="menuitem" className={option} onClick={() => void copy('link')}>
          {linkIcon}
          <span className="flex flex-col">
            <strong className="font-semibold">Copiar enlace</strong>
            <span className="text-xs font-normal text-[#424753]">Abre la sala directamente. Ideal para el chat de tu grupo.</span>
          </span>
        </button>
        <button type="button" role="menuitem" className={option} onClick={() => void copy('id')}>
          {idIcon}
          <span className="flex flex-col">
            <strong className="font-semibold">Copiar ID <code className="font-mono tracking-wider">{roomId}</code></strong>
            <span className="text-xs font-normal text-[#424753]">Se escribe en el panel, en «Unirme con ID».</span>
          </span>
        </button>
        {failed && <div className="border-t border-[#DEF0FF] px-3 pb-1 pt-2 text-xs text-[#424753]">
          <label htmlFor={fallbackId} role="alert">No pudimos copiarlo. Selecciónalo y cópialo manualmente:</label>
          <input ref={fallback} id={fallbackId} readOnly value={failed === 'link' ? roomLink(roomId) : roomId}
            onFocus={(event) => event.currentTarget.select()}
            className="mt-1 w-full rounded-md border border-[#C2C6D5] px-2 py-1 font-mono text-sm text-[#001E2D]" />
        </div>}
      </div>
    </details>
  )
}
