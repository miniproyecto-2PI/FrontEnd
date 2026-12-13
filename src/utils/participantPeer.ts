type Candidate = { status: 'connecting' | 'connected' | 'retrying' | 'failed'; media: { micEnabled: boolean; cameraEnabled: boolean } }

/**
 * Elige qué conexión de una persona se muestra y se escucha cuando tiene varias
 * (otra pestaña, o una conexión vieja que el servidor aún no da por cerrada tras
 * una recarga). Prefiere las conectadas y, entre ellas, la más reciente: una
 * conexión muerta conserva su último estado («cámara encendida») y no debe
 * ganarle a la nueva, o los demás dejan de oír a esa persona.
 */
export function pickParticipantPeer<T extends Candidate>(peers: readonly T[]): T | undefined {
  const connected = peers.filter(peer => peer.status === 'connected')
  const pool = [...(connected.length ? connected : peers.filter(peer => peer.status !== 'failed'))].reverse()
  const candidates = pool.length ? pool : [...peers].reverse()
  return candidates.find(peer => peer.media.cameraEnabled)
    ?? candidates.find(peer => peer.media.micEnabled) ?? candidates[0]
}
