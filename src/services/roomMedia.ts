import type { Socket } from 'socket.io-client'

export interface MediaState { micEnabled: boolean; cameraEnabled: boolean; screenEnabled?: boolean }
interface Peer { peerId: string; uid: string; media?: MediaState }
export interface RemotePeer extends Peer {
  media: MediaState
  stream: MediaStream
  screenStream: MediaStream
  status: 'connecting' | 'connected' | 'retrying' | 'failed'
}
interface Link {
  remote: RemotePeer
  pc: RTCPeerConnection
  stateChannel?: RTCDataChannel
  pending: RTCIceCandidateInit[]
  queue: Promise<void>
  timer?: number
  /** Quien envía la oferta inicial; se conserva aunque cambie el peerId tras una reconexión. */
  initiator: boolean
  /** Intentos de recuperación seguidos sin volver a `connected`. */
  attempts: number
  restarts: number
  bitrates: Map<RTCRtpSender, number>
  adapting?: boolean
  qualityTimer?: number
}
export const mediaOff: MediaState = { micEnabled: false, cameraEnabled: false }

const MIN_VIDEO_BITRATE = 180_000
const MAX_VIDEO_BITRATE = 2_800_000
// In a mesh every peer gets its own copy of camera and screen. Share one
// upload budget between them so presenting does not saturate the uplink and
// starve audio and ICE checks.
const UPLINK_VIDEO_BUDGET = 5_000_000
const MAX_RECOVERY_ATTEMPTS = 8
const REPORTED_STATES = new Set(['connecting', 'connected', 'disconnected', 'failed', 'closed'])
const CANDIDATE_TYPES = new Set(['host', 'srflx', 'prflx', 'relay'])
// Efficient codecs first: VP9/AV1 compress better at the same bitrate and can
// use temporal scalability, which is the SVC-style layer we can exploit in a
// peer-to-peer mesh (full simulcast needs an SFU that selects layers).
const CODEC_PRIORITY = ['video/VP9', 'video/AV1', 'video/VP8', 'video/H264']

function preferEfficientCodecs(transceiver: RTCRtpTransceiver | null | undefined) {
  if (!transceiver || typeof transceiver.setCodecPreferences !== 'function') return
  if (typeof RTCRtpSender === 'undefined' || typeof RTCRtpSender.getCapabilities !== 'function') return
  const codecs = RTCRtpSender.getCapabilities('video')?.codecs
  if (!codecs?.length) return
  // RTX codecs must stay next to their base codec or browsers reject the list.
  const groups: RTCRtpCodec[][] = []
  for (const codec of codecs) {
    if (codec.mimeType === 'video/rtx' && groups.length) groups[groups.length - 1].push(codec)
    else groups.push([codec])
  }
  const rank = (mimeType: string) => {
    const index = CODEC_PRIORITY.indexOf(mimeType)
    return index === -1 ? CODEC_PRIORITY.length : index
  }
  const ordered = [...groups].sort((a, b) => rank(a[0].mimeType) - rank(b[0].mimeType)).flat()
  try { transceiver.setCodecPreferences(ordered) } catch { /* Keep the browser order. */ }
}

function videoBitrateFor(track: MediaStreamTrack) {
  const settings = typeof track.getSettings === 'function' ? track.getSettings() : {}
  const { width = 1280, height = 720, frameRate = 30 } = settings
  const fps = Math.min(frameRate, 30)
  return Math.round(Math.min(MAX_VIDEO_BITRATE, Math.max(MIN_VIDEO_BITRATE, width * height * fps * 0.075)))
}

function videoSenders(pc: RTCPeerConnection) {
  return pc.getTransceivers().map(transceiver => transceiver.sender)
    .filter((sender): sender is RTCRtpSender & { track: MediaStreamTrack } => sender.track?.kind === 'video')
}

async function applyBitrate(sender: RTCRtpSender, bitrate: number) {
  if (typeof sender.getParameters !== 'function') return
  const parameters = sender.getParameters()
  if (!parameters.encodings?.length) return
  const encoding = parameters.encodings[0]
  if (Math.abs((encoding.maxBitrate ?? 0) - bitrate) < bitrate * 0.12) return
  encoding.maxBitrate = bitrate
  parameters.degradationPreference = 'balanced'
  try { await sender.setParameters(parameters) } catch { /* Renegotiation in progress. */ }
}

function uplinkCap(peers: number, senders: number) {
  return Math.max(MIN_VIDEO_BITRATE, UPLINK_VIDEO_BUDGET / (Math.max(1, peers) * Math.max(1, senders)))
}

async function adaptBitrate(link: Link, peers: () => number) {
  if (link.adapting || link.pc.connectionState !== 'connected' || typeof link.pc.getStats !== 'function') return
  const senders = videoSenders(link.pc)
  if (!senders.length) return
  const cap = uplinkCap(peers(), senders.length)
  link.adapting = true
  try {
    const reports = await link.pc.getStats()
    let available = 0
    let loss = 0
    reports.forEach(report => {
      if (report.type === 'candidate-pair' && report.state === 'succeeded'
        && typeof report.availableOutgoingBitrate === 'number') {
        available = Math.max(available, report.availableOutgoingBitrate)
      }
      if (report.type === 'remote-inbound-rtp' && report.kind === 'video'
        && typeof report.fractionLost === 'number') {
        loss = Math.max(loss, report.fractionLost)
      }
    })
    const budget = available / senders.length
    for (const sender of senders) {
      if (!sender.track || sender.track.readyState === 'ended') continue
      const base = Math.min(cap, videoBitrateFor(sender.track))
      let next = link.bitrates.get(sender) ?? base
      // Both video senders share one ICE connection and one bandwidth budget.
      if (loss > 0.06) next *= 0.65
      else if (loss < 0.02 && budget > next * 1.4) next = Math.min(base, next * 1.25)
      if (budget > 0) next = Math.min(next, budget * 0.85)
      next = Math.round(Math.min(base, Math.max(MIN_VIDEO_BITRATE, next)))
      link.bitrates.set(sender, next)
      await applyBitrate(sender, next)
    }
  } catch { /* Quality metrics are best effort. */ }
  finally { link.adapting = false }
}

function watchQuality(link: Link, peers: () => number) {
  if (link.qualityTimer || typeof window.setInterval !== 'function') return
  link.qualityTimer = window.setInterval(() => { void adaptBitrate(link, peers) }, 4000)
  const senders = videoSenders(link.pc)
  for (const sender of senders) {
    const bitrate = Math.min(uplinkCap(peers(), senders.length), videoBitrateFor(sender.track))
    link.bitrates.set(sender, bitrate)
    void applyBitrate(sender, bitrate)
  }
}

async function candidateType(pc: RTCPeerConnection) {
  if (typeof pc.getStats !== 'function') return undefined
  const stats = await pc.getStats()
  let pairId: string | undefined
  stats.forEach(report => { if (report.type === 'transport' && report.selectedCandidatePairId) pairId = report.selectedCandidatePairId })
  let pair = pairId ? stats.get(pairId) : undefined
  stats.forEach(report => {
    if (!pair && report.type === 'candidate-pair' && report.state === 'succeeded' && (report.nominated || report.selected)) pair = report
  })
  const type = pair ? stats.get(pair.localCandidateId)?.candidateType : undefined
  return typeof type === 'string' && CANDIDATE_TYPES.has(type) ? type : undefined
}

// `MediaStream.addTrack()`/`removeTrack()` called from script do not fire
// `addtrack`/`removetrack` (only tracks added by the browser do). Components
// that play or analyse a remote stream listen to those events, so announce
// every change ourselves; otherwise a player mounted before the remote audio
// arrives stays silent.
function announceTrack(stream: MediaStream, type: 'addtrack' | 'removetrack', track: MediaStreamTrack) {
  if (typeof stream.dispatchEvent !== 'function') return
  stream.dispatchEvent(typeof MediaStreamTrackEvent === 'function'
    ? new MediaStreamTrackEvent(type, { track })
    : new Event(type))
}

function isMediaState(value: unknown): value is MediaState {
  return typeof value === 'object' && value !== null
    && 'micEnabled' in value && typeof value.micEnabled === 'boolean'
    && 'cameraEnabled' in value && typeof value.cameraEnabled === 'boolean'
    && (!('screenEnabled' in value) || typeof value.screenEnabled === 'boolean')
}

// Both clients reserve audio, camera and screen in this order. The video
// transceiver identifies the source even when its sender has no active track.
function isScreenTransceiver(pc: RTCPeerConnection, transceiver: RTCRtpTransceiver) {
  return pc.getTransceivers().filter(item => item.receiver.track.kind === 'video')[1] === transceiver
}

export function connectRoomMedia(socket: Socket, roomId: string, update: (peers: RemotePeer[]) => void) {
  const links = new Map<string, Link>()
  let config: Promise<RTCConfiguration> | undefined
  let stream: MediaStream | null = null
  let screen: MediaStreamTrack | null = null
  let media = mediaOff
  let joined = false
  // Socket id of the last join. The browsers talk directly, so a socket drop
  // must not close the peer connections: on return the server says whether
  // the others kept them (`resumedFrom`) or will negotiate from scratch.
  let selfId: string | undefined
  const publish = () => update([...links.values()].map(link => ({ ...link.remote })))
  const deviceTrack = (kind: string) => stream?.getTracks().find(track => track.kind === kind && track.readyState !== 'ended')
  function trackFor(pc: RTCPeerConnection, transceiver: RTCRtpTransceiver) {
    return isScreenTransceiver(pc, transceiver) ? screen : deviceTrack(transceiver.receiver.track.kind) ?? null
  }
  function remove(id: string) {
    const link = links.get(id)
    if (!link) return
    links.delete(id)
    clearTimeout(link.timer)
    clearInterval(link.qualityTimer)
    link.pc.close()
    publish()
  }
  function reset() {
    joined = false
    config = undefined
    for (const id of links.keys()) remove(id)
  }
  function configuration() {
    return config ??= socket.timeout(5000).emitWithAck('webrtc:config', { roomId })
      .then(ack => ack?.ok ? ack.data : Promise.reject(new Error('Configuración ICE no disponible')))
  }
  function run(link: Link, work: () => Promise<void>) {
    link.queue = link.queue.then(async () => {
      if (links.get(link.remote.peerId) === link) await work()
    }).catch(() => {
      if (links.get(link.remote.peerId) !== link) return
      link.remote.status = 'failed'
      publish()
    })
  }
  async function offer(link: Link, restart = false) {
    const { pc, remote } = link
    await pc.setLocalDescription(await pc.createOffer({ iceRestart: restart }))
    socket.emit('webrtc:offer', { roomId, to: remote.peerId, description: pc.localDescription })
  }
  function report(link: Link) {
    const state = link.pc.connectionState
    if (!REPORTED_STATES.has(state) || !joined || !socket.connected) return
    const send = (type?: string) => {
      if (!socket.connected || links.get(link.remote.peerId) !== link) return
      socket.emit('webrtc:connection-state', { roomId, peerId: link.remote.peerId, state,
        restarts: Math.min(link.restarts, 100), ...(type ? { candidateType: type } : {}) })
    }
    if (state !== 'connected') return send()
    candidateType(link.pc).catch(() => undefined).then(send)
  }
  // Keep trying to recover instead of giving up after one ICE restart: a link
  // that stays `failed` leaves that person silent until the page reloads.
  function deadline(link: Link, delay = 12000) {
    clearTimeout(link.timer)
    link.timer = window.setTimeout(() => {
      if (links.get(link.remote.peerId) !== link || link.pc.connectionState === 'connected') return
      link.attempts += 1
      link.remote.status = link.attempts > 2 ? 'failed' : 'retrying'
      const state = link.pc.signalingState
      if (link.initiator && joined && socket.connected && state !== 'closed' && state !== 'have-remote-offer') {
        link.restarts += 1
        run(link, () => offer(link, true))
      }
      if (link.attempts < MAX_RECOVERY_ATTEMPTS) deadline(link, Math.min(30000, 8000 + link.attempts * 4000))
      publish()
    }, delay)
  }
  function add(peer: Peer, initiator = Boolean(socket.id && socket.id < peer.peerId)) {
    if (peer.peerId === socket.id || links.has(peer.peerId) || !window.RTCPeerConnection) return
    const pc = new RTCPeerConnection()
    const remote: RemotePeer = { ...peer, media: peer.media ?? mediaOff, stream: new MediaStream(), screenStream: new MediaStream(), status: 'connecting' }
    const link: Link = { remote, pc, queue: Promise.resolve(), pending: [], initiator, attempts: 0, restarts: 0, bitrates: new Map() }
    const current = () => links.get(remote.peerId) === link
    links.set(peer.peerId, link)
    // With identity-only presence, synchronize device toggles directly between browsers.
    if (!peer.media) {
      const channel = pc.createDataChannel('media-state', { negotiated: true, id: 0 })
      link.stateChannel = channel
      channel.onopen = () => { if (channel.readyState === 'open') channel.send(JSON.stringify(media)) }
      channel.onmessage = ({ data }) => {
        if (typeof data !== 'string' || data.length > 256 || !current()) return
        let state: unknown
        try { state = JSON.parse(data) } catch { return }
        if (isMediaState(state)) { remote.media = state; publish() }
      }
    }
    // A stable ordering gives each pair one offerer, including simultaneous joins.
    if (initiator) {
      for (const source of ['audio', 'camera', 'screen']) {
        const kind = source === 'audio' ? 'audio' : 'video'
        const track = source === 'screen' ? screen : deviceTrack(kind)
        const transceiver = pc.addTransceiver(track ?? kind, { direction: 'sendrecv' })
        if (kind === 'video') preferEfficientCodecs(transceiver)
      }
    }
    pc.ontrack = ({ track, transceiver }) => {
      if (!current()) return
      const target = isScreenTransceiver(pc, transceiver) ? remote.screenStream : remote.stream
      for (const current of target.getTracks()) {
        if (current.kind === track.kind && current !== track) {
          target.removeTrack(current)
          announceTrack(target, 'removetrack', current)
        }
      }
      if (!target.getTracks().includes(track)) {
        target.addTrack(track)
        announceTrack(target, 'addtrack', track)
      }
      publish()
    }
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && socket.connected) socket.emit('webrtc:ice-candidate', { roomId, to: remote.peerId, candidate: candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
      if (!current()) return
      report(link)
      if (pc.connectionState === 'connected') {
        clearTimeout(link.timer)
        remote.status = 'connected'
        link.attempts = 0
        watchQuality(link, () => links.size)
      } else if (pc.connectionState === 'disconnected') {
        // Browsers often recover a brief interruption on their own.
        remote.status = 'retrying'
        deadline(link, 5000)
      } else if (pc.connectionState === 'failed') {
        remote.status = 'retrying'
        deadline(link, 1500)
      }
      publish()
    }
    publish()
    deadline(link)
    run(link, async () => {
      const settings = await configuration()
      if (pc.signalingState === 'closed') return
      pc.setConfiguration(settings)
      if (initiator) await offer(link)
    })
    return link
  }
  socket.on('room:peers', event => {
    if (event.roomId !== roomId) return
    // Same socket, or the server kept our place after a network drop: the
    // others still hold these peer connections, so keep them and only drop
    // the people who left meanwhile. Otherwise everyone negotiates again.
    const continuing = selfId !== undefined && (selfId === socket.id || event.resumedFrom === selfId)
    const present = new Map<string, Peer>(event.peers.map((peer: Peer) => [peer.peerId, peer]))
    for (const [id, link] of [...links]) {
      const peer = present.get(id)
      if (!continuing || !peer) remove(id)
      else if (peer.media && isMediaState(peer.media)) link.remote.media = peer.media
    }
    selfId = socket.id
    joined = true
    event.peers.forEach((peer: Peer) => add(peer))
    publish()
    socket.emit('room:media-state', { roomId, media })
  })
  // The same person came back with a new socket: keep the peer connection and
  // only rename it, so audio and video continue without renegotiating.
  socket.on('room:peer-replaced', event => {
    if (event.roomId !== roomId || typeof event.previousPeerId !== 'string' || !event.peer) return
    const link = links.get(event.previousPeerId)
    if (!link || links.has(event.peer.peerId)) {
      if (link) remove(event.previousPeerId)
      add(event.peer)
      return
    }
    links.delete(event.previousPeerId)
    link.remote.peerId = event.peer.peerId
    if (isMediaState(event.peer.media)) link.remote.media = event.peer.media
    links.set(event.peer.peerId, link)
    publish()
  })
  socket.on('room:peer-joined', event => { if (event.roomId === roomId) add(event.peer) })
  socket.on('room:peer-left', event => { if (event.roomId === roomId) remove(event.peerId) })
  socket.on('room:peer-media', event => {
    const link = links.get(event.peerId)
    if (event.roomId === roomId && link && isMediaState(event.media)) { link.remote.media = event.media; publish() }
  })
  for (const type of ['offer', 'answer', 'ice-candidate']) {
    socket.on('webrtc:' + type, event => {
      const link = links.get(event.from)
      if (!link || event.roomId !== roomId) return
      signal(link, type, event)
    })
  }
  function signal(link: Link, type: string, event: { from: string; candidate?: RTCIceCandidateInit; description?: RTCSessionDescriptionInit }, rebuilt = false) {
    run(link, async () => {
      const pc = link.pc
      if (type === 'ice-candidate') {
        if (pc.remoteDescription) await pc.addIceCandidate(event.candidate)
        else if (event.candidate) link.pending.push(event.candidate)
        return
      }
      try {
        await pc.setRemoteDescription(event.description!)
      } catch (error) {
        // A peer that rebuilt its side (for example after both sockets
        // dropped at once) sends an offer this connection cannot accept.
        // Start a fresh answering connection with that offer.
        if (rebuilt || type !== 'offer' || links.get(link.remote.peerId) !== link) throw error
        const { peerId, uid, media: state } = link.remote
        remove(peerId)
        const fresh = add({ peerId, uid, media: state }, false)
        if (fresh) signal(fresh, type, event, true)
        return
      }
      for (const ice of link.pending.splice(0)) await pc.addIceCandidate(ice)
      if (type === 'offer') {
        for (const transceiver of pc.getTransceivers()) {
          transceiver.direction = 'sendrecv'
          if (transceiver.receiver.track.kind === 'video') preferEfficientCodecs(transceiver)
          const track = trackFor(pc, transceiver)
          if (transceiver.sender.track !== track) await transceiver.sender.replaceTrack(track)
        }
        await pc.setLocalDescription(await pc.createAnswer())
        socket.emit('webrtc:answer', { roomId, to: link.remote.peerId, description: pc.localDescription })
      }
    })
  }
  // Only an intentional disconnection closes the calls. While Socket.IO
  // reconnects, audio and video keep flowing between the browsers.
  socket.on('disconnect', () => {
    joined = false
    if (!socket.active) reset()
  })
  return {
    setLocal(next: MediaStream | null, state: MediaState, presentationTrack: MediaStreamTrack | null = null) {
      stream = next
      screen = presentationTrack?.readyState === 'ended' ? null : presentationTrack
      media = state
      const camera = deviceTrack('video')
      if (camera) camera.contentHint = 'motion'
      if (screen) screen.contentHint = 'detail'
      if (joined && socket.connected) socket.emit('room:media-state', { roomId, media })
      for (const link of links.values()) run(link, async () => {
        if (link.stateChannel?.readyState === 'open') link.stateChannel.send(JSON.stringify(state))
        for (const transceiver of link.pc.getTransceivers()) {
          const track = trackFor(link.pc, transceiver)
          if (transceiver.sender.track !== track) await transceiver.sender.replaceTrack(track)
        }
      })
    },
    leave() {
      if (socket.connected) socket.emit('room:leave', { roomId })
      reset()
    },
  }
}
