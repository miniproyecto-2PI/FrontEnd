import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useRoomChat } from '../../hooks/useRoomChat'
import { useRoomRealtime } from '../../hooks/useRoomRealtime'
import { ApiError } from '../../services/apiErrors'
import { getRoom } from '../../services/roomService'
import type { Room, Participant } from '../../services/roomService'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ParticipantTile } from './ParticipantTile'
import { useLocalMedia } from '../../hooks/useLocalMedia'
import { mediaOff } from '../../services/roomMedia'
import { CopyRoomIdButton } from './CopyRoomIdButton'
import { ManageRoomDialog, RoomManagementButtons } from './ManageRoomDialog'
import type { ManageRoomAction } from './ManageRoomDialog'
import { HostBadge } from './RoomCard'
import { RoomChat } from './RoomChat'

const desktopQuery = '(min-width: 768px)'

function subscribeToLayout(callback: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

export function StudyRoom({ initialRoom, viewer, justCreated, onMissing }: {
  initialRoom: Room
  viewer: Participant
  justCreated: boolean
  onMissing: () => void
}) {
  const navigate = useNavigate()
  const [room, setRoom] = useState(initialRoom)
  const [action, setAction] = useState<ManageRoomAction>()
  const [notice, setNotice] = useState(justCreated ? '¡Tu sala está lista para estudiar!' : '')
  const [removed, setRemoved] = useState(false)
  const [tab, setTab] = useState<'chat' | 'participants'>('participants')
  const heading = useRef<HTMLHeadingElement>(null)
  const [infoOpen, setInfoOpen] = useState(false)
  const infoTrigger = useRef<HTMLButtonElement>(null)
  const actionTrigger = useRef<HTMLElement>(null)
  const chatTab = useRef<HTMLButtonElement>(null)
  const peopleTab = useRef<HTMLButtonElement>(null)
  const desktop = useSyncExternalStore(subscribeToLayout, () => window.matchMedia(desktopQuery).matches)
  const owner = Boolean(viewer.uid) && viewer.uid === room.ownerId
  const ownDeletion = useRef(false)
  const local = useLocalMedia()
  const promptKey = 'estudiemos:media-intro:' + viewer.uid
  const [permissionOpen, setPermissionOpen] = useState(() => {
    try { return localStorage.getItem(promptKey) !== 'seen' }
    catch { return true }
  })
  function rememberMediaPrompt() {
    try { localStorage.setItem(promptKey, 'seen') }
    catch { /* The room still works when the browser disables storage. */ }
  }
  const chat = useRoomChat(room.id)
  const loadHistory = useRef(chat.loadHistory)

  function returnToPanel(roomNotice: string) {
    navigate('/panel', { replace: true, state: { roomNotice, roomNoticeName: room.name } })
  }

  const realtime = useRoomRealtime(room.id, {
    onMessage: chat.receive,
    onRename: (name) => {
      if (name !== room.name) {
        setRoom((current) => ({ ...current, name }))
        setNotice('Sala actualizada')
      }
    },
    onDelete: (duringJoin) => {
      if (ownDeletion.current) return
      if (duringJoin && !realtime.generation) onMissing()
      else {
        setAction(undefined)
        setRemoved(true)
      }
    },
  })

  const { setLocal } = realtime
  useEffect(() => { setLocal(local.stream, local.state) }, [setLocal, local.stream, local.state])
  const { stop } = local
  useEffect(() => { if (removed) stop() }, [removed, stop])
  const people = realtime.participants.some(p => p.uid === viewer.uid)
    ? realtime.participants : [viewer, ...realtime.participants]
  const roomView = useRef<HTMLDivElement>(null)
  const expandButton = useRef<HTMLButtonElement>(null)
  const collapseButton = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [layout, setLayout] = useState<'focus' | 'mosaic'>('focus')
  const [sidePanel, setSidePanel] = useState<'chat' | 'people' | null>(null)

  function closeExpanded() {
    setExpanded(false)
    setSidePanel(null)
    setTab('participants')
    requestAnimationFrame(() => expandButton.current?.focus())
  }

  function toggleExpanded() {
    if (expanded) {
      if (document.fullscreenElement === roomView.current) void document.exitFullscreen().catch(closeExpanded)
      else closeExpanded()
      return
    }
    setExpanded(true)
    // Keep the viewport layout on browsers that do not support element fullscreen.
    void roomView.current?.requestFullscreen?.().catch(() => {})
    requestAnimationFrame(() => collapseButton.current?.focus())
  }

  useEffect(() => {
    if (!expanded) return
    function onFullscreenChange() {
      if (!document.fullscreenElement) closeExpanded()
    }
    function onEscape(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== 'Escape' || document.fullscreenElement || document.querySelector('dialog[open], .av-options[open]')) return
      closeExpanded()
    }
    const outside: Element[] = []
    for (let el: Element | null = roomView.current; el && el !== document.body; el = el.parentElement) {
      for (const sibling of Array.from(el.parentElement?.children ?? [])) {
        if (sibling !== el && !sibling.matches('[inert], [aria-live]')) {
          sibling.setAttribute('inert', '')
          outside.push(sibling)
        }
      }
    }
    document.addEventListener('fullscreenchange', onFullscreenChange)
    document.addEventListener('keydown', onEscape)
    return () => {
      outside.forEach(el => el.removeAttribute('inert'))
      document.removeEventListener('fullscreenchange', onFullscreenChange)
      document.removeEventListener('keydown', onEscape)
    }
  }, [expanded])

  const [selectedUid, setSelectedUid] = useState<string>()
  const focusedUid = people.find(person => person.uid === selectedUid)?.uid
    ?? people.find(person => person.uid === room.ownerId)?.uid
    ?? viewer.uid

  function focusPerson(uid: string) {
    setSelectedUid(uid)
    setLayout('focus')
    setSidePanel(null)
  }

  function continueWithChat() {
    rememberMediaPrompt()
    setPermissionOpen(false)
    if (local.pending) stop()
    setTab('chat')
    if (expanded) setSidePanel('chat')
  }

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => { document.title = `Sala ${room.name} | Estudiemos` }, [room.name])
  useEffect(() => { loadHistory.current = chat.loadHistory }, [chat.loadHistory])
  const canLoadHistory = realtime.generation > 0 || realtime.connection === 'error' || realtime.connection === 'reconnecting'
  useEffect(() => {
    if (canLoadHistory) void loadHistory.current()
  }, [realtime.generation, canLoadHistory])
  useEffect(() => {
    if (!removed) return
    const timer = window.setTimeout(() => returnToPanel('El anfitrión eliminó la sala'), 6500)
    return () => window.clearTimeout(timer)
  }, [removed, navigate])

  const connected = realtime.connection === 'connected' && !removed
  const verifyWhileOffline = realtime.connection === 'error' || realtime.connection === 'reconnecting'

  useEffect(() => {
    if (!verifyWhileOffline || removed) return
    const controller = new AbortController()
    let timer: number | undefined
    async function verifyRoom() {
      try {
        await getRoom(room.id, controller.signal)
      } catch (error) {
        if (!controller.signal.aborted && !ownDeletion.current && error instanceof ApiError
          && (error.status === 404 || error.code === 'ROOM_NOT_FOUND')) {
          setAction(undefined)
          setRemoved(true)
          return
        }
      }
      if (!controller.signal.aborted) timer = window.setTimeout(() => void verifyRoom(), 15_000)
    }
    void verifyRoom()
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [room.id, verifyWhileOffline, removed])
  const connectionLabel = {
    joining: 'Entrando…',
    connected: 'Conectado',
    reconnecting: 'Reconectando…',
    error: 'Sin conexión',
  }[realtime.connection]

  const joining = realtime.connection === 'joining'
  const exit = <Link className="study-exit gap-2" to="/panel" state={{ roomNotice: 'Saliste de la sala', roomNoticeName: room.name }}>
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 3H5a2 2 0 00-2 2v14a2 2 0 002 2h4m5-4 5-5-5-5m5 5H8" />
    </svg>
    Salir de la sala
  </Link>

  return (
    <div ref={roomView} className="room-session" data-expanded={expanded}>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{realtime.announcement}</p>
      <Dialog open={permissionOpen && !removed} onClose={continueWithChat} hideClose
        title={local.pending ? 'Pidiendo permiso…' : 'Permitir cámara y micrófono'}
        description={local.pending ? 'Responde a la solicitud de tu navegador.' : 'Activa tu cámara y micrófono para que tu grupo te vea y te escuche.'}>
        <div className="flex flex-wrap gap-2">
          <Button disabled={local.pending} onClick={async () => { rememberMediaPrompt(); await local.enable(); setPermissionOpen(false) }}>Permitir</Button>
          <Button variant="outline" onClick={continueWithChat}>Continuar con el chat</Button>
        </div>
      </Dialog>
      {notice && <Alert variant="success" title={notice} onDismiss={() => setNotice('')}>
        {notice === 'Sala actualizada' ? `Ahora se llama «${room.name}».` : 'Comparte el ID con tu grupo para que se unan.'}
      </Alert>}
      {realtime.connection === 'reconnecting' && <Alert variant="warning" role="alert" className="flex-wrap items-center font-semibold"
        action={<Button variant="outline" size="sm" onClick={realtime.retry}>Reintentar ahora</Button>}>
        Se perdió la conexión. Reconectando…
      </Alert>}
      {realtime.connection === 'error' && <Alert title="No pudimos conectar con la sala"
        action={<Button variant="outline" onClick={realtime.retry}>Reintentar</Button>}>
        {realtime.failure || 'El servicio en tiempo real no está disponible. Inténtalo de nuevo.'}
      </Alert>}
      <div className="room-layout">
      <aside aria-label="Información y acciones de la sala" className="study-room-card study-room-info"
        onPointerEnter={event => { if (event.pointerType === 'mouse') setInfoOpen(true) }}
        onPointerLeave={event => {
          if (event.pointerType === 'mouse' && !event.currentTarget.querySelector('#room-info-details :focus')) setInfoOpen(false)
        }}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setInfoOpen(false) }}
        onKeyDown={event => {
          if (infoOpen && event.key === 'Escape') {
            setInfoOpen(false)
            infoTrigger.current?.focus()
          }
        }}>
        <h1 ref={heading} tabIndex={-1}><button type="button" ref={infoTrigger}
          aria-expanded={infoOpen} aria-controls="room-info-details"
          title="Mostrar u ocultar la información de la sala" onClick={() => setInfoOpen(open => !open)}>
          {room.name}
        </button></h1>
        {exit}
        <div id="room-info-details" hidden={!infoOpen}>
          <div className="study-room-badges flex flex-wrap items-center gap-2">
            {owner ? <HostBadge /> : <span className="study-chip">Participante</span>}
            <span role="status" className="study-chip" data-connected={connected}>{connectionLabel}</span>
          </div>
          <div className="study-room-code">
            <p>ID de la sala: <code>{room.id}</code></p>
            <CopyRoomIdButton roomId={room.id} roomName={room.name} />
          </div>
          <div className="study-room-actions">
            {owner && !joining && <RoomManagementButtons room={room} onAction={(next, trigger) => {
              actionTrigger.current = trigger
              setAction(next)
            }} />}
          </div>
        </div>
      </aside>
      <div className="study-room-tabs" role="tablist" aria-label="Zonas de la sala"
        onKeyDown={(event) => {
          const keyboardTab = { ArrowLeft: tab === 'chat' ? 'participants' : 'chat',
            ArrowRight: tab === 'chat' ? 'participants' : 'chat', Home: 'chat', End: 'participants' } as const
          const next = keyboardTab[event.key as keyof typeof keyboardTab]
          if (!next) return
          event.preventDefault()
          setTab(next)
          const nextTab = next === 'chat' ? chatTab : peopleTab
          nextTab.current?.focus()
        }}>
        <button ref={chatTab} type="button" id="room-chat-tab" role="tab" aria-controls="room-chat-panel"
          aria-selected={tab === 'chat'} tabIndex={tab === 'chat' ? 0 : -1} onClick={() => setTab('chat')}>Chat</button>
        <button ref={peopleTab} type="button" id="room-people-tab" role="tab" aria-controls="room-people-panel"
          aria-selected={tab === 'participants'} tabIndex={tab === 'participants' ? 0 : -1}
          onClick={() => setTab('participants')}>Participantes{connected ? ` (${realtime.participants.length})` : ''}</button>
      </div>
      {expanded && <header className="room-stage-bar">
        <span className="study-chip" data-connected={connected}>{connected ? 'En vivo' : connectionLabel} ({people.length})</span>
        <h1>{room.name}</h1>
        <span>ID: <code>{room.id}</code></span>
        <CopyRoomIdButton roomId={room.id} roomName={room.name}/>
        <button ref={collapseButton} className="study-exit" onClick={toggleExpanded}>Salir de pantalla completa</button>
      </header>}
      <div className="study-room-workspace" data-panel={sidePanel ?? 'none'}>
        <div className="study-room-people" id="room-people-panel" data-visible={tab === 'participants'}
          role={desktop ? undefined : 'tabpanel'} aria-labelledby={desktop ? undefined : 'room-people-tab'}>
          <section className="study-room-card study-participants" aria-labelledby="room-people-heading">
            <div className="room-view-tools"><h2 id="room-people-heading">Participantes {connected && <span className="study-chip">{realtime.participants.length}</span>}</h2>
              <div className="room-layout-switch" role="group" aria-label="Distribución de participantes">
                <button type="button" aria-pressed={layout === 'focus'} onClick={() => setLayout('focus')}>Foco</button>
                <button type="button" aria-pressed={layout === 'mosaic'} onClick={() => setLayout('mosaic')}>Mosaico</button>
              </div>
              {!expanded && <button ref={expandButton} className="study-exit" onClick={toggleExpanded}>Pantalla completa</button>}
            </div>
            <p className="room-layout-help">Selecciona un recuadro para ver a esa persona en grande.</p>
            {joining && <div role="status">
              <span className="sr-only">Cargando participantes…</span>
              <div className="study-people-list" aria-hidden="true">
                {[0, 1].map((item) => <div key={item} className="study-person-skeleton rounded-xl bg-[#dbe7f0] motion-safe:animate-pulse" />)}
              </div>
            </div>}
            {!joining && !connected && <p className="text-sm text-[#424753]">La lista se actualizará cuando vuelva la conexión.</p>}
            {local.message && <Alert title="Revisa tus dispositivos">{local.message} Puedes seguir usando el chat.</Alert>}
            {!permissionOpen && (!local.stream || local.message) && <Button variant="outline" disabled={local.pending} onClick={() => setPermissionOpen(true)}>
              {local.pending ? 'Pidiendo permiso…' : 'Configurar cámara y micrófono'}
            </Button>}
            {!joining && <ul aria-label="Participantes en la sala" className="av-grid" data-layout={layout}>
              {people.map(person => {
                const own = person.uid === viewer.uid
                const peers = realtime.remotePeers.filter(p => p.uid === person.uid)
                const peer = peers.find(p => p.media.cameraEnabled || p.media.screenEnabled) ?? peers.find(p => p.media.micEnabled) ?? peers[0]
                return <ParticipantTile key={person.uid} person={person} own={own} host={person.uid === room.ownerId}
                  focused={layout === 'focus' && person.uid === focusedUid} onFocusPerson={() => focusPerson(person.uid)}
                  stream={own ? local.stream : peer?.stream} media={own ? local.state : peer?.media ?? mediaOff}
                  status={peer?.status} pending={local.pending} toggle={local.toggle}/>
              })}
              {connected && !expanded && <li className="av-invite">
                <span>Invitar a la sala</span>
                <CopyRoomIdButton roomId={room.id} roomName={room.name}/>
              </li>}
            </ul>}
          </section>
        </div>
        <div className="study-room-chat" id="room-chat-panel" data-visible={tab === 'chat'}
          role={desktop ? undefined : 'tabpanel'} aria-labelledby={desktop ? undefined : 'room-chat-tab'}>
          <RoomChat chat={chat} author={viewer} connected={connected} send={realtime.send} visible={expanded ? sidePanel === 'chat' : desktop || tab === 'chat'} />
        </div>
        {expanded && sidePanel === 'people' && <aside className="room-roster study-room-card" aria-label="Lista de participantes">
          <h2>Participantes ({people.length})</h2>
          {people.map(person => <button key={person.uid} className="study-exit" onClick={() => focusPerson(person.uid)}>
            {person.name}{person.uid === viewer.uid && ' (Tú)'}{person.uid === room.ownerId && ' · Anfitrión'}
          </button>)}
        </aside>}
      </div>
      </div>
      {expanded && <nav className="room-stage-controls" aria-label="Controles de la sala">
        <button className="study-exit" aria-controls="room-chat-panel" aria-pressed={sidePanel === 'chat'}
          onClick={() => setSidePanel(sidePanel === 'chat' ? null : 'chat')}>Chat</button>
        <button className="study-exit" aria-pressed={sidePanel === 'people'}
          onClick={() => setSidePanel(sidePanel === 'people' ? null : 'people')}>Participantes ({people.length})</button>
        {exit}
      </nav>}
      {owner && action && <ManageRoomDialog action={action} returnFocusRef={actionTrigger.current?.isConnected ? actionTrigger : heading}
        onClose={() => setAction(undefined)} onSaved={(updated) => { setRoom(updated); setNotice('Sala actualizada') }}
        onDeleteStart={() => { ownDeletion.current = true }}
        onDeleteFailure={() => { ownDeletion.current = false }}
        onDeleted={() => returnToPanel('Sala eliminada')} />}
      <Dialog open={removed} title="El anfitrión eliminó la sala" role="alertdialog"
        hideClose icon={<span className="grid size-12 place-items-center rounded-full bg-amber-50 text-amber-700">
          <svg className="size-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
          </svg>
        </span>}
        description={`«${room.name}» y su chat ya no existen. Te llevaremos a tu panel.`} onClose={() => returnToPanel('El anfitrión eliminó la sala')}>
        <Button fullWidth onClick={() => returnToPanel('El anfitrión eliminó la sala')}>Ir al panel</Button>
      </Dialog>
    </div>
  )
}
