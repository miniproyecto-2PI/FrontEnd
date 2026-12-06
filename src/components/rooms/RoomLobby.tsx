import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import type { useLocalMedia } from '../../hooks/useLocalMedia'
import { useSpeakingIndicator } from '../../hooks/useSpeakingIndicator'
import type { Participant, Room } from '../../services/roomService'
import { Alert } from '../ui/Alert'
import { Button } from '../ui/Button'
import { UserAvatar } from '../ui/UserAvatar'
import { CopyRoomIdButton } from './CopyRoomIdButton'
import { MediaIcon } from './ParticipantTile'

export function RoomLobby({ room, viewer, local, onJoin }: {
  room: Room; viewer: Participant; local: ReturnType<typeof useLocalMedia>; onJoin: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const { cameraEnabled, micEnabled } = local.state
  const speaking = useSpeakingIndicator(local.stream, micEnabled)
  useEffect(() => {
    heading.current?.focus()
    document.title = 'Antes de entrar | Estudiemos'
  }, [])
  useEffect(() => {
    const element = video.current
    if (!element || !cameraEnabled || !local.stream) return
    element.srcObject = local.stream
    void element.play().catch(() => {})
    return () => { element.srcObject = null }
  }, [cameraEnabled, local.stream])

  return <section className="room-lobby" aria-labelledby="lobby-heading">
    <Link to="/panel" className="room-lobby-back">← Volver al panel</Link>
    <div className="room-lobby-layout">
      <div className="study-room-card room-lobby-preview">
        <div className="room-lobby-frame">
          <span className="study-chip room-lobby-preview-label">Vista previa de tu cámara</span>
          {cameraEnabled ? <video ref={video} muted autoPlay playsInline aria-hidden="true" />
            : <div className="room-lobby-avatar">
                <UserAvatar firstName={viewer.name} avatar={viewer.avatar} className="av-avatar" />
                <span>Tu cámara está apagada</span>
              </div>}
        </div>
        <div className="room-lobby-controls" role="group" aria-label="Probar dispositivos">
          <Button variant={micEnabled ? 'secondary' : 'danger-outline'} aria-pressed={micEnabled}
            disabled={local.pending} onClick={() => local.toggle('audio')} icon={<MediaIcon kind="audio" off={!micEnabled} />}
            aria-label="Micrófono">Micrófono: {micEnabled ? 'encendido' : 'apagado'}</Button>
          <Button variant={cameraEnabled ? 'secondary' : 'danger-outline'} aria-pressed={cameraEnabled}
            disabled={local.pending} onClick={() => local.toggle('video')} icon={<MediaIcon kind="video" off={!cameraEnabled} />}
            aria-label="Cámara">Cámara: {cameraEnabled ? 'encendida' : 'apagada'}</Button>
        </div>
        {local.pending && <p className="room-lobby-hint" role="status">Responde a la solicitud de permisos del navegador.</p>}
        {!local.pending && micEnabled && <p className="room-lobby-hint" role="status">
          {speaking ? 'El micrófono detecta sonido.' : 'Habla para comprobar que el micrófono detecta sonido.'}
        </p>}
        {local.message && <Alert variant="warning">{local.message}</Alert>}
      </div>
      <div className="study-room-card room-lobby-details">
        <p className="room-lobby-hint">Antes de entrar</p>
        <h1 ref={heading} tabIndex={-1} id="lobby-heading">{room.name}</h1>
        <div className="room-lobby-id">
          <span className="study-chip">ID de la sala: {room.id}</span>
          <CopyRoomIdButton roomId={room.id} roomName={room.name} />
        </div>
        <p className="room-lobby-hint">Tu cámara y micrófono son privados hasta que entres. También puedes entrar con ambos apagados.</p>
        <Button fullWidth disabled={local.pending} onClick={onJoin}>Entrar a la sala</Button>
      </div>
    </div>
  </section>
}
