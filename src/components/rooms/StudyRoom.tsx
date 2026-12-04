import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useRoomChat } from '../../hooks/useRoomChat'
import { useRoomRealtime } from '../../hooks/useRoomRealtime'
import { ApiError } from '../../services/apiErrors'
import { getRoom } from '../../services/roomService'
import type { Room, Participant } from '../../services/roomService'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { MediaIcon, ParticipantTile } from './ParticipantTile'
import { useLocalMedia } from '../../hooks/useLocalMedia'
import { mediaOff } from '../../services/roomMedia'
import { CopyRoomIdButton } from './CopyRoomIdButton'
import { ManageRoomDialog, RoomManagementButtons } from './ManageRoomDialog'
import type { ManageRoomAction } from './ManageRoomDialog'
import { RoomChat } from './RoomChat'
import { RoomCreatedNotice } from './RoomCreatedNotice'
import { useAnnouncer } from '../ui/LiveAnnouncer'

const desktopQuery = '(min-width: 768px)'

function subscribeToLayout(callback: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}

const chatIcon = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
  <path d="M8 10h8m-8 4h5m8-2a8 8 0 0 1-11.6 7.1L4 20l1-4.3A8 8 0 1 1 21 12Z" />
</svg>
const moreIcon = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
  <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
</svg>
const helpIcon = <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
  <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-12a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7m0 4h.01" />
</svg>
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
const modKey = isMac ? '⌘' : 'Ctrl'
/** Atajos con modificador (WCAG 2.1.4): los mismos que usan otras apps de videollamada. */
const shortcuts = {
  audio: { keys: 'Control+D Meta+D', label: `${modKey} + D` },
  video: { keys: 'Control+E Meta+E', label: `${modKey} + E` },
  chat: { keys: 'Alt+C', label: 'Alt + C' },
}
const layoutOptions = [
  ['auto', 'Auto'],
  ['focus', 'Foco'],
  ['mosaic', 'Mosaico'],
  ['portrait', 'Retrato'],
] as const

/** Aviso temporal: se muestra mientras el estado siga activo y se oculta solo. */
function useTransientFlag(active: boolean, delay: number): [boolean, () => void] {
  const [expired, setExpired] = useState(false)
  useEffect(() => {
    setExpired(false)
    if (!active) return
    const timer = window.setTimeout(() => setExpired(true), delay)
    return () => window.clearTimeout(timer)
  }, [active, delay])
  return [active && !expired, () => setExpired(true)]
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
  const [showCreatedNotice, setShowCreatedNotice] = useState(justCreated)
  const [showRenameNotice, setShowRenameNotice] = useState(false)
  const [dismissedMediaNotice, setDismissedMediaNotice] = useState('')
  const [removed, setRemoved] = useState(false)
  const [desktopChatOpen, setDesktopChatOpen] = useState(true)
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const actionTrigger = useRef<HTMLElement>(null)
  const moreMenu = useRef<HTMLDetailsElement>(null)
  const moreSummary = useRef<HTMLElement>(null)
  const helpButton = useRef<HTMLButtonElement>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const announce = useAnnouncer()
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
        setShowRenameNotice(true)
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
  const [expanded, setExpanded] = useState(false)
  const [layout, setLayout] = useState<'auto' | 'focus' | 'mosaic' | 'portrait'>('auto')
  const effectiveLayout = layout === 'auto' ? (people.length <= 2 ? 'focus' : 'mosaic') : layout
  const [sidePanel, setSidePanel] = useState<'chat' | 'people' | null>(null)
  const chatVisible = expanded ? sidePanel === 'chat' : desktop ? desktopChatOpen : mobileChatOpen
  // Keep the chat mounted while it animates out, then remove it so the
  // workspace can collapse back to its original layout.
  const [chatMounted, setChatMounted] = useState(chatVisible)
  const chatToggle = useRef<HTMLButtonElement>(null)
  const workspacePanel = sidePanel ?? (chatMounted && !chatVisible ? 'chat' : 'none')

  useLayoutEffect(() => {
    if (chatVisible) {
      setChatMounted(true)
      return
    }
    if (!chatMounted) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => setChatMounted(false), reduced ? 0 : 180)
    return () => window.clearTimeout(timer)
  }, [chatVisible, chatMounted])

  function closeMoreMenu() {
    if (!moreMenu.current?.open) return
    moreMenu.current.open = false
    moreSummary.current?.focus()
  }

  function toggleChat() {
    // Move focus out before the closing panel becomes inert.
    if (chatVisible) chatToggle.current?.focus()
    if (expanded) setSidePanel(chatVisible ? null : 'chat')
    else if (desktop) setDesktopChatOpen(!chatVisible)
    else setMobileChatOpen(!chatVisible)
  }

  function closeExpanded() {
    setExpanded(false)
    setSidePanel(null)
    setMobileChatOpen(false)
    requestAnimationFrame(() => moreSummary.current?.focus())
  }

  function toggleExpanded() {
    closeMoreMenu()
    if (expanded) {
      if (document.fullscreenElement === roomView.current) void document.exitFullscreen().catch(closeExpanded)
      else closeExpanded()
      return
    }
    setExpanded(true)
    // Keep the viewport layout on browsers that do not support element fullscreen.
    void roomView.current?.requestFullscreen?.().catch(() => {})
    requestAnimationFrame(() => moreSummary.current?.focus())
  }

  useEffect(() => {
    if (!expanded) return
    function onFullscreenChange() {
      if (!document.fullscreenElement) closeExpanded()
    }
    function onEscape(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== 'Escape' || document.fullscreenElement || document.querySelector('dialog[open], .av-volume[open], .room-more[open]')) return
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
    if (expanded) setSidePanel('chat')
    else if (desktop) setDesktopChatOpen(true)
    else setMobileChatOpen(true)
  }

  // Atajos de teclado: el listener se registra una vez y lee las acciones
  // vigentes desde una ref.
  const shortcutActions = useRef({ media: (_kind: 'audio' | 'video') => {}, chat: () => {} })
  // Con un atajo el foco no está en el botón, así que el lector no oye el
  // cambio: se anuncia el nuevo estado cuando llega.
  const announceMedia = useRef(false)
  useLayoutEffect(() => {
    shortcutActions.current = {
      media: (kind) => {
        if (local.pending || removed) return
        announceMedia.current = true
        local.toggle(kind)
      },
      chat: () => {
        if (removed) return
        announce(chatVisible ? 'Chat cerrado' : 'Chat abierto')
        toggleChat()
      },
    }
  })
  useEffect(() => {
    function onShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.shiftKey || document.querySelector('dialog[open]')) return
      const withMod = (event.ctrlKey || event.metaKey) && !event.altKey
      const withAlt = event.altKey && !event.ctrlKey && !event.metaKey
      const run = withMod && event.code === 'KeyD' ? () => shortcutActions.current.media('audio')
        : withMod && event.code === 'KeyE' ? () => shortcutActions.current.media('video')
        : withAlt && event.code === 'KeyC' ? shortcutActions.current.chat
        : null
      if (!run) return
      // Evita el «agregar a favoritos» (Ctrl+D) y la búsqueda (Ctrl+E) del navegador.
      event.preventDefault()
      run()
    }
    document.addEventListener('keydown', onShortcut)
    return () => document.removeEventListener('keydown', onShortcut)
  }, [])
  const mediaSeen = useRef(local.state)
  useEffect(() => {
    const previous = mediaSeen.current
    const { micEnabled: mic, cameraEnabled: cam } = local.state
    mediaSeen.current = local.state
    if (!announceMedia.current || (previous.micEnabled === mic && previous.cameraEnabled === cam)) return
    announceMedia.current = false
    announce([
      previous.micEnabled !== mic && (mic ? 'Micrófono encendido' : 'Micrófono apagado'),
      previous.cameraEnabled !== cam && (cam ? 'Cámara encendida' : 'Cámara apagada'),
    ].filter(Boolean).join('. '))
  }, [local.state, announce])

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => { document.title = `Sala ${room.name} | Estudiemos` }, [room.name])
  useEffect(() => { loadHistory.current = chat.loadHistory }, [chat.loadHistory])
  // Los avisos flotan y se ocultan solos para no quitarle altura a las cámaras.
  useEffect(() => {
    if (!showRenameNotice) return
    const timer = window.setTimeout(() => setShowRenameNotice(false), 5000)
    return () => window.clearTimeout(timer)
  }, [showRenameNotice])
  useEffect(() => {
    if (!local.message) {
      setDismissedMediaNotice('')
      return
    }
    const timer = window.setTimeout(() => setDismissedMediaNotice(local.message), 10_000)
    return () => window.clearTimeout(timer)
  }, [local.message])
  const [showReconnecting, dismissReconnecting] = useTransientFlag(realtime.connection === 'reconnecting', 7000)
  const [showConnectionError, dismissConnectionError] = useTransientFlag(realtime.connection === 'error', 9000)
  const showMediaNotice = Boolean(local.message) && dismissedMediaNotice !== local.message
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
  const exit = <Link className="study-exit room-leave gap-2" to="/panel" state={{ roomNotice: 'Saliste de la sala', roomNoticeName: room.name }}>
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
      {owner && showCreatedNotice && !permissionOpen && !removed && <RoomCreatedNotice roomId={room.id}
        onDismiss={() => { setShowCreatedNotice(false); heading.current?.focus() }} />}
      <header className="room-stage-bar">
        <div className="room-identity">
          <h1 ref={heading} tabIndex={-1}>{room.name}</h1>
          <div className="study-room-badges">
            {!owner && <span className="study-chip">Participante</span>}
            {realtime.connection === 'error' && !removed
              ? <button type="button" className="study-chip room-retry" onClick={realtime.retry}
                  title="Reintentar la conexión con la sala">Sin conexión · Reintentar</button>
              : <span role="status" className="study-chip" data-connected={connected}>
                  {expanded && connected ? `En vivo (${people.length})` : connectionLabel}
                </span>}
          </div>
        </div>
        <div className="room-header-actions">
          <CopyRoomIdButton roomId={room.id} roomName={room.name} showId />
          {!expanded && !permissionOpen && (!local.stream || local.message) && <Button variant="outline" disabled={local.pending}
            onClick={() => setPermissionOpen(true)}>Configurar dispositivos</Button>}
          {!expanded && <div className="study-room-actions">
            {owner && !joining && <RoomManagementButtons room={room} onAction={(next, trigger) => {
              actionTrigger.current = trigger
              setAction(next)
            }} />}
          </div>}
        </div>
      </header>
      <div className="study-room-workspace" data-panel={workspacePanel}>
        {(showRenameNotice || showReconnecting || showConnectionError || showMediaNotice) && <div className="room-notices">
          {showRenameNotice && <Alert variant="success" title="Sala actualizada" className="room-toast"
            onDismiss={() => setShowRenameNotice(false)}>Ahora se llama «{room.name}».</Alert>}
          {showReconnecting && <Alert variant="warning" role="alert" className="room-toast"
            onDismiss={dismissReconnecting}>Se perdió la conexión. Reconectando…</Alert>}
          {showConnectionError && <Alert title="No pudimos conectar con la sala" className="room-toast"
            onDismiss={dismissConnectionError}>
            {realtime.failure || 'El servicio en tiempo real no está disponible. Inténtalo de nuevo.'}
          </Alert>}
          {showMediaNotice && <Alert variant="info" title="Revisa tus dispositivos" className="room-toast"
            onDismiss={() => setDismissedMediaNotice(local.message)}>
            {local.message} Puedes seguir usando el chat.
          </Alert>}
        </div>}
        <div className="study-room-people" id="room-people-panel" data-visible={!chatMounted}>
          <section className="study-room-card study-participants" aria-labelledby="room-people-heading">
            <div className="room-view-tools"><h2 id="room-people-heading">Participantes {connected && <span className="study-chip">{realtime.participants.length}</span>}</h2></div>
            <p className="sr-only">Selecciona un recuadro para ver a esa persona en grande.</p>
            {joining && <div role="status">
              <span className="sr-only">Cargando participantes…</span>
              <div className="study-people-list" aria-hidden="true">
                {[0, 1].map((item) => <div key={item} className="study-person-skeleton rounded-xl bg-[#dbe7f0] motion-safe:animate-pulse" />)}
              </div>
            </div>}
            {!joining && !connected && <p className="text-sm text-[#424753]">La lista se actualizará cuando vuelva la conexión.</p>}
            {!joining && <ul aria-label="Participantes en la sala" className="av-grid" data-layout={effectiveLayout}
              style={{ '--room-secondary-rows': Math.max(1, people.length - 1) } as CSSProperties}>
              {people.map(person => {
                const own = person.uid === viewer.uid
                const peers = realtime.remotePeers.filter(p => p.uid === person.uid)
                const peer = peers.find(p => p.media.cameraEnabled || p.media.screenEnabled) ?? peers.find(p => p.media.micEnabled) ?? peers[0]
                return <ParticipantTile key={person.uid} person={person} own={own} host={person.uid === room.ownerId}
                  focused={effectiveLayout === 'focus' && person.uid === focusedUid} onFocusPerson={() => focusPerson(person.uid)}
                  stream={own ? local.stream : peer?.stream} media={own ? local.state : peer?.media ?? mediaOff}
                  status={peer?.status}/>
              })}
            </ul>}
          </section>
        </div>
        <div className="study-room-chat" id="room-chat-panel" hidden={!chatMounted}
          data-state={chatVisible ? 'open' : 'closing'} aria-hidden={!chatVisible} inert={!chatVisible}>
          <RoomChat chat={chat} author={viewer} connected={connected} send={realtime.send} visible={chatVisible}
            onUnreadChange={setUnread} onClose={toggleChat} />
        </div>
        {expanded && sidePanel === 'people' && <aside className="room-roster study-room-card" aria-label="Lista de participantes">
          <h2>Participantes ({people.length})</h2>
          {people.map(person => <button key={person.uid} className="study-exit" onClick={() => focusPerson(person.uid)}>
            {person.name}{person.uid === viewer.uid && ' (Tú)'}{person.uid === room.ownerId && ' · Anfitrión'}
          </button>)}
        </aside>}
      </div>
      <nav className="room-stage-controls" aria-label="Controles de la sala">
        {(['audio', 'video'] as const).map(kind => {
          const enabled = kind === 'audio' ? local.state.micEnabled : local.state.cameraEnabled
          const device = kind === 'audio' ? 'Micrófono' : 'Cámara'
          return <button key={kind} type="button" className="study-exit room-media-toggle" aria-label={device}
            aria-pressed={enabled} title={`${enabled ? 'Desactivar' : 'Activar'} ${device.toLowerCase()} (${shortcuts[kind].label})`}
            aria-keyshortcuts={shortcuts[kind].keys}
            disabled={local.pending} onClick={() => local.toggle(kind)}>
            <MediaIcon kind={kind} off={!enabled}/>
          </button>
        })}
        <button ref={chatToggle} type="button" className="study-exit room-chat-toggle" aria-controls="room-chat-panel" aria-pressed={chatVisible}
          aria-label={unread > 0 ? `Chat, ${unread} ${unread === 1 ? 'mensaje sin leer' : 'mensajes sin leer'}` : 'Chat'}
          title={`Abrir o cerrar el chat (${shortcuts.chat.label})`} aria-keyshortcuts={shortcuts.chat.keys}
          onClick={toggleChat}>
          {chatIcon}<span>Chat</span>
          {unread > 0 && <span className="room-unread" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
        </button>
        <details ref={moreMenu} className="room-more"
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
              event.currentTarget.open = false
              moreSummary.current?.focus()
            }
          }}>
          <summary ref={moreSummary} className="study-exit room-more-trigger" aria-label="Más opciones de la sala" title="Más opciones">
            {moreIcon}
          </summary>
          <div className="room-more-panel" role="menu" aria-label="Más opciones de la sala"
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
            <p className="room-more-label">Diseño</p>
            {layoutOptions.map(([mode, label]) => (
              <button key={mode} type="button" role="menuitemradio" aria-checked={layout === mode}
                className="room-more-option" onClick={() => { setLayout(mode); closeMoreMenu() }}>{label}</button>
            ))}
            <span className="room-more-separator" role="presentation" />
            <button type="button" role="menuitem" className="room-more-option room-more-action"
              onClick={toggleExpanded}>
              <svg className="room-more-icon" aria-hidden="true" width="14" height="14" viewBox="0 0 24 24"
                fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {expanded
                  ? <path d="M9 3H3v6m18 0V3h-6M3 15v6h6m12-6v6h-6" />
                  : <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />}
              </svg>
              {expanded ? 'Salir de pantalla completa' : 'Pantalla completa'}
            </button>
          </div>
        </details>
        <button ref={helpButton} type="button" className="study-exit room-media-toggle" aria-label="Ayuda"
          aria-haspopup="dialog" title="Ayuda y atajos de teclado" onClick={() => setHelpOpen(true)}>{helpIcon}</button>
        {expanded && <button type="button" className="study-exit" aria-pressed={sidePanel === 'people'}
          onClick={() => setSidePanel(sidePanel === 'people' ? null : 'people')}>Participantes ({people.length})</button>}
        {exit}
      </nav>
      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Ayuda de la sala" returnFocusRef={helpButton} closeOnBackdrop>
        <div className="room-help">
          <h3>Invita a tu grupo</h3>
          <p>Comparte el ID de la sala. Tu grupo lo escribe en su panel, en «ID de la sala para unirte».</p>
          <div className="room-help-code">
            <code>{room.id}</code>
            <CopyRoomIdButton roomId={room.id} roomName={room.name} />
          </div>
          <h3>Atajos de teclado</h3>
          <dl className="room-shortcuts">
            <div><dt><kbd>{modKey}</kbd> + <kbd>D</kbd></dt><dd>Activar o desactivar el micrófono</dd></div>
            <div><dt><kbd>{modKey}</kbd> + <kbd>E</kbd></dt><dd>Activar o desactivar la cámara</dd></div>
            <div><dt><kbd>Alt</kbd> + <kbd>C</kbd></dt><dd>Abrir o cerrar el chat</dd></div>
            <div><dt><kbd>Enter</kbd></dt><dd>Enviar el mensaje del chat</dd></div>
            <div><dt><kbd>Mayús</kbd> + <kbd>Enter</kbd></dt><dd>Nueva línea en el mensaje</dd></div>
            <div><dt><kbd>Esc</kbd></dt><dd>Cerrar menús y salir de pantalla completa</dd></div>
          </dl>
        </div>
      </Dialog>
      {owner && action && <ManageRoomDialog action={action} returnFocusRef={actionTrigger.current?.isConnected ? actionTrigger : heading}
        onClose={() => setAction(undefined)} onSaved={(updated) => { setRoom(updated); setShowRenameNotice(true) }}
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
