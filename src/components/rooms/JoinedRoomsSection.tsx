import { useEffect, useRef, useState } from 'react'
import { ApiError } from '../../services/apiErrors'
import { getRoom } from '../../services/roomService'
import { forgetJoinedRoom, listJoinedRooms, refreshJoinedRoom } from '../../services/joinedRooms'
import type { JoinedRoom } from '../../services/joinedRooms'
import { useAnnouncer } from '../ui/LiveAnnouncer'
import { RoomCard } from './RoomCard'

/**
 * E2-03 · «Salas a las que te uniste»: quien entra con un ID puede volver con un clic.
 * Se muestran al instante desde este navegador y se confirman con GET /api/rooms/:id:
 * las salas eliminadas (404) salen de la lista y los nombres se actualizan.
 */
export function JoinedRoomsSection({ uid }: { uid: string }) {
  const announce = useAnnouncer()
  const [rooms, setRooms] = useState<JoinedRoom[]>(() => listJoinedRooms(uid))
  const [removedCount, setRemovedCount] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    const stored = listJoinedRooms(uid)
    setRooms(stored)
    void Promise.all(stored.map(async (item) => {
      try {
        const room = await getRoom(item.id, controller.signal)
        if (room.ownerId === uid) {
          forgetJoinedRoom(uid, item.id)
          return 'gone'
        }
        refreshJoinedRoom(uid, room)
        return 'ok'
      } catch (error) {
        if (error instanceof ApiError && (error.status === 404 || error.code === 'ROOM_NOT_FOUND')) {
          forgetJoinedRoom(uid, item.id)
          return 'gone'
        }
        return 'ok' // Sin conexión o error temporal: se conserva y se vuelve a revisar luego.
      }
    })).then((results) => {
      if (controller.signal.aborted) return
      setRooms(listJoinedRooms(uid))
      setRemovedCount(results.filter((result) => result === 'gone').length)
    })
    return () => controller.abort()
  }, [uid])

  if (rooms.length === 0) {
    return (
      <section aria-labelledby="joined-rooms-heading" className="mx-auto mt-14 max-w-[1000px]">
        <h2 id="joined-rooms-heading" className="mb-4 border-b border-[#C2C6D5] pb-4 text-2xl font-semibold text-[#001E2D] font-['Plus_Jakarta_Sans',sans-serif]">
          Salas a las que te uniste
        </h2>
        <p className="rounded-xl bg-[#EAF5FF] px-4 py-3 text-sm text-[#424753]">
          {removedCount > 0
            ? 'Las salas a las que te habías unido ya no existen: sus anfitriones las eliminaron.'
            : 'Cuando entres a una sala de otra persona con su ID o su enlace, aparecerá aquí para que vuelvas con un clic.'}
        </p>
      </section>
    )
  }

  return (
    <section aria-labelledby="joined-rooms-heading" className="mx-auto mt-14 max-w-[1000px]">
      <div className="mb-6 flex items-center gap-3 border-b border-[#C2C6D5] pb-4">
        <h2 ref={heading} tabIndex={-1} id="joined-rooms-heading" className="text-2xl font-semibold text-[#001E2D] font-['Plus_Jakarta_Sans',sans-serif]">
          Salas a las que te uniste
        </h2>
        <span className="rounded-full bg-[#D6E3F2] px-2.5 py-0.5 text-sm font-semibold text-[#0B2540]">
          {rooms.length}
          <span className="sr-only">{rooms.length === 1 ? ' sala' : ' salas'}</span>
        </span>
      </div>
      <p className="-mt-2 mb-6 text-sm text-[#424753]">Se guardan en este navegador.</p>
      <ul className="grid grid-cols-1 gap-6 md:grid-cols-2" aria-labelledby="joined-rooms-heading">
        {rooms.map((room) => (
          <li key={room.id} className="flex">
            <div className="flex w-full [&>article]:w-full">
              <RoomCard role="guest" room={room} actions={
                <button type="button"
                  className="inline-flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-[#1f4e79] underline-offset-4 hover:underline"
                  aria-label={`Quitar «${room.name}» de esta lista`}
                  onClick={() => {
                    forgetJoinedRoom(uid, room.id)
                    setRooms(listJoinedRooms(uid))
                    announce(`Quitaste «${room.name}» de tu lista. Puedes volver a entrar con su ID.`)
                    requestAnimationFrame(() => heading.current?.focus())
                  }}>
                  Quitar de la lista
                </button>
              } />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
