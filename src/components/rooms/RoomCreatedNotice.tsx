import { Button } from '../ui/Button'
import { InviteMenu } from './InviteMenu'

/** Aviso de sala creada. U-P02-03: compartir se hace con la misma acción «Invitar» de toda la sala. */
export function RoomCreatedNotice({ roomId, roomName, onDismiss }: { roomId: string; roomName: string; onDismiss: () => void }) {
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
        <p>Usa «Invitar» para enviar el enlace o el ID a tu grupo.</p>
      </div>
      <div className="col-start-2 row-start-2 sm:col-start-3 sm:row-start-1">
        <InviteMenu roomId={roomId} roomName={roomName} />
      </div>
      <Button size="sm" variant="ghost" aria-label="Cerrar aviso" className="col-start-3 row-start-1 sm:col-start-4" onClick={onDismiss}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </Button>
    </div>
  )
}
