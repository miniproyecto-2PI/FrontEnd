import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useRoomChat } from '../../hooks/useRoomChat'
import { useRoomRealtime } from '../../hooks/useRoomRealtime'
import { useElementSize } from '../../hooks/useElementSize'
import { computeGridLayout } from '../../utils/gridLayout'
import type { GridOrientation } from '../../utils/gridLayout'
import { ApiError } from '../../services/apiErrors'
import { getRoom } from '../../services/roomService'
import type { Room, Participant } from '../../services/roomService'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { MediaIcon, ParticipantTile } from './ParticipantTile'
import { defaultRoomAudioSettings, RemoteAudio } from './RemoteAudio'
import type { RoomAudioSettings } from './RemoteAudio'
import type { useLocalMedia } from '../../hooks/useLocalMedia'
import { useScreenPresentation } from '../../hooks/useScreenPresentation'
import { mediaOff } from '../../services/roomMedia'
import { pickParticipantPeer } from '../../utils/participantPeer'
import { InviteMenu } from './InviteMenu'
import { ManageRoomDialog } from './ManageRoomDialog'
import type { ManageRoomAction } from './ManageRoomDialog'
import { RoomChat } from './RoomChat'
import { RoomCreatedNotice } from './RoomCreatedNotice'
import { RoomMenu } from './RoomMenu'
import { useAnnouncer } from '../ui/LiveAnnouncer'

const desktopQuery = '(min-width: 768px)'
const screenIcon = <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
  <path d="M3 4h18v13H3zM8 21h8m-4-4v4m-3-9 3-3 3 3m-3-3v5"/>
</svg>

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
const icon = (path: string, extra = '') => <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={extra}><path d={path} /></svg>
const layoutIcon = icon('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z')
const enterFullscreenIcon = icon('M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5')
const exitFullscreenIcon = icon('M9 3v6H3m18 0h-6V3M3 15h6v6m6 0v-6h6')
const helpIcon = icon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-2.5-12a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7m0 4h.01')
const peopleIcon = icon('M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1m7-9a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 9v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8')
const manageIcon = icon('M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1M15 4v4M9 10v4M17 16v4')
const editIcon = icon('M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Zm9.5-13.5 4 4', 'room-more-icon')
const deleteIcon = icon('M5 7h14M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3', 'room-more-icon')
const switchCameraIcon = icon('M20 11a8 8 0 0 0-14-4M4 4v4h4M4 13a8 8 0 0 0 14 4m2 0v-4h-4', 'room-more-icon')
const stopSharingIcon = icon('M7 7h10v10H7z', 'room-more-icon')
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
const modKey = isMac ? '⌘' : 'Ctrl'
/** Atajos con modificador (WCAG 2.1.4): mismos que usan otras apps de videollamada. */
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

/**
 * El modo automático mira la orientación del contenedor y la cantidad de
 * personas, no solo la cantidad. En vertical dos personas se apilan; en
 * horizontal van lado a lado.
 */
function autoLayout(orientation: GridOrientation, count: number): 'focus' | 'mosaic' | 'portrait' {
  if (count <= 1) return 'focus'
  if (orientation === 'landscape') return 'mosaic'
  if (count === 2) return 'mosaic'
  if (count === 3) return 'focus'
  if (count === 4) return 'mosaic'
  return 'portrait'
}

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

export function StudyRoom({ initialRoom, viewer, justCreated, onMissing, local }: {
  initialRoom: Room
  viewer: Participant
  justCreated: boolean
  onMissing: () => void
  local: ReturnType<typeof useLocalMedia>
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
  const moreSummary = useRef<HTMLElement>(null)
  const manageSummary = useRef<HTMLElement>(null)
  const fullscreenButton = useRef<HTMLButtonElement>(null)
  const helpButton = useRef<HTMLButtonElement>(null)
  const helpReturn = useRef<HTMLElement | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  // U-P02-06: salir pide confirmación para evitar una desconexión por error.
  const [leaveOpen, setLeaveOpen] = useState(false)
  const leaveButton = useRef<HTMLButtonElement>(null)
  const leaveCancel = useRef<HTMLButtonElement>(null)
  const [aloneDismissed, setAloneDismissed] = useState(false)
  const announce = useAnnouncer()
  const desktop = useSyncExternalStore(subscribeToLayout, () => window.matchMedia(desktopQuery).matches)
  const owner = Boolean(viewer.uid) && viewer.uid === room.ownerId
  const ownDeletion = useRef(false)
  const [permissionOpen, setPermissionOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [shareAudio, setShareAudio] = useState(false)
  const shareButton = useRef<HTMLButtonElement>(null)
  const presentingSummary = useRef<HTMLElement>(null)
  const wasPresenting = useRef(false)
  const [presentationAnnouncement, setPresentationAnnouncement] = useState('')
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
  // A brief socket reconnection must not end the presentation: the screen
  // travels peer to peer and the server keeps it during the reconnection.
  const share = useScreenPresentation(local.stream,
    (realtime.connection === 'connected' || realtime.connection === 'reconnecting') && !removed,
    realtime.startScreen, realtime.stopScreen)
  useEffect(() => {
    if (!share.active) {
      if (wasPresenting.current) setPresentationAnnouncement('Dejaste de presentar.')
      wasPresenting.current = false
      return
    }
    wasPresenting.current = true
    setPresentationAnnouncement('')
    let frame = 0
    let announced = false

    function announceWhenFocused() {
      if (announced) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (document.visibilityState !== 'visible') return
        const focused = document.activeElement
        if (!focused || focused === document.body || focused === document.documentElement) {
          presentingSummary.current?.focus()
        }
        if (!document.hasFocus()) return
        announced = true
        setPresentationAnnouncement('Estás presentando.')
      })
    }

    // The native picker can return the stream before focus comes back to the room.
    window.addEventListener('focus', announceWhenFocused)
    document.addEventListener('visibilitychange', announceWhenFocused)
    announceWhenFocused()
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('focus', announceWhenFocused)
      document.removeEventListener('visibilitychange', announceWhenFocused)
    }
  }, [share.active])
  useEffect(() => {
    setLocal(share.outgoing, share.active ? { ...local.state, screenEnabled: true } : local.state, share.screenTrack)
  }, [setLocal, share.outgoing, share.active, share.screenTrack, local.state])
  const [selectedPresentation, setSelectedPresentation] = useState<string>()
  const ownPresentationId = realtime.ownPeerId ?? 'local-presentation'
  const presenters = realtime.presentations.presenters.filter(item => item.peerId !== ownPresentationId || share.active)
  if (share.active && !presenters.some(item => item.peerId === ownPresentationId)) {
    presenters.push({ peerId: ownPresentationId, uid: viewer.uid, name: viewer.name })
  }
  const presenter = presenters.find(item => item.peerId === selectedPresentation) ?? presenters[0]
  const ownPresentation = presenter?.peerId === ownPresentationId
  const presentingPeer = presenter && !ownPresentation
    ? realtime.remotePeers.find(peer => peer.peerId === presenter.peerId) : undefined
  const presentationVisible = Boolean(presenter)
  const presentationName = ownPresentation ? 'Tú' : presenter?.name
  const { stop } = local
  useEffect(() => { if (removed) stop() }, [removed, stop])
  const people = realtime.participants.some(p => p.uid === viewer.uid)
    ? realtime.participants : [viewer, ...realtime.participants]
  const [audioSettings, setAudioSettings] = useState<Record<string, RoomAudioSettings>>({})
  const remotePeople = people.filter(person => person.uid !== viewer.uid)
  const participantPeers = new Map(remotePeople.map(person => {
    const peer = pickParticipantPeer(realtime.remotePeers.filter(peer => peer.uid === person.uid))
    return [person.uid, peer]
  }))
  const roomView = useRef<HTMLDivElement>(null)
  const gridArea = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [layout, setLayout] = useState<'auto' | 'focus' | 'mosaic' | 'portrait'>('auto')
  const [ratios, setRatios] = useState<Record<string, number>>({})
  const gridSize = useElementSize(gridArea)
  const gridOrientation: GridOrientation = gridSize.width === 0
    ? (desktop ? 'landscape' : 'portrait')
    : gridSize.height >= gridSize.width ? 'portrait' : 'landscape'
  // El modo automático depende de la orientación real del contenedor o de la presentación activa.
  const effectiveLayout = layout === 'auto'
    ? (presenter ? 'focus' : autoLayout(gridOrientation, people.length))
    : layout
  const gridCount = presenter ? people.length + 1 : people.length
  const nativeRatio = useMemo(() => {
    const known = people.map(person => ratios[person.uid]).filter(ratio => Number.isFinite(ratio) && ratio > 0)
    return known.length ? known.reduce((sum, ratio) => sum + ratio, 0) / known.length : undefined
  }, [people, ratios])
  const grid = useMemo(() => {
    if (effectiveLayout === 'focus' || gridSize.width <= 0 || gridSize.height <= 0) return null
    const portraitMode = effectiveLayout === 'portrait'
    return computeGridLayout({
      width: gridSize.width,
      height: gridSize.height,
      count: gridCount,
      gap: 8,
      ratios: portraitMode
        ? (gridCount >= 5 ? [3 / 4, 4 / 5, 1] : [3 / 4, 4 / 5])
        : gridOrientation === 'portrait' ? [3 / 4, 4 / 5, 1] : [16 / 9, 4 / 3],
      nativeRatio,
      maxColumns: portraitMode ? (gridCount <= 2 ? 1 : 2) : gridCount,
      minTileWidth: portraitMode ? 140 : 0,
      maxTileWidth: portraitMode ? 420 : 0,
      allowOverflow: portraitMode,
    })
  }, [effectiveLayout, gridSize.width, gridSize.height, gridCount, gridOrientation, nativeRatio])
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

  /** Tras entrar o salir de pantalla completa el foco vuelve al control que la cambia. */
  function focusExpandControl() {
    requestAnimationFrame(() => (desktop ? fullscreenButton.current : moreSummary.current)?.focus())
  }

  function openHelp(from: HTMLElement | null) {
    helpReturn.current = from
    setHelpOpen(true)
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
    focusExpandControl()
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
    focusExpandControl()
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
  const [focusTarget, setFocusTarget] = useState<'presentation' | 'person'>('presentation')
  useEffect(() => {
    if (presenter?.peerId) setFocusTarget('presentation')
  }, [presenter?.peerId])
  const focusPresentation = Boolean(presenter) && focusTarget === 'presentation'
  const focusedUid = people.find(person => person.uid === selectedUid)?.uid
    ?? people.find(person => person.uid === room.ownerId)?.uid
    ?? viewer.uid

  function focusPerson(uid: string) {
    setSelectedUid(uid)
    setFocusTarget('person')
    setLayout('focus')
    setSidePanel(null)
  }

  // La grilla usa columnas/filas exactas y centra la última fila incompleta.
  const gridStyle: CSSProperties | undefined = grid && grid.tileWidth > 0 ? {
    gridTemplateColumns: `repeat(${grid.columns}, ${grid.tileWidth}px)`,
    gridTemplateRows: `repeat(${grid.rows}, ${grid.tileHeight}px)`,
    justifyContent: 'center',
    alignContent: grid.overflow ? 'start' : 'center',
    gap: `${grid.gap}px`,
    overflowX: grid.gridWidth > gridSize.width + 0.5 ? 'auto' : 'visible',
    overflowY: grid.overflow ? 'auto' : 'visible',
  } : undefined
  function placement(index: number): CSSProperties {
    if (!grid) return {}
    const row = Math.floor(index / grid.columns)
    const inRow = row === grid.rows - 1 ? gridCount - row * grid.columns : grid.columns
    const start = 1 + Math.floor((grid.columns - inRow) / 2) + (index % grid.columns)
    return { gridColumn: `${start} / span 1`, gridRow: `${row + 1}` }
  }
  function rememberRatio(uid: string, ratio: number) {
    setRatios(current => (Math.abs((current[uid] ?? 0) - ratio) < 0.01 ? current : { ...current, [uid]: ratio }))
  }
  function tile(person: Participant, isFocused: boolean, style?: CSSProperties) {
    const own = person.uid === viewer.uid
    const peer = participantPeers.get(person.uid)
    return <ParticipantTile key={person.uid} person={person} own={own} host={person.uid === room.ownerId}
      focused={isFocused} onFocusPerson={() => focusPerson(person.uid)} style={style}
      onAspectRatio={ratio => rememberRatio(person.uid, ratio)}
      stream={own ? local.stream : peer?.stream}
      media={own ? local.state : { ...(peer?.media ?? mediaOff), screenEnabled: false }}
      audio={own ? undefined : {
        settings: audioSettings[person.uid] ?? defaultRoomAudioSettings,
        update: settings => setAudioSettings(current => ({ ...current, [person.uid]: settings })),
      }}
      status={peer?.status}/>
  }
  function presentationTile(isFocused: boolean, style?: CSSProperties) {
    if (!presenter) return null
    return <ParticipantTile key={presenter.peerId} presentation own={ownPresentation} focused={isFocused} host={false}
      onFocusPerson={() => { setFocusTarget('presentation'); setLayout('focus'); setSidePanel(null) }}
      style={style}
      person={ownPresentation ? viewer : { uid: presenter.uid, name: presenter.name, avatar: null }}
      stream={ownPresentation ? share.screen : presentingPeer?.screenStream}
      media={{ ...mediaOff, screenEnabled: ownPresentation ? share.active : Boolean(presentingPeer?.media.screenEnabled) }}
      status={presentingPeer?.status} />
  }
  function stopPresenting() {
    share.stop()
    requestAnimationFrame(() => shareButton.current?.focus())
  }

  /**
   * E2-07: franja visible sobre la presentación con quién presenta y, si eres tú,
   * cómo cambiar o dejar de presentar. E2-09: en celular el chat tapa la
   * presentación, así que la franja también aparece en el chat con «Ver presentación».
   */
  function presentingNotice(where: 'stage' | 'chat') {
    if (!presenter || joining) return null
    const title = share.active ? 'Estás presentando tu pantalla' : `${presenter.name} está presentando`
    const detail = presenters.length > 1 ? `${presenters.length} pantallas compartidas.` : undefined
    return <div className="room-presenting" data-own={share.active} data-where={where}>
      {screenIcon}
      <p className="room-presenting-text"><strong>{title}</strong>{detail && <span> {detail}</span>}</p>
      {where === 'chat'
        ? <div className="room-presenting-actions">
            <button type="button" className="room-presenting-button" onClick={toggleChat}>Ver presentación</button>
          </div>
        : share.active && <div className="room-presenting-actions">
            <button type="button" className="room-presenting-button" aria-disabled={share.pending}
              onClick={() => { if (!share.pending) void share.changeSource() }}>
              {share.pending ? 'Cambiando…' : 'Cambiar lo que presentas'}
            </button>
            <button type="button" className="room-presenting-button room-presenting-stop" onClick={stopPresenting}>
              Dejar de presentar
            </button>
          </div>}
    </div>
  }

  const focusedPerson = people.find(person => person.uid === focusedUid) ?? people[0]
  const secondaryPeople = people.filter(person => person.uid !== focusedPerson?.uid)

  function continueWithChat() {
    setPermissionOpen(false)
    if (local.pending) stop()
    if (expanded) setSidePanel('chat')
    else if (desktop) setDesktopChatOpen(true)
    else setMobileChatOpen(true)
  }

  // Atajos de teclado: se leen las acciones vigentes desde una ref para
  // registrar el listener una sola vez.
  const shortcutActions = useRef({ media: (_kind: 'audio' | 'video') => {}, chat: () => {} })
  useLayoutEffect(() => {
    shortcutActions.current = {
      media: (kind) => { if (!local.pending && !removed) local.toggle(kind) },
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

  // El texto del botón cambia («Micrófono» → «Silenciado»), pero los lectores
  // no siempre lo releen: se anuncia el nuevo estado, venga del botón o de un atajo.
  const mediaSeen = useRef<{ mic: boolean; cam: boolean } | null>(null)
  useEffect(() => {
    const { micEnabled: mic, cameraEnabled: cam } = local.state
    const previous = mediaSeen.current
    mediaSeen.current = { mic, cam }
    if (!previous || removed) return
    const changes = [
      previous.mic !== mic && (mic ? 'Micrófono encendido' : 'Micrófono apagado'),
      previous.cam !== cam && (cam ? 'Cámara encendida' : 'Cámara apagada'),
    ].filter(Boolean)
    if (changes.length) announce(changes.join('. '))
  }, [local.state, removed, announce])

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
  const shareBlockedReason = share.active ? undefined
    : !share.supported ? 'Este navegador no permite compartir pantalla.'
      : share.pending ? 'Preparando tu pantalla…'
        : !connected ? 'Conéctate a la sala para compartir pantalla.'
          : !realtime.presentations.multiple && presenter ? presenter.name + ' está presentando. Esta sala admite una pantalla a la vez.'
            : undefined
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
  const layoutItems = (close: () => void) => layoutOptions.map(([mode, label]) => (
    <button key={mode} type="button" role="menuitemradio" aria-checked={layout === mode}
      className="room-more-option" onClick={() => { setLayout(mode); close() }}>{label}</button>
  ))
  const exit = <button ref={leaveButton} type="button" className="study-exit room-control room-leave" aria-label="Salir de la sala"
    aria-haspopup="dialog" onClick={() => setLeaveOpen(true)}>
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 3H5a2 2 0 00-2 2v14a2 2 0 002 2h4m5-4 5-5-5-5m5 5H8" />
    </svg>
    <span>Salir</span>
  </button>

  return (
    <div ref={roomView} className="room-session" data-expanded={expanded}>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{realtime.announcement}</p>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{presentationAnnouncement}</p>
      <Dialog open={permissionOpen && !removed} onClose={continueWithChat} hideClose
        title={local.pending ? 'Pidiendo permiso…' : 'Permitir cámara y micrófono'}
        description={local.pending ? 'Responde a la solicitud de tu navegador.' : 'Activa tu cámara y micrófono para que tu grupo te vea y te escuche.'}>
        <div className="flex flex-wrap gap-2">
          <Button disabled={local.pending} onClick={async () => { await local.enable(); setPermissionOpen(false) }}>Permitir</Button>
          <Button variant="outline" onClick={continueWithChat}>Continuar con el chat</Button>
        </div>
      </Dialog>
        <Dialog open={shareOpen && !removed} onClose={() => setShareOpen(false)}
          title="Compartir pantalla" returnFocusRef={shareButton}
          description="El navegador te pedirá elegir una pestaña, una ventana o una pantalla.">
          <label className="room-share-audio">
            <input type="checkbox" checked={shareAudio} onChange={event => setShareAudio(event.target.checked)} />
            Compartir el audio de la fuente, si está disponible
          </label>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => {
              flushSync(() => {
                setPresentationAnnouncement('')
                setShareOpen(false)
              })
              void share.start(shareAudio)
            }}>Elegir qué compartir</Button>
            <Button variant="outline" onClick={() => setShareOpen(false)}>Cancelar</Button>
          </div>
        </Dialog>
        {owner && showCreatedNotice && !permissionOpen && !removed && <RoomCreatedNotice roomId={room.id} roomName={room.name}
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
          <div className="room-code">
            <span className="room-code-label">ID de la sala</span>
            <code className="room-code-value">{room.id}</code>
            <InviteMenu roomId={room.id} roomName={room.name} />
          </div>
          {!expanded && !permissionOpen && (!local.stream || local.message) && <Button variant="outline" disabled={local.pending}
            onClick={() => setPermissionOpen(true)}>Configurar dispositivos</Button>}
          {!expanded && owner && !joining && <RoomMenu label={<span>Gestionar sala</span>} icon={manageIcon}
            menuLabel="Gestionar sala" placement="down" summaryRef={manageSummary} summaryClassName="room-manage-trigger">
            {(close) => <>
              <button type="button" role="menuitem" aria-haspopup="dialog" className="room-more-option room-more-action"
                onClick={() => { close(); actionTrigger.current = manageSummary.current; setAction({ kind: 'edit', room }) }}>
                {editIcon}Editar nombre
              </button>
              <span className="room-more-separator" role="presentation" />
              <button type="button" role="menuitem" aria-haspopup="dialog" className="room-more-option room-more-action room-more-danger"
                onClick={() => { close(); actionTrigger.current = manageSummary.current; setAction({ kind: 'delete', room }) }}>
                {deleteIcon}Eliminar sala…
              </button>
            </>}
          </RoomMenu>}
        </div>
      </header>
      <div className="study-room-workspace" data-panel={workspacePanel}>
        <div className="room-notices">
          {/* Keep remote audio mounted when the presentation changes the participant tiles. */}
          {!removed && remotePeople.map(person => {
            const peer = participantPeers.get(person.uid)
            return peer && <RemoteAudio key={person.uid} name={person.name} stream={peer.stream}
              settings={audioSettings[person.uid] ?? defaultRoomAudioSettings} />
          })}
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
        </div>
        <div className="study-room-people" id="room-people-panel" data-visible={!chatMounted}>
          <section className="study-room-card study-participants" aria-labelledby="room-people-heading">
            <div className="room-view-tools"><h2 id="room-people-heading">Participantes {connected && <span className="study-chip">{realtime.participants.length}</span>}</h2>
              {presentingNotice('stage')}</div>
            <p className="sr-only">Selecciona un recuadro para ver a esa persona en grande.</p>
            {connected && people.length === 1 && !aloneDismissed && !showCreatedNotice && !permissionOpen &&
              <Alert variant="info" title="Solo estás tú en la sala" className="room-alone"
                action={<InviteMenu roomId={room.id} roomName={room.name} align="start" />}
                onDismiss={() => setAloneDismissed(true)}>
                {/* U-P02-04: el ID ya se ve una vez en la cabecera; aquí solo se indica cómo compartirlo. */}
                Usa «Invitar» para enviar el enlace o el ID a tu grupo.
              </Alert>}
            <div className="room-grid-area" ref={gridArea}>
              {joining && <div role="status">
                <span className="sr-only">Cargando participantes…</span>
                <div className="study-people-list" aria-hidden="true">
                  {[0, 1].map((item) => <div key={item} className="study-person-skeleton rounded-xl bg-[#dbe7f0] motion-safe:animate-pulse" />)}
                </div>
              </div>}
              {!joining && !connected && <p className="text-sm text-[#424753]">La lista se actualizará cuando vuelva la conexión.</p>}
                {!joining && (presenter ? (
                  <div className="room-presentation-view">
                    {presenters.length > 1 && <label className="room-presentation-picker">
                      Pantalla en foco
                      <select value={presenter.peerId} onChange={event => {
                        setSelectedPresentation(event.target.value)
                        setFocusTarget('presentation')
                      }}>
                        {presenters.map(item => <option key={item.peerId} value={item.peerId}>
                          {item.peerId === ownPresentationId ? 'Tu pantalla' : 'Pantalla de ' + item.name}
                        </option>)}
                      </select>
                    </label>}
                    {effectiveLayout === 'focus' ? (
                      <div className="room-presentation-layout">
                        <ul className="room-presentation-stage" aria-label={focusPresentation ? `Presentación (${presentationName})` : 'Participante principal'}>
                          {focusPresentation ? presentationTile(true) : focusedPerson && tile(focusedPerson, true)}
                        </ul>
                        <ul className="room-presentation-people" aria-label="Participantes en la sala">
                          {focusPresentation
                            ? people.map(person => tile(person, false))
                            : <>
                                {presentationTile(false)}
                                {secondaryPeople.map(person => tile(person, false))}
                              </>}
                        </ul>
                      </div>
                    ) : (
                      <ul aria-label="Participantes en la sala" className="av-grid" data-layout={effectiveLayout}
                        data-orientation={gridOrientation} style={gridStyle}>
                        {presentationTile(false, placement(0))}
                        {people.map((person, index) => tile(person, false, placement(index + 1)))}
                      </ul>
                    )}
                  </div>
                ) : effectiveLayout === 'focus' ? (
                <div className="room-focus-layout" data-orientation={gridOrientation}>
                  {focusedPerson && <ul className="av-focus-main" aria-label="Participante principal">
                    {tile(focusedPerson, true)}
                  </ul>}
                  {secondaryPeople.length > 0 && <ul className="av-focus-strip" aria-label="Otros participantes">
                    {secondaryPeople.map(person => tile(person, false))}
                  </ul>}
                </div>
              ) : (
                <ul aria-label="Participantes en la sala" className="av-grid" data-layout={effectiveLayout}
                  data-orientation={gridOrientation} style={gridStyle}>
                  {people.map((person, index) => tile(person, false, placement(index)))}
                </ul>
              ))}
            </div>
          </section>
        </div>
        <div className="study-room-chat" id="room-chat-panel" hidden={!chatMounted}
          data-state={chatVisible ? 'open' : 'closing'} aria-hidden={!chatVisible} inert={!chatVisible}>
          <RoomChat chat={chat} author={viewer} connected={connected} send={realtime.send} visible={chatVisible}
            onUnreadChange={setUnread} onClose={toggleChat}
            notice={!desktop && chatVisible ? presentingNotice('chat') : undefined} />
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
          // US-15 (WCAG 2.5.3): el nombre accesible es el texto visible, que incluye el estado (E2-16)
          const text = kind === 'audio' ? (enabled ? 'Micrófono encendido' : 'Micrófono apagado') : (enabled ? 'Cámara encendida' : 'Cámara apagada')
          const action = `${enabled ? 'Desactivar' : 'Activar'} ${kind === 'audio' ? 'micrófono' : 'cámara'}`
          return <button key={kind} type="button" className="study-exit room-control" data-state={enabled ? 'on' : 'off'}
            title={`${action} (${shortcuts[kind].label})`} aria-keyshortcuts={shortcuts[kind].keys}
            aria-pressed={enabled}
            disabled={local.pending} onClick={() => local.toggle(kind)}>
            <MediaIcon kind={kind} off={!enabled}/><span>{text}</span>
          </button>
        })}
        {share.active ? <RoomMenu className="room-share-menu" summaryClassName="room-control" summaryRef={presentingSummary}
          label={<span>{share.pending ? 'Cambiando…' : 'Presentando'}</span>} icon={screenIcon}
          menuLabel="Presentando: opciones de pantalla">
          {close => <>
            <button type="button" role="menuitem" className="room-more-option room-more-action"
              aria-disabled={share.pending} onClick={() => {
                if (share.pending) return
                close()
                void share.changeSource()
              }}>
              {switchCameraIcon}<span className="room-more-text">Cambiar lo que presentas
                <small>Reemplaza lo que estás mostrando</small></span>
            </button>
            <button type="button" role="menuitem" className="room-more-option room-more-action room-more-danger"
              onClick={() => {
                close()
                stopPresenting()
              }}>
              {stopSharingIcon}Dejar de presentar
            </button>
          </>}
        </RoomMenu> : <button ref={shareButton} type="button" className="study-exit room-control room-share-control"
          aria-describedby="room-sharing-status"
          aria-disabled={Boolean(shareBlockedReason)}
          title={shareBlockedReason}
          onClick={() => {
            if (!shareBlockedReason) {
              setShareAudio(false)
              setShareOpen(true)
            }
          }}>
          {screenIcon}<span>{share.pending ? 'Preparando…' : 'Compartir pantalla'}</span>
        </button>}
        <span className="room-controls-sep" aria-hidden="true" />
        <button ref={chatToggle} type="button" className="study-exit room-control room-chat-toggle" aria-controls="room-chat-panel" aria-pressed={chatVisible}
          aria-label={unread > 0 ? `Chat, ${unread} ${unread === 1 ? 'mensaje sin leer' : 'mensajes sin leer'}` : 'Chat'}
          title={`Abrir o cerrar el chat (${shortcuts.chat.label})`} aria-keyshortcuts={shortcuts.chat.keys}
          onClick={toggleChat}>
          {chatIcon}<span>Chat</span>
          {unread > 0 && <span className="room-unread" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
        </button>
        {desktop ? <>
          <RoomMenu label={<span>Diseño</span>} icon={layoutIcon} menuLabel="Diseño de la vista" summaryClassName="room-control">
            {layoutItems}
          </RoomMenu>
          <button ref={fullscreenButton} type="button" className="study-exit room-control" onClick={toggleExpanded}>
            {expanded ? exitFullscreenIcon : enterFullscreenIcon}<span>{expanded ? 'Salir de pantalla completa' : 'Pantalla completa'}</span>
          </button>
          <button ref={helpButton} type="button" className="study-exit room-control" aria-haspopup="dialog"
            onClick={() => openHelp(helpButton.current)}>{helpIcon}<span>Ayuda</span></button>
        </> : <RoomMenu label={<span>Más</span>} icon={moreIcon} menuLabel="Más opciones de la sala" summaryRef={moreSummary}
          summaryClassName="room-control">
          {(close) => <>
            <p className="room-more-label">Diseño</p>
            {layoutItems(close)}
            <span className="room-more-separator" role="presentation" />
            {local.state.cameraEnabled && <button type="button" role="menuitem"
              className="room-more-option room-more-action" disabled={local.pending}
              onClick={() => { close(); void local.switchCamera() }}>
              {switchCameraIcon}Cambiar cámara
            </button>}
            <button type="button" role="menuitem" className="room-more-option room-more-action"
              onClick={() => { close(); toggleExpanded() }}>
              {expanded ? exitFullscreenIcon : enterFullscreenIcon}{expanded ? 'Salir de pantalla completa' : 'Pantalla completa'}
            </button>
            <button type="button" role="menuitem" aria-haspopup="dialog" className="room-more-option room-more-action"
              onClick={() => { close(); openHelp(moreSummary.current) }}>{helpIcon}Ayuda</button>
          </>}
        </RoomMenu>}
        {expanded && <button type="button" className="study-exit room-control" aria-pressed={sidePanel === 'people'}
          onClick={() => setSidePanel(sidePanel === 'people' ? null : 'people')}>{peopleIcon}<span>Participantes ({people.length})</span></button>}
        <span className="room-controls-sep" aria-hidden="true" />
        {exit}
      </nav>
      <p id="room-sharing-status" className={shareBlockedReason && !presentationVisible ? 'room-sharing-status' : 'sr-only'}>
        {shareBlockedReason ?? (presenters.length > 1 ? `${presenters.length} pantallas compartidas${share.active ? ' (incluida la tuya)' : ''}.`
          : share.active ? 'Estás presentando.' : presenter ? presenter.name + ' está presentando.' : 'Puedes compartir con o sin audio.')}
      </p>
      {share.message && <p role="status" className="room-sharing-status">{share.message}</p>}
      <Dialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Ayuda de la sala" returnFocusRef={helpReturn} closeOnBackdrop>
        <div className="room-help">
          <h3>Invita a tu grupo</h3>
          <p>Con «Invitar» copias el enlace, que abre la sala directamente, o el ID, que se escribe en el panel, en
            «Unirme con ID».</p>
          <div className="room-code">
            <span className="room-code-label">ID de la sala</span>
            <code className="room-code-value">{room.id}</code>
            <InviteMenu roomId={room.id} roomName={room.name} align="start" />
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
      <Dialog open={leaveOpen && !removed} onClose={() => setLeaveOpen(false)} role="alertdialog"
        title="¿Quieres salir de la sala?" returnFocusRef={leaveButton} initialFocusRef={leaveCancel}
        description={`Se apagarán tu cámara y tu micrófono${share.active ? ' y dejarás de presentar' : ''}. Puedes volver a entrar a «${room.name}» desde tu panel.`}>
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button ref={leaveCancel} variant="outline" onClick={() => setLeaveOpen(false)}>Cancelar</Button>
          <Button variant="danger" onClick={() => {
            setLeaveOpen(false)
            navigate('/panel', { state: { roomNotice: 'Saliste de la sala', roomNoticeName: room.name } })
          }}>Salir</Button>
        </div>
      </Dialog>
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
