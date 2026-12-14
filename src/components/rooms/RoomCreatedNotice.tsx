import { useState } from 'react'
import { useHref } from 'react-router-dom'
import { copyText } from '../../utils/copyText'
import { Button } from '../ui/Button'

const copyIcon = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
  <rect x="9" y="9" width="11" height="11" rx="2" />
  <path strokeLinecap="round" d="M5 15V5a1 1 0 0 1 1-1h10" />
</svg>

export function RoomCreatedNotice({ roomId, onDismiss }: { roomId: string; onDismiss: () => void }) {
  const href = useHref(`/salas/${encodeURIComponent(roomId)}`)
  const link = new URL(href, window.location.origin).href
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle')

  async function copyLink() {
    setCopyState(await copyText(link) ? 'copied' : 'failed')
  }

  return (
    <div className="fixed inset-x-3 top-3 z-50 mx-auto grid max-w-[34rem] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl border border-[#C2C6D5] bg-white px-3 py-2 shadow-lg sm:inset-s-auto sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
      <span aria-hidden="true" className="grid size-8 place-items-center rounded-lg bg-[#EAF5FF] text-[#1f4e79]">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" /><path d="m8.5 12 2.5 2.5 4.5-5" />
        </svg>
      </span>
      <div role="status" className="text-sm text-[#424753]">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#00375e]">
          <strong>¡Tu sala está lista para estudiar!</strong>
          <code className="rounded-full bg-[#EAF5FF] px-2 py-0.5 text-xs tracking-wide">{roomId}</code>
        </div>
        <p>Comparte el código (se escribe en el panel) o el enlace (abre la sala directamente).</p>
      </div>
      <div className="col-start-2 row-start-2 sm:col-start-3 sm:row-start-1">
        <Button size="sm" icon={copyIcon} onClick={() => void copyLink()}>
          {copyState === 'copied' ? 'Enlace copiado' : 'Copiar enlace'}
        </Button>
        <span role="status" className="sr-only">{copyState === 'copied' && 'Enlace copiado al portapapeles.'}</span>
      </div>
      <Button size="sm" variant="ghost" aria-label="Cerrar aviso" className="col-start-3 row-start-1 sm:col-start-4" onClick={onDismiss}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </Button>
      {copyState === 'failed' && <div className="col-start-2 col-end-[-1] text-sm text-[#424753]">
        <label htmlFor="room-invitation-link" role="alert">No pudimos copiar el enlace. Cópialo manualmente.</label>
        <input id="room-invitation-link" readOnly value={link} onFocus={(event) => event.currentTarget.select()}
          className="mt-1 w-full rounded-md border border-[#C2C6D5] px-2 py-1" />
      </div>}
    </div>
  )
}
