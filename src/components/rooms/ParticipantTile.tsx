import './ParticipantTile.css'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useSpeakingIndicator } from '../../hooks/useSpeakingIndicator'
import type { Participant } from '../../services/roomService'
import type { MediaState, RemotePeer } from '../../services/roomMedia'
import { fitForRatio } from '../../utils/gridLayout'
import { UserAvatar } from '../ui/UserAvatar'
import { useAnnouncer } from '../ui/LiveAnnouncer'
import { HostBadge } from './RoomCard'
import type { RoomAudioSettings } from './RemoteAudio'

type Device = 'audio' | 'video'
export function MediaIcon({ kind, off = false }: { kind: Device | 'volume'; off?: boolean }) {
  return <svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    {kind === 'audio' && <><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6"/></>}
    {kind === 'video' && <><rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/></>}
    {kind === 'volume' && <path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>}
    {off && <path d="m3 3 18 18"/>}
  </svg>
}
export function ParticipantTile({ person, own, host, stream, media, status, focused, onFocusPerson, onAspectRatio, style, presentation = false, audio }: {
  person: Participant; own: boolean; host: boolean; stream?: MediaStream | null; media: MediaState
  focused: boolean; onFocusPerson?: () => void
  status?: RemotePeer['status']
  presentation?: boolean
  audio?: { settings: RoomAudioSettings; update: (settings: RoomAudioSettings) => void }
  /** Informa la proporción real del feed para acercar el recuadro a ella. */
  onAspectRatio?: (ratio: number) => void
  /** Posición calculada por la grilla (columnas/filas exactas). */
  style?: CSSProperties
}) {
  const video = useRef<HTMLVideoElement>(null)
  const announce = useAnnouncer()
  const frame = useRef<HTMLDivElement>(null)
  const [orientation, setOrientation] = useState<'portrait' | 'landscape' | 'square'>('landscape')
  const [videoRatio, setVideoRatio] = useState(0)
  const [frameRatio, setFrameRatio] = useState(0)
  const [blocked, setBlocked] = useState(false)
  const speaking = useSpeakingIndicator(stream, media.micEnabled && (own || status === 'connected'))
  const showVideo = Boolean((media.cameraEnabled || media.screenEnabled) && stream && (own || status === 'connected'))
  useEffect(() => {
    const element = video.current
    if (!element) return
    if (!stream) {
      element.srcObject = null
      setBlocked(false)
      setOrientation('landscape')
      return
    }
    const el: HTMLVideoElement = element
    const mediaStream: MediaStream = stream
    let active = true
    // Re-attach and resume whenever the stream gains or loses tracks. Some
    // browsers pause the feed when a track is replaced or the tile is hidden,
    // which used to leave a solid-colored box behind.
    function resume() {
      if (!active) return
      if (el.srcObject !== mediaStream) el.srcObject = mediaStream
      void el.play().then(() => { if (active) setBlocked(false) }).catch((error: unknown) => {
        if (!active) return
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          setBlocked(true)
        }
      })
    }
    resume()
    mediaStream.addEventListener('addtrack', resume)
    mediaStream.addEventListener('removetrack', resume)
    return () => {
      active = false
      mediaStream.removeEventListener('addtrack', resume)
      mediaStream.removeEventListener('removetrack', resume)
      el.srcObject = null
    }
  }, [stream])
  // Desktop and mobile browsers pause a feed when the tile is hidden, the tab
  // goes to the background or the layout is reflowed. Resume it as soon as the
  // video is visible again so it never stays as a solid-colored box.
  useEffect(() => {
    if (!showVideo) return
    const el = video.current
    if (!el) return
    const resume = () => {
      if (document.visibilityState === 'hidden') return
      if (el.paused && el.srcObject) void el.play().catch(() => {})
    }
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) resume() })
      : null
    observer?.observe(el)
    document.addEventListener('visibilitychange', resume)
    el.addEventListener('pause', resume)
    el.addEventListener('stalled', resume)
    resume()
    return () => {
      observer?.disconnect()
      document.removeEventListener('visibilitychange', resume)
      el.removeEventListener('pause', resume)
      el.removeEventListener('stalled', resume)
    }
  }, [showVideo])
  // Automatic framing: read the real video size so the tile can adopt a
  // portrait or landscape shape instead of leaving flat bars around the feed.
  function measureFrame() {
    const el = video.current
    if (!el?.videoWidth || !el.videoHeight) return
    const ratio = el.videoWidth / el.videoHeight
    setVideoRatio(ratio)
    setOrientation(ratio < 0.9 ? 'portrait' : ratio > 1.1 ? 'landscape' : 'square')
    onAspectRatio?.(ratio)
  }
  // Measure the rendered tile so `cover` is only used when the box and the
  // feed are close; otherwise the video is letterboxed instead of cropped.
  useEffect(() => {
    const el = frame.current
    if (!el) return
    function measure() {
      if (!el) return
      const width = el.clientWidth
      const height = el.clientHeight
      if (width > 0 && height > 0) setFrameRatio(width / height)
    }
    measure()
    if (typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const fit = media.screenEnabled ? 'contain' : frameRatio && videoRatio ? fitForRatio(frameRatio, videoRatio) : 'cover'
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    setUnavailable(false)
    if (own || status) return
    const timer = window.setTimeout(() => setUnavailable(true), 12000)
    return () => window.clearTimeout(timer)
  }, [own, status])
  const name = presentation ? `Presentación (${own ? 'Tú' : person.name})` : person.name + (own ? ' (Tú)' : '')
  const label = presentation ? name
    : 'Video de ' + name + (host ? ' (anfitrión)' : '') + ', micrófono ' + (media.micEnabled ? 'encendido' : 'apagado') + ', cámara ' + (media.cameraEnabled ? 'encendida' : 'apagada')
  function resumePlayback() {
    const el = video.current
    if (!el) return
    void el.play().then(() => setBlocked(false)).catch(() => setBlocked(true))
  }
  return <li data-focused={focused} style={style}><article className="av-tile" data-speaking={speaking}
    data-orientation={orientation} data-fit={fit} aria-label={label}>
    <div ref={frame} className="av-frame">
      <video ref={video} autoPlay playsInline muted aria-hidden="true"
        data-mirror={own && !media.screenEnabled} onLoadedMetadata={measureFrame} onResize={measureFrame}
        style={{ opacity: showVideo ? 1 : 0 }} />
      {!showVideo && <UserAvatar firstName={person.name} avatar={person.avatar} className="av-avatar"/>}
      {showVideo && blocked && <button type="button" className="av-resume"
        onClick={resumePlayback}>Reproducir video</button>}
      <div className="av-name"><strong>{name}</strong>
        {!media.micEnabled && !presentation && <span className="av-muted" aria-hidden="true"><MediaIcon kind="audio" off/>Silenciado</span>}
        {/* P01: se distingue de «Silenciado» (micrófono apagado): solo quien lo activó deja de oír. */}
        {audio?.settings.muted && <span className="av-muted-for-me" aria-hidden="true"><MediaIcon kind="volume" off/>No le oyes</span>}
      </div>
      {onFocusPerson && <button type="button" className="av-focus" aria-label={'Mostrar a ' + name + ' en la pantalla principal'}
        aria-pressed={focused} onClick={onFocusPerson}/>}
    </div>
    {/* E2-08: la etiqueta de anfitrión va arriba a la izquierda y el volumen a la
        derecha, en la misma fila, para que el botón no la tape en recuadros pequeños. */}
    <div className="av-controls">
      {host && !presentation && <span className="av-host"><HostBadge/></span>}
      {/* U-P02-05: silenciar y reactivar con un clic en el altavoz; el volumen queda en un control aparte.
          P01: el texto aclara que solo afecta a quien lo activa. */}
      {audio && <button type="button" className="av-control av-mute-for-me" aria-pressed={audio.settings.muted}
        aria-label={'Silenciar a ' + name + ' solo para ti'}
        title={audio.settings.muted ? 'Volver a oír a ' + name : 'Silenciar a ' + name + ' solo para ti. Los demás aún le oyen.'}
        onClick={() => {
          const muted = !audio.settings.muted
          audio.update({ ...audio.settings, muted })
          announce(muted ? `Ya no oyes a ${name}. Los demás aún le oyen.` : `Vuelves a oír a ${name}.`)
        }}>
        <MediaIcon kind="volume" off={audio.settings.muted}/>
      </button>}
      {audio && <details className="av-volume" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
      }} onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault()
          event.stopPropagation()
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }
      }}>
        {/* E2-17: el nivel se ve en el botón; el nombre accesible incluye ese texto (WCAG 2.5.3). */}
        <summary className="av-control av-volume-trigger" title={'Volumen de ' + name}>
          <span className="sr-only">Volumen de {name}: </span>
          <span className="av-volume-value">{audio.settings.volume}%</span>
          <svg aria-hidden="true" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
        </summary>
        <div className="av-volume-panel">
          <label>Volumen de {name} <output>{audio.settings.volume}%</output>
            <input type="range" min="0" max="100" value={audio.settings.volume}
              onChange={event => audio.update({ ...audio.settings, volume: Number(event.target.value), muted: false })}/>
          </label>
          <p className="av-volume-note">Solo cambia lo que oyes tú. Los demás le siguen oyendo igual.</p>
        </div>
      </details>}
    </div>
    {!own && status !== 'connected' && <p role="status" className="av-status">{(status === 'failed' || unavailable) ? 'La conexión con ' + name + ' falló. El chat sigue disponible.' : status === 'retrying' ? 'No pudimos conectar con ' + name + '. Reintentando…' : 'Conectando con ' + name + '…'}</p>}
  </article></li>
}
