import { useEffect, useRef, useState } from 'react'
import { copyText } from '../../utils/copyText'
import { useAnnouncer } from '../ui/LiveAnnouncer'

export interface CopyRoomIdButtonProps {
  roomId: string
  roomName: string
  showId?: boolean
  className?: string
  /** P03-02: 'link' copia el enlace que abre la sala directamente. */
  kind?: 'id' | 'link'
}

/**
 * "Copiar ID" (US-06): copia al portapapeles y confirma de forma visible ("ID copiado")
 * y por el anunciador central para lectores de pantalla.
 */
export function CopyRoomIdButton({ roomId, roomName, showId = false, className = '', kind = 'id' }: CopyRoomIdButtonProps) {
  const isLink = kind === 'link'
  const announce = useAnnouncer()
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const handleCopy = async () => {
    const ok = await copyText(isLink ? `${window.location.origin}/salas/${encodeURIComponent(roomId)}` : roomId)
    setState(ok ? 'copied' : 'failed')
    announce(
      ok
        ? isLink ? 'Enlace de la sala copiado. Quien lo abra entrará directamente a la sala.' : `ID copiado: ${roomId.split('').join(' ')}`
        : isLink ? 'No pudimos copiar el enlace. Comparte el ID de la sala.' : 'No pudimos copiar el ID. Selecciónalo y cópialo manualmente.',
      ok ? 'polite' : 'assertive'
    )
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), 2500)
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={isLink ? `Copiar enlace de la sala ${roomName}` : showId ? `Copiar ID ${roomId} de la sala ${roomName}` : `Copiar ID de la sala ${roomName}`}
      className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-semibold transition-colors ${
        state === 'copied'
          ? 'border-[#005044] bg-[#e8f5ef] text-[#005044]'
          : state === 'failed'
            ? 'border-[#BA1A1A] bg-white text-[#BA1A1A]'
            : 'border-[#C2C6D5] bg-white text-[#1f4e79] hover:border-[#1f4e79] hover:bg-[#D6E3F2]'
      } ${className}`}
    >
      {showId && <code>{roomId}</code>}
      {state === 'copied' ? (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.25} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      ) : isLink ? (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" />
        </svg>
      ) : (
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path strokeLinecap="round" d="M5 15V5a1 1 0 011-1h10" />
        </svg>
      )}
      {(!showId || state === 'failed') && <span>{state === 'copied' ? (isLink ? 'Enlace copiado' : 'ID copiado')
        : state === 'failed' ? 'No se copió' : isLink ? 'Copiar enlace' : 'Copiar ID'}</span>}
    </button>
  )
}
