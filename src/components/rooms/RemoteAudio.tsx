import { useEffect, useRef, useState } from 'react'
import { Button } from '../ui/Button'

export type RoomAudioSettings = { volume: number; muted: boolean }
export const defaultRoomAudioSettings: RoomAudioSettings = { volume: 100, muted: false }

export function RemoteAudio({ name, stream, settings }: {
  name: string
  stream: MediaStream
  settings: RoomAudioSettings
}) {
  const audio = useRef<HTMLAudioElement>(null)
  const retry = useRef<() => void>(() => {})
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    if (audio.current) audio.current.volume = settings.volume / 100
  }, [settings.volume])

  useEffect(() => {
    const element = audio.current
    if (!element) return
    const player = element
    const audioStream = new MediaStream()
    let active = true
    setBlocked(false)

    function play() {
      if (!audioStream.getAudioTracks().length || !player.paused) return
      void player.play().then(() => {
        if (active) setBlocked(false)
      }).catch((error: unknown) => {
        if (active && error instanceof DOMException && error.name === 'NotAllowedError') setBlocked(true)
      })
    }

    function syncTracks() {
      const tracks = stream.getAudioTracks()
      for (const track of tracks) {
        if (!audioStream.getTrackById(track.id)) audioStream.addTrack(track)
      }
      for (const track of audioStream.getAudioTracks()) {
        if (!tracks.includes(track)) audioStream.removeTrack(track)
      }
      if (tracks.length) {
        if (player.srcObject !== audioStream) player.srcObject = audioStream
        play()
      } else {
        player.srcObject = null
        setBlocked(false)
      }
    }

    retry.current = play
    stream.addEventListener('addtrack', syncTracks)
    stream.addEventListener('removetrack', syncTracks)
    syncTracks()
    return () => {
      active = false
      stream.removeEventListener('addtrack', syncTracks)
      stream.removeEventListener('removetrack', syncTracks)
      player.srcObject = null
    }
  }, [stream])

  useEffect(() => {
    if (!blocked || settings.muted) return
    const resume = () => retry.current()
    document.addEventListener('click', resume, true)
    document.addEventListener('keydown', resume, true)
    return () => {
      document.removeEventListener('click', resume, true)
      document.removeEventListener('keydown', resume, true)
    }
  }, [blocked, settings.muted])

  return <>
    <audio ref={audio} autoPlay muted={settings.muted} aria-hidden="true" onPlaying={() => setBlocked(false)} />
    {blocked && !settings.muted && <Button variant="outline" onClick={() => retry.current()}>Activar audio de {name}</Button>}
  </>
}
