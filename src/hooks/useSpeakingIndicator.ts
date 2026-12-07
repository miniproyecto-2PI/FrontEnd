import { useEffect, useState } from 'react'

const SPEAKING_LEVEL = 0.025
const SPEAKING_HOLD_MS = 350
const SAMPLE_INTERVAL_MS = 75

let audioContext: AudioContext | undefined
let activeAnalysers = 0

export function useSpeakingIndicator(stream: MediaStream | null | undefined, enabled: boolean) {
  const [speaking, setSpeaking] = useState(false)

  useEffect(() => {
    setSpeaking(false)
    if (!enabled || !stream || !window.AudioContext) return

    let stopMonitoring: (() => void) | undefined

    function monitorAudio() {
      stopMonitoring?.()
      stopMonitoring = undefined
      setSpeaking(false)
      const track = stream?.getAudioTracks().find((track) => track.readyState === 'live')
      if (!track) return

      const context = audioContext ??= new AudioContext()
      const source = context.createMediaStreamSource(new MediaStream([track]))
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      // Read the microphone level without routing sound to the speakers.
      source.connect(analyser)
      activeAnalysers += 1

      function resumeAudio() {
        if (context.state === 'suspended') void context.resume().catch(() => {})
      }

      document.addEventListener('click', resumeAudio, true)
      document.addEventListener('keydown', resumeAudio, true)
      resumeAudio()

      const samples = new Float32Array(analyser.fftSize)
      let lastAudibleAt = -Infinity
      let wasSpeaking = false
      const timer = window.setInterval(() => {
        const now = performance.now()
        const live = context.state === 'running' && track.readyState === 'live' && track.enabled && !track.muted
        if (live) {
          analyser.getFloatTimeDomainData(samples)
          let energy = 0
          for (const sample of samples) energy += sample * sample
          if (energy >= samples.length * SPEAKING_LEVEL ** 2) lastAudibleAt = now
        }
        const isSpeaking = live && now - lastAudibleAt < SPEAKING_HOLD_MS
        if (isSpeaking !== wasSpeaking) {
          wasSpeaking = isSpeaking
          setSpeaking(isSpeaking)
        }
      }, SAMPLE_INTERVAL_MS)

      stopMonitoring = () => {
        window.clearInterval(timer)
        document.removeEventListener('click', resumeAudio, true)
        document.removeEventListener('keydown', resumeAudio, true)
        source.disconnect()
        analyser.disconnect()
        activeAnalysers -= 1
        if (activeAnalysers === 0) {
          audioContext = undefined
          void context.close().catch(() => {})
        }
      }
    }

    monitorAudio()
    stream.addEventListener('addtrack', monitorAudio)
    stream.addEventListener('removetrack', monitorAudio)
    return () => {
      stream.removeEventListener('addtrack', monitorAudio)
      stream.removeEventListener('removetrack', monitorAudio)
      stopMonitoring?.()
    }
  }, [stream, enabled])

  return enabled && speaking
}
