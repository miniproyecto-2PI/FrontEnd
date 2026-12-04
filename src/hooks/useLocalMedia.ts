import { useCallback, useEffect, useRef, useState } from 'react'
import { mediaOff } from '../services/roomMedia'

function deviceError(error: unknown, device: string) {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotFoundError') return 'No encontramos ' + device + '. Conecta el dispositivo y vuelve a intentarlo.'
  if (name === 'NotAllowedError') return 'No diste permiso para usar ' + device + '. Abre los permisos del sitio junto a la dirección, permite el acceso y vuelve a intentarlo.'
  return 'No pudimos abrir ' + device + '. Revisa los permisos y cierra otras aplicaciones que puedan estar usándolo.'
}

export function useLocalMedia() {
  const current = useRef<MediaStream | null>(null)
  const request = useRef(0)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [state, setState] = useState(mediaOff)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const refresh = () => {
    const tracks = current.current?.getTracks().filter(t => t.enabled && t.readyState === 'live') ?? []
    setState({ micEnabled: tracks.some(t => t.kind === 'audio'), cameraEnabled: tracks.some(t => t.kind === 'video') })
  }
  const stop = useCallback(() => {
    request.current++
    current.current?.getTracks().forEach(track => track.stop())
    current.current = null
    setStream(null)
    setPending(false)
    setState(mediaOff)
  }, [])
  useEffect(() => {
    window.addEventListener('pagehide', stop)
    return () => { window.removeEventListener('pagehide', stop); stop() }
  }, [stop])
  async function enable(only?: 'audio' | 'video') {
    const needs = (kind: 'audio' | 'video') => (!only || only === kind)
      && !current.current?.getTracks().some(t => t.kind === kind && t.readyState === 'live')
    const audio = needs('audio')
    const video = needs('video')
    if (!audio && !video) return
    const token = ++request.current
    setPending(true)
    setMessage('')
    const issues: string[] = []
    // Request together for one browser prompt; recover the available device independently.
    async function acquire(audio: boolean, video: boolean) {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: audio ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
        // Ask for 720p: the adaptive sender can lower it when the network is tight.
        video: video ? {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
          facingMode: 'user',
        } : false,
      })
      if (request.current !== token) { next.getTracks().forEach(t => t.stop()); return }
      const tracks = current.current?.getTracks().filter(t => t.readyState === 'live') ?? []
      next.getTracks().forEach(t => {
        if (t.kind === 'video') t.contentHint = 'motion'
        t.onended = refresh
        tracks.push(t)
      })
      current.current = new MediaStream(tracks)
      setStream(current.current)
      refresh()
    }
    try {
      await acquire(audio, video)
    } catch (error) {
      if (request.current !== token) return
      if (!(audio && video) || (error instanceof DOMException && error.name === 'NotAllowedError')) {
        issues.push(deviceError(error, only === 'audio' ? 'el micrófono' : only === 'video' ? 'la cámara' : 'la cámara o el micrófono'))
      } else {
        for (const kind of ['audio', 'video'] as const) {
          if (request.current !== token || !needs(kind)) continue
          try { await acquire(kind === 'audio', kind === 'video') }
          catch (reason) { issues.push(deviceError(reason, kind === 'audio' ? 'un micrófono' : 'una cámara')) }
        }
      }
    }
    if (request.current === token) { setPending(false); setMessage(issues.join(' ')) }
  }
  function toggle(kind: 'audio' | 'video') {
    const track = current.current?.getTracks().find(t => t.kind === kind && t.readyState === 'live')
    if (!track) return void enable(kind)
    if (kind === 'video') {
      track.stop()
      const remaining = current.current!.getTracks().filter(t => t.readyState === 'live')
      current.current = remaining.length ? new MediaStream(remaining) : null
      setStream(current.current)
    } else {
      track.enabled = !track.enabled
    }
    refresh()
  }
  return { stream, state, message, pending, enable, toggle, stop }
}
