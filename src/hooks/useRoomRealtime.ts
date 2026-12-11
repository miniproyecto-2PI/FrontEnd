import { useCallback, useEffect, useRef, useState } from 'react'
import { connectRoomMedia } from '../services/roomMedia'
import type { RemotePeer, MediaState } from '../services/roomMedia'
import { io } from 'socket.io-client'
import type { Socket } from 'socket.io-client'
import { currentToken, refreshAccessToken } from '../services/apiClient'
import type { ChatMessage, Participant } from '../services/roomService'
import { initialPresentations, updatePresentations } from '../utils/roomPresenters'
import type { Presenter } from '../utils/roomPresenters'

type Ack<T> = { ok: true; data: T } | { ok: false; error: { code: string } }
type RoomEvent = { roomId: string }
type PresenceEvent = RoomEvent & { participant: Participant }
type Connection = 'joining' | 'connected' | 'reconnecting' | 'error'

interface RoomEvents {
  'room:participants': (event: RoomEvent & { participants: Participant[] }) => void
  'room:user-joined': (event: PresenceEvent) => void
  'room:user-left': (event: PresenceEvent) => void
  'room:updated': (event: RoomEvent & { name: string }) => void
  'room:deleted': (event: RoomEvent) => void
  'room:error': (event: RoomEvent) => void
  'chat:message': (message: ChatMessage) => void
  'media:states': (event: RoomEvent & { presenters?: Presenter[]; presenter?: Presenter | null }) => void
  'room:peer-left': (event: RoomEvent & { peerId: string }) => void
  'room:peer-replaced': (event: RoomEvent & { previousPeerId: string; peer: { peerId: string } }) => void
  'screen:started': (event: RoomEvent & { presenter: Presenter }) => void
  'screen:stopped': (event: RoomEvent & { presenter: Presenter }) => void
}

interface ClientEvents {
  'room:join': (event: RoomEvent & { previousPeerId?: string }, acknowledge: (response: Ack<{ roomId: string }>) => void) => void
  'chat:send': (event: RoomEvent & { text: string; clientMessageId: string }, acknowledge: (response: Ack<{ id: string }>) => void) => void
  'screen:start': (event: RoomEvent, acknowledge: (response: Ack<{ presenting: boolean }>) => void) => void
  'screen:stop': (event: RoomEvent) => void
}

export function useRoomRealtime(roomId: string, handlers: {
  onMessage: (message: ChatMessage) => void
  onRename: (name: string) => void
  onDelete: (duringJoin: boolean) => void
}) {
  const mesh = useRef<ReturnType<typeof connectRoomMedia> | null>(null)
  const [remotePeers, setRemotePeers] = useState<RemotePeer[]>([])
  const [announcement, setAnnouncement] = useState('')
  const [presentations, setPresentations] = useState(() => initialPresentations())
  const callbacks = useRef(handlers)
  useEffect(() => { callbacks.current = handlers }, [handlers])
  const socketRef = useRef<Socket<RoomEvents, ClientEvents> | null>(null)
  const latestMedia = useRef<Parameters<ReturnType<typeof connectRoomMedia>['setLocal']> | null>(null)
  const joined = useRef(false)
  // Last socket id that joined the room. After a network drop the server lets
  // this id be replaced without announcing a departure (TS-10).
  const lastPeerId = useRef<string | undefined>(undefined)
  const [connection, setConnection] = useState<Connection>('joining')
  const [participants, setParticipants] = useState<Participant[]>([])
  const [generation, setGeneration] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState('')

  useEffect(() => {
    let active = true
    let refreshing = false
    let refreshed = false
    const url = import.meta.env.VITE_REALTIME_URL?.trim() || (import.meta.env.DEV ? 'http://localhost:4000' : '')
    const endpoint = URL.canParse(url) ? new URL(url) : null
    if (!endpoint || !['http:', 'https:'].includes(endpoint.protocol)
      || (window.location.protocol === 'https:' && endpoint.protocol !== 'https:')) {
      setFailure('La dirección del servicio en tiempo real falta o no es válida para este sitio.')
      setConnection('error')
      return
    }
    setFailure('')
    setPresentations(initialPresentations())
    setConnection('joining')
    lastPeerId.current = undefined
    const socket: Socket<RoomEvents, ClientEvents> = io(url, {
      autoConnect: false,
      timeout: 12_000,
      auth: (done: (payload: { token: string | null }) => void) => { void currentToken().then(
        (token) => { if (active) done({ token }) },
        () => { if (active) done({ token: null }) },
      ) },
    })
    socketRef.current = socket
    const session = connectRoomMedia(socket, roomId, setRemotePeers)
    mesh.current = session
    if (latestMedia.current) session.setLocal(...latestMedia.current)
    window.addEventListener('pagehide', session.leave)

    socket.on('connect', () => {
      const previousPeerId = lastPeerId.current && lastPeerId.current !== socket.id ? lastPeerId.current : undefined
      socket.timeout(12_000).emit('room:join', { roomId, ...(previousPeerId ? { previousPeerId } : {}) }, (timeout, ack) => {
        if (!active || !socket.connected) return
        if (timeout || !ack?.ok) {
          setFailure(timeout ? 'El servicio en tiempo real no confirmó el ingreso a la sala.' : 'El servicio en tiempo real rechazó el ingreso a la sala.')
          setConnection('error')
          if (!timeout && ack && !ack.ok && ack.error.code === 'ROOM_NOT_FOUND') callbacks.current.onDelete(true)
          return
        }
        joined.current = true
        lastPeerId.current = socket.id
        refreshed = false
        setGeneration((value) => value + 1)
        setConnection('connected')
      })
    })
    socket.on('disconnect', () => {
      joined.current = false
      // Presentations keep playing peer to peer while the socket reconnects;
      // `media:states` replaces them after joining again.
      if (active && !socket.active) setPresentations(initialPresentations())
      if (active) setConnection(socket.active ? 'reconnecting' : 'error')
    })
    socket.on('connect_error', (error: Error & { data?: { code?: string } }) => {
      if (!active) return
      if (socket.active) {
        setConnection('reconnecting')
      } else if (error.data?.code === 'UNAUTHENTICATED' && !refreshed && !refreshing) {
        refreshing = true
        refreshed = true
        void refreshAccessToken().then((token) => {
          refreshing = false
          if (!active) return
          if (token) socket.connect()
          else {
            setFailure('Tu sesión no pudo validarse para el chat. Vuelve a iniciar sesión.')
            setConnection('error')
          }
        })
      } else {
        setFailure(error.data?.code === 'UNAUTHENTICATED'
          ? 'Tu sesión no pudo validarse para el chat. Vuelve a iniciar sesión.'
          : 'El servicio en tiempo real no está disponible. Inténtalo de nuevo.')
        setConnection('error')
      }
    })
    socket.on('room:participants', (event) => {
      if (event.roomId === roomId) setParticipants(event.participants)
    })
    socket.on('room:user-joined', ({ roomId: id, participant }) => {
      if (id === roomId) setAnnouncement(participant.name + ' entró a la sala.')
      if (id === roomId) setParticipants((people) => [...people.filter((person) => person.uid !== participant.uid), participant])
    })
    socket.on('room:user-left', ({ roomId: id, participant }) => {
      if (id === roomId) setAnnouncement(participant.name + ' salió de la sala.')
      if (id === roomId) setParticipants((people) => people.filter((person) => person.uid !== participant.uid))
    })
    socket.on('room:updated', (event) => {
      if (event.roomId === roomId) callbacks.current.onRename(event.name)
    })
    socket.on('room:deleted', (event) => {
      if (event.roomId === roomId) callbacks.current.onDelete(false)
    })
    socket.on('room:error', (event) => {
      if (event.roomId === roomId) {
        joined.current = false
        setFailure('El servicio en tiempo real no pudo actualizar la sala. Inténtalo de nuevo.')
        setConnection('error')
      }
    })
    socket.on('chat:message', (message) => {
      if (message.roomId === roomId) callbacks.current.onMessage(message)
    })
    socket.on('media:states', (event) => {
      if (event.roomId !== roomId) return
      const next = initialPresentations(event)
      setPresentations(next)
      const remotePresenters = next.presenters.filter(item => item.peerId !== socket.id)
      if (remotePresenters.length) setAnnouncement(remotePresenters.map(item => item.name).join(', ') +
        (remotePresenters.length === 1 ? ' está presentando.' : ' están presentando.'))
    })
    socket.on('screen:started', (event) => {
      if (event.roomId !== roomId) return
      setPresentations(current => updatePresentations(current, { started: event.presenter }))
      if (event.presenter.peerId !== socket.id) setAnnouncement(event.presenter.name + ' está presentando.')
    })
    socket.on('screen:stopped', (event) => {
      if (event.roomId !== roomId) return
      setPresentations(current => updatePresentations(current, { stopped: event.presenter.peerId }))
      if (event.presenter.peerId !== socket.id) setAnnouncement(event.presenter.name + ' dejó de presentar.')
    })
    socket.on('room:peer-left', event => {
      if (event.roomId === roomId) setPresentations(current => updatePresentations(current, { stopped: event.peerId }))
    })
    socket.on('room:peer-replaced', event => {
      if (event.roomId !== roomId) return
      setPresentations(current => ({ ...current, presenters: current.presenters.map(presenter =>
        presenter.peerId === event.previousPeerId ? { ...presenter, peerId: event.peer.peerId } : presenter) }))
    })
    socket.connect()

    return () => {
      window.removeEventListener('pagehide', session.leave)
      session.leave()
      mesh.current = null
      active = false
      joined.current = false
      socketRef.current = null
      socket.removeAllListeners()
      socket.disconnect()
    }
  }, [roomId, attempt])

  async function send(text: string, clientMessageId: string): Promise<string> {
    const socket = socketRef.current
    if (!socket?.connected || !joined.current) throw new Error('Falta conexión con la sala.')
    const ack = await socket.timeout(8_000).emitWithAck('chat:send', { roomId, text, clientMessageId })
    if (!ack.ok) throw new Error(ack.error.code)
    return ack.data.id
  }

  const setLocal = useCallback((stream: MediaStream | null, state: MediaState, screen: MediaStreamTrack | null) => {
    latestMedia.current = [stream, state, screen]
    mesh.current?.setLocal(stream, state, screen)
  }, [])

  const startScreen = useCallback(async () => {
    const socket = socketRef.current
    if (!socket?.connected || !joined.current) throw new Error('Conéctate a la sala antes de presentar.')
    const ack = await socket.timeout(8000).emitWithAck('screen:start', { roomId })
    if (!ack.ok && ack.error.code === 'SCREEN_BUSY') throw new Error('Otra persona ya está presentando.')
    if (!ack.ok || !ack.data.presenting) throw new Error('La sala no pudo iniciar la presentación.')
  }, [roomId])

  const stopScreen = useCallback(() => {
    const socket = socketRef.current
    if (socket?.connected && joined.current) socket.emit('screen:stop', { roomId })
  }, [roomId])

  return { remotePeers, announcement, presentations, ownPeerId: socketRef.current?.id ?? lastPeerId.current, startScreen, stopScreen,
    setLocal, connection, failure, participants, generation, send, retry: () => setAttempt((value) => value + 1) }
}
