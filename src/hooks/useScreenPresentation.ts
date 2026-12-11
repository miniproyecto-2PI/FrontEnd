import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { selectPresentationTracks } from '../utils/presentationTracks'
import { activateScreenCapture } from '../utils/screenCapture'

type CaptureFocusController = { setFocusBehavior(behavior: 'no-focus-change'): void }

type Capture = {
  stream: MediaStream
  video: MediaStreamTrack
  withAudio: boolean
  context?: AudioContext
  output?: MediaStreamAudioDestinationNode
  onEnded: () => void
}

function release(capture: Capture) {
  capture.video.removeEventListener('ended', capture.onEnded)
  capture.stream.getTracks().forEach(track => track.stop())
  capture.output?.stream.getTracks().forEach(track => track.stop())
  if (capture.context) void capture.context.close().catch(() => {})
}

export function useScreenPresentation(
  devices: MediaStream | null,
  connected: boolean,
  reserve: () => Promise<void>,
  unreserve: () => void,
) {
  const sequence = useRef(0)
  const busy = useRef(false)
  const current = useRef<Capture | null>(null)
  const [capture, setCapture] = useState<Capture | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const supported = typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getDisplayMedia === 'function'

  const stop = useCallback((notify = true) => {
    sequence.current++
    if (current.current) {
      release(current.current)
      current.current = null
      setCapture(null)
      setMessage('')
      if (notify) unreserve()
    }
  }, [unreserve])

  useEffect(() => {
    if (!connected) stop(false)
  }, [connected, stop])
  useEffect(() => {
    const hide = () => stop(false)
    window.addEventListener('pagehide', hide)
    return () => {
      window.removeEventListener('pagehide', hide)
      stop(false)
    }
  }, [stop])

  // Connect optional display audio and the current mic to one sender. The
  // disabled mic track stays disabled; sharing tab sound never unmutes it.
  useEffect(() => {
    if (!capture?.context || !capture.output) return
    const mic = devices?.getAudioTracks().find(track => track.readyState === 'live')
    if (!mic) return
    const source = capture.context.createMediaStreamSource(new MediaStream([mic]))
    source.connect(capture.output)
    return () => source.disconnect()
  }, [capture, devices])

  async function pickSource(withAudio: boolean, replacing: boolean) {
    const previous = current.current
    if (!supported || !connected || busy.current || Boolean(previous) !== replacing) return
    busy.current = true
    const id = ++sequence.current
    setPending(true)
    if (!previous) setMessage('')
    let stream: MediaStream | undefined
    let context: AudioContext | undefined
    let draft: Capture | undefined
    let picking = true
    try {
      // Prime audio from the click before the screen picker consumes activation.
      if (withAudio && typeof AudioContext !== 'undefined') {
        try {
          context = new AudioContext()
          void context.resume().catch(() => {})
        } catch { /* A capture without display audio can still continue. */ }
      }
      const { CaptureController } = window as Window & { CaptureController?: new () => CaptureFocusController }
      const controller = CaptureController ? new CaptureController() : undefined
      controller?.setFocusBehavior('no-focus-change')
      // Never send back the room's own sound: when a whole screen is shared
      // with system audio it includes the other people's voices, and they
      // hear themselves. `restrictOwnAudio` removes this tab from the capture;
      // without it, offer audio for tabs and windows only.
      const supportedConstraints = (navigator.mediaDevices.getSupportedConstraints?.() ?? {}) as Record<string, boolean | undefined>
      const restrictOwnAudio = Boolean(supportedConstraints.restrictOwnAudio)
      const options = {
        video: true,
        audio: withAudio && restrictOwnAudio ? { restrictOwnAudio: true } : withAudio,
        selfBrowserSurface: 'exclude',
        ...(withAudio && !restrictOwnAudio && { systemAudio: 'exclude' }),
        ...(controller && { controller }),
      } as DisplayMediaStreamOptions
      stream = await navigator.mediaDevices.getDisplayMedia(options)
      picking = false
      if (id !== sequence.current) return
      const [video] = stream.getVideoTracks()
      if (!video || video.readyState !== 'live') return
      const [sound] = withAudio ? stream.getAudioTracks() : []
      let output: MediaStreamAudioDestinationNode | undefined
      if (sound) {
        if (!context) throw new Error('No pudimos preparar el audio. Intenta compartir sin audio.')
        output = context.createMediaStreamDestination()
        context.createMediaStreamSource(new MediaStream([sound])).connect(output)
      } else if (context) {
        void context.close().catch(() => {})
        context = undefined
      }
      draft = {
        stream, video, withAudio, context, output,
        onEnded: () => { if (current.current?.video === video) stop() },
      }
      await activateScreenCapture(draft, previous, {
        canActivate: () => id === sequence.current && current.current === previous && video.readyState === 'live',
        reserve,
        unreserve,
        activate(next) {
          video.addEventListener('ended', next.onEnded, { once: true })
          current.current = next
          setCapture(next)
          setMessage(withAudio && !sound ? 'Compartes la pantalla sin audio del sistema. Tu navegador o la fuente seleccionada no entregó una pista de audio.' : '')
        },
        release,
      })
    } catch (error) {
      const cancelled = picking && error instanceof DOMException && ['NotAllowedError', 'AbortError'].includes(error.name)
      if (id === sequence.current && !cancelled) {
        setMessage(previous ? 'No pudimos cambiar la fuente. Sigues compartiendo la anterior.'
          : !picking && error instanceof Error ? error.message : 'No pudimos compartir tu pantalla. Intenta de nuevo.')
      }
    } finally {
      if (!draft || current.current !== draft) {
        if (draft) release(draft)
        else {
          stream?.getTracks().forEach(track => track.stop())
          if (context) void context.close().catch(() => {})
        }
      }
      busy.current = false
      setPending(false)
    }
  }

  const outgoing = useMemo(() => {
    if (!capture) return devices
    return new MediaStream(selectPresentationTracks(
      devices?.getTracks() ?? [],
      capture.video,
      capture.output?.stream.getAudioTracks()[0],
    ))
  }, [devices, capture])

  return { supported, pending, message, screen: capture?.stream, screenTrack: capture?.video ?? null,
    active: Boolean(capture), outgoing, start: (withAudio: boolean) => pickSource(withAudio, false),
    changeSource: () => pickSource(current.current?.withAudio ?? false, true), stop }
}
