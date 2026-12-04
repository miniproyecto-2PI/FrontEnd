import './ParticipantTile.css'
import { useEffect, useRef, useState } from 'react'
import type { Participant } from '../../services/roomService'
import type { MediaState, RemotePeer } from '../../services/roomMedia'
import { UserAvatar } from '../ui/UserAvatar'
import { HostBadge } from './RoomCard'

type Device = 'audio' | 'video'
function Icon({ kind, off = false }: { kind: Device | 'volume'; off?: boolean }) {
  return <svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
    {kind === 'audio' && <><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6"/></>}
    {kind === 'video' && <><rect x="3" y="6" width="12" height="12" rx="2"/><path d="m15 10 6-3v10l-6-3"/></>}
    {kind === 'volume' && <path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>}
    {off && <path d="m3 3 18 18"/>}
  </svg>
}
export function ParticipantTile({ person, own, host, stream, media, status, toggle, pending, focused, onFocusPerson }: {
  person: Participant; own: boolean; host: boolean; stream?: MediaStream | null; media: MediaState
  focused: boolean; onFocusPerson: () => void
  status?: RemotePeer['status']; toggle: (device: Device) => void; pending: boolean
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [volume, setVolume] = useState(100)
  const [muted, setMuted] = useState(false)
  const [blocked, setBlocked] = useState(false)
  useEffect(() => {
    const el = video.current
    if (!el) return
    let active = true
    el.srcObject = stream ?? null
    setBlocked(false)
    if (stream) void el.play().catch(error => { if (active && error.name === 'NotAllowedError') setBlocked(true) })
    return () => { active = false; el.srcObject = null }
  }, [stream])
  useEffect(() => { if (video.current) video.current.volume = volume / 100 }, [volume])
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    setUnavailable(false)
    if (own || status) return
    const timer = window.setTimeout(() => setUnavailable(true), 12000)
    return () => window.clearTimeout(timer)
  }, [own, status])
  const name = person.name + (own ? ' (Tú)' : '')
  const showVideo = (media.cameraEnabled || media.screenEnabled) && stream && (own || status === 'connected')
  const label = 'Video de ' + name + ', micrófono ' + (media.micEnabled ? 'encendido' : 'apagado') + ', cámara ' + (media.cameraEnabled ? 'encendida' : 'apagada')
  function resumePlayback() {
    void video.current?.play().then(() => setBlocked(false)).catch(() => setBlocked(true))
  }
  return <li data-focused={focused}><article className="av-tile" aria-label={label}>
    <div className="av-frame">
      <video ref={video} autoPlay playsInline muted={own || muted} aria-hidden="true" style={{ opacity: showVideo ? 1 : 0 }} />
      {!showVideo && <UserAvatar firstName={person.name} avatar={person.avatar} className="av-avatar"/>}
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
          <Icon kind="volume" off={muted}/>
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
        const action = (enabled ? 'Desactivar' : 'Activar') + ' ' + device
        const state = kind === 'audio' ? (enabled ? 'encendido' : 'apagado') : (enabled ? 'encendida' : 'apagada')
        return own ? <button key={kind} type="button" className="av-control" data-active={enabled}
          aria-label={device} aria-pressed={enabled} title={action} disabled={pending} onClick={() => toggle(kind)}>
          <Icon kind={kind} off={!enabled}/>
        </button> : <span key={kind} className="av-control av-device-status" data-active={enabled}
          role="img" aria-label={device + ' ' + state} title={device + ' ' + state}>
          <Icon kind={kind} off={!enabled}/>
        </span>
      })}
      {own && blocked && <button type="button" className="av-playback" onClick={resumePlayback}>Reproducir audio y video</button>}
    </div>
    {!own && status !== 'connected' && <p role="status" className="av-status">{(status === 'failed' || unavailable) ? 'La conexión con ' + name + ' falló. El chat sigue disponible.' : status === 'retrying' ? 'No pudimos conectar con ' + name + '. Reintentando…' : 'Conectando con ' + name + '…'}</p>}
  </article></li>
}
