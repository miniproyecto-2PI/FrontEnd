import './ParticipantTile.css'
import { useEffect, useRef, useState } from 'react'
import { useSpeakingIndicator } from '../../hooks/useSpeakingIndicator'
import type { Participant } from '../../services/roomService'
import type { MediaState, RemotePeer } from '../../services/roomMedia'
import { UserAvatar } from '../ui/UserAvatar'
import { HostBadge } from './RoomCard'

type Device = 'audio' | 'video'
export function MediaIcon({ kind, off = false }: { kind: Device | 'volume'; off?: boolean }) {
  return <svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    {kind === 'audio' && <><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6"/></>}
    {kind === 'video' && <><rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/></>}
    {kind === 'volume' && <path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>}
    {off && <path d="m3 3 18 18"/>}
  </svg>
}
export function ParticipantTile({ person, own, host, stream, media, status, focused, onFocusPerson }: {
  person: Participant; own: boolean; host: boolean; stream?: MediaStream | null; media: MediaState
  focused: boolean; onFocusPerson: () => void
  status?: RemotePeer['status']
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [frame, setFrame] = useState<{ orientation: 'portrait' | 'landscape' | 'square'; shortSide: number }>({
    orientation: 'landscape', shortSide: 0,
  })
  const [volume, setVolume] = useState(100)
  const [muted, setMuted] = useState(false)
  const [blocked, setBlocked] = useState(false)
  // Mobile browsers refuse to autoplay remote video with audio until the page
  // gets a user gesture. When that happens we start the feed muted so it keeps
  // rendering, then restore sound on the next tap.
  const [silent, setSilent] = useState(false)
  const speaking = useSpeakingIndicator(stream, media.micEnabled && (own || status === 'connected'))
  const showVideo = Boolean((media.cameraEnabled || media.screenEnabled) && stream && (own || status === 'connected'))
  useEffect(() => {
    const element = video.current
    if (!element) return
    if (!stream) {
      element.srcObject = null
      setBlocked(false)
      setFrame(current => current.orientation === 'landscape' && current.shortSide === 0
        ? current : { orientation: 'landscape', shortSide: 0 })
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
          if (!el.muted) {
            // Autoplay with audio was rejected: play muted so the image is
            // visible and restore the sound on the next user gesture.
            setSilent(true)
            el.muted = true
            void el.play().then(() => { if (active) setBlocked(true) }).catch(() => {})
          } else setBlocked(true)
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
  // Once the page receives any gesture, unmute the feed again so the room
  // recovers its audio without asking the user to hunt for a control.
  useEffect(() => {
    if (!silent) return
    function enableSound() {
      const el = video.current
      setSilent(false)
      setBlocked(false)
      if (!el) return
      el.muted = own || muted
      void el.play().catch(() => {})
    }
    document.addEventListener('pointerdown', enableSound, { once: true })
    document.addEventListener('keydown', enableSound, { once: true })
    return () => {
      document.removeEventListener('pointerdown', enableSound)
      document.removeEventListener('keydown', enableSound)
    }
  }, [silent, own, muted])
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
  useEffect(() => { if (video.current) video.current.volume = volume / 100 }, [volume])
  // Automatic framing: read the real video size so the tile can adopt a
  // portrait or landscape shape instead of leaving flat bars around the feed.
  function measureFrame() {
    const el = video.current
    if (!el?.videoWidth || !el.videoHeight) return
    const ratio = el.videoWidth / el.videoHeight
    const orientation = ratio < 0.9 ? 'portrait' : ratio > 1.1 ? 'landscape' : 'square'
    const shortSide = Math.min(el.videoWidth, el.videoHeight)
    setFrame(current => current.orientation === orientation && current.shortSide === shortSide
      ? current : { orientation, shortSide })
  }
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    setUnavailable(false)
    if (own || status) return
    const timer = window.setTimeout(() => setUnavailable(true), 12000)
    return () => window.clearTimeout(timer)
  }, [own, status])
  const name = person.name + (own ? ' (Tú)' : '')
  const label = 'Video de ' + name + ', micrófono ' + (media.micEnabled ? 'encendido' : 'apagado') + ', cámara ' + (media.cameraEnabled ? 'encendida' : 'apagada')
  function resumePlayback() {
    const el = video.current
    setSilent(false)
    if (!el) return
    el.muted = own || muted
    void el.play().then(() => setBlocked(false)).catch(() => setBlocked(true))
  }
  return <li data-focused={focused}><article className="av-tile" data-speaking={speaking}
    data-orientation={frame.orientation} data-fit={media.screenEnabled ? 'contain' : 'cover'} aria-label={label}>
    <div className="av-frame">
      <video ref={video} autoPlay playsInline muted={own || muted || silent} aria-hidden="true"
        data-mirror={own && !media.screenEnabled} onLoadedMetadata={measureFrame} onResize={measureFrame}
        style={{ opacity: showVideo ? 1 : 0 }} />
      {!showVideo && <UserAvatar firstName={person.name} avatar={person.avatar} className="av-avatar"/>}
      {showVideo && (blocked || silent) && !muted && !own && <button type="button" className="av-resume"
        onClick={resumePlayback}>{silent ? 'Activar audio' : 'Reproducir video'}</button>}
      {showVideo && frame.shortSide > 0 && <span className="av-quality" aria-hidden="true">{frame.shortSide}p</span>}
      <div className="av-name"><strong>{name}</strong>{host && <HostBadge/>}</div>
      <button type="button" className="av-focus" aria-label={'Mostrar a ' + name + ' en la pantalla principal'}
        aria-pressed={focused} onClick={onFocusPerson}/>
    </div>
    <div className="av-controls">
      {!own && <details className="av-volume" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
      }} onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault()
          event.stopPropagation()
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }
      }}>
        <summary className="av-control" aria-label={'Volumen de ' + name} title={'Volumen de ' + name}>
          <MediaIcon kind="volume" off={muted}/>
        </summary>
        <div className="av-volume-panel">
          {blocked && <button type="button" onClick={resumePlayback}>Reproducir audio y video</button>}
          <label>Volumen de {name} <output>{volume}%</output>
            <input type="range" min="0" max="100" value={volume} disabled={muted} onChange={e => setVolume(Number(e.target.value))}/>
          </label>
          <label><input type="checkbox" checked={muted} onChange={e => setMuted(e.target.checked)}/> Silenciar para mí</label>
        </div>
      </details>}
      {(['audio', 'video'] as const).map(kind => {
        const enabled = kind === 'audio' ? media.micEnabled : media.cameraEnabled
        const device = kind === 'audio' ? 'micrófono' : 'cámara'
        const state = kind === 'audio' ? (enabled ? 'encendido' : 'apagado') : (enabled ? 'encendida' : 'apagada')
        return <span key={kind} className="av-control av-device-status" data-active={enabled}
          role="img" aria-label={device + ' ' + state} title={device + ' ' + state}>
          <MediaIcon kind={kind} off={!enabled}/>
        </span>
      })}
      {own && blocked && <button type="button" className="av-playback" onClick={resumePlayback}>Reproducir audio y video</button>}
    </div>
    {!own && status !== 'connected' && <p role="status" className="av-status">{(status === 'failed' || unavailable) ? 'La conexión con ' + name + ' falló. El chat sigue disponible.' : status === 'retrying' ? 'No pudimos conectar con ' + name + '. Reintentando…' : 'Conectando con ' + name + '…'}</p>}
  </article></li>
}
