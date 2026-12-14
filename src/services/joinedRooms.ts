import type { Room } from './roomService'

/**
 * E2-03 (evaluación heurística): salas a las que la persona entró sin ser la anfitriona.
 * La API solo lista las salas propias (GET /api/rooms), así que se recuerdan en este
 * navegador, por cuenta. Solo se guardan el ID, el nombre y las fechas: nada sensible.
 */
export interface JoinedRoom {
  id: string
  name: string
  ownerId: string
  createdAt: string
  joinedAt: string
}

const MAX_ROOMS = 12
const keyFor = (uid: string) => `estudiemos_joined_rooms:${uid}`

function isJoinedRoom(value: unknown): value is JoinedRoom {
  const room = value as Partial<JoinedRoom> | null
  return Boolean(room) && typeof room?.id === 'string' && typeof room.name === 'string'
    && typeof room.ownerId === 'string' && typeof room.joinedAt === 'string'
}

export function listJoinedRooms(uid: string): JoinedRoom[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(keyFor(uid)) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isJoinedRoom) : []
  } catch {
    return []
  }
}

function save(uid: string, rooms: JoinedRoom[]) {
  try {
    if (rooms.length) localStorage.setItem(keyFor(uid), JSON.stringify(rooms.slice(0, MAX_ROOMS)))
    else localStorage.removeItem(keyFor(uid))
  } catch {
    // Almacenamiento bloqueado o lleno: la lista es una ayuda, no un dato obligatorio.
  }
}

/** Guarda (o mueve al inicio) una sala ajena en la que la persona acaba de entrar. */
export function rememberJoinedRoom(uid: string, room: Room) {
  if (room.ownerId === uid) return
  const entry: JoinedRoom = {
    id: room.id, name: room.name, ownerId: room.ownerId, createdAt: room.createdAt, joinedAt: new Date().toISOString(),
  }
  save(uid, [entry, ...listJoinedRooms(uid).filter((item) => item.id !== room.id)])
}

/** Actualiza el nombre de una sala recordada (p. ej. si el anfitrión la renombró). */
export function refreshJoinedRoom(uid: string, room: Room) {
  save(uid, listJoinedRooms(uid).map((item) => item.id === room.id ? { ...item, name: room.name, createdAt: room.createdAt } : item))
}

export function forgetJoinedRoom(uid: string, roomId: string) {
  save(uid, listJoinedRooms(uid).filter((item) => item.id !== roomId))
}
