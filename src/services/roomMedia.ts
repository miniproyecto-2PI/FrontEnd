import type { Socket } from 'socket.io-client'

export interface MediaState { micEnabled: boolean; cameraEnabled: boolean; screenEnabled?: boolean }
interface Peer { peerId: string; uid: string; media?: MediaState }
export interface RemotePeer extends Peer {
  media: MediaState
  stream: MediaStream
  status: 'connecting' | 'connected' | 'retrying' | 'failed'
}
interface Link {
  remote: RemotePeer
  pc: RTCPeerConnection
  stateChannel?: RTCDataChannel
  pending: RTCIceCandidateInit[]
  queue: Promise<void>
  timer?: number
  retried: boolean
  bitrate?: number
  adapting?: boolean
  qualityTimer?: number
}
export const mediaOff: MediaState = { micEnabled: false, cameraEnabled: false }

const MIN_VIDEO_BITRATE = 180_000
const MAX_VIDEO_BITRATE = 2_800_000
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

function videoSender(pc: RTCPeerConnection) {
  return pc.getTransceivers().find(transceiver => transceiver.sender?.track?.kind === 'video')?.sender
}

async function applyBitrate(link: Link, bitrate: number) {
  const sender = videoSender(link.pc)
  if (!sender || typeof sender.getParameters !== 'function') return
  const parameters = sender.getParameters()
  if (!parameters.encodings?.length) return
  const encoding = parameters.encodings[0]
  if (Math.abs((encoding.maxBitrate ?? 0) - bitrate) < bitrate * 0.12) return
  encoding.maxBitrate = bitrate
  parameters.degradationPreference = 'balanced'
  try { await sender.setParameters(parameters) } catch { /* Renegotiation in progress. */ }
}

async function adaptBitrate(link: Link) {
  if (link.adapting || link.pc.connectionState !== 'connected' || typeof link.pc.getStats !== 'function') return
  const sender = videoSender(link.pc)
  if (!sender?.track) return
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
    const base = videoBitrateFor(sender.track)
    let next = link.bitrate ?? base
    // Adaptive bitrate: drop fast on loss, climb slowly when there is headroom.
    if (loss > 0.06) next *= 0.65
    else if (loss < 0.02 && available > next * 1.4) next = Math.min(base, next * 1.25)
    if (available > 0) next = Math.min(next, available * 0.85)
    next = Math.round(Math.min(base, Math.max(MIN_VIDEO_BITRATE, next)))
    link.bitrate = next
    await applyBitrate(link, next)
  } catch { /* Quality metrics are best effort. */ }
  finally { link.adapting = false }
}

function watchQuality(link: Link) {
  if (link.qualityTimer || typeof window.setInterval !== 'function') return
  link.qualityTimer = window.setInterval(() => { void adaptBitrate(link) }, 4000)
  const track = videoSender(link.pc)?.track
  if (track) {
    link.bitrate = videoBitrateFor(track)
    void applyBitrate(link, link.bitrate)
  }
}

function isMediaState(value: unknown): value is MediaState {
  return typeof value === 'object' && value !== null
    && 'micEnabled' in value && typeof value.micEnabled === 'boolean'
    && 'cameraEnabled' in value && typeof value.cameraEnabled === 'boolean'
    && (!('screenEnabled' in value) || typeof value.screenEnabled === 'boolean')
}

export function connectRoomMedia(socket: Socket, roomId: string, update: (peers: RemotePeer[]) => void) {
  const links = new Map<string, Link>()
  let config: Promise<RTCConfiguration> | undefined
  let stream: MediaStream | null = null
  let media = mediaOff
  let joined = false
  const publish = () => update([...links.values()].map(link => ({ ...link.remote })))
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
  function deadline(link: Link) {
    clearTimeout(link.timer)
    link.timer = window.setTimeout(() => {
      if (link.pc.connectionState === 'connected') return
      if (!link.retried) {
        link.retried = true
        link.remote.status = 'retrying'
        if (socket.id && socket.id < link.remote.peerId && link.pc.signalingState === 'stable') run(link, () => offer(link, true))
        deadline(link)
      } else link.remote.status = 'failed'
      publish()
    }, 12000)
  }
  function add(peer: Peer) {
    if (peer.peerId === socket.id || links.has(peer.peerId) || !window.RTCPeerConnection) return
    const pc = new RTCPeerConnection()
    const remote: RemotePeer = { ...peer, media: peer.media ?? mediaOff, stream: new MediaStream(), status: 'connecting' }
    const link: Link = { remote, pc, queue: Promise.resolve(), pending: [], retried: false }
    links.set(peer.peerId, link)
    // With identity-only presence, synchronize device toggles directly between browsers.
    if (!peer.media) {
      const channel = pc.createDataChannel('media-state', { negotiated: true, id: 0 })
      link.stateChannel = channel
      channel.onopen = () => { if (channel.readyState === 'open') channel.send(JSON.stringify(media)) }
      channel.onmessage = ({ data }) => {
        if (typeof data !== 'string' || data.length > 256 || links.get(peer.peerId) !== link) return
        let state: unknown
        try { state = JSON.parse(data) } catch { return }
        if (isMediaState(state)) { remote.media = state; publish() }
      }
    }
    // A stable ordering gives each pair one offerer, including simultaneous joins.
    const initiator = Boolean(socket.id && socket.id < peer.peerId)
    if (initiator) {
      for (const kind of ['audio', 'video']) {
        const track = stream?.getTracks().find(t => t.kind === kind && t.readyState !== 'ended')
        const transceiver = pc.addTransceiver(track ?? kind, { direction: 'sendrecv' })
        if (kind === 'video') preferEfficientCodecs(transceiver)
      }
    }
    pc.ontrack = ({ track }) => {
      // Keep a single track per kind. When a peer replaces its camera the
      // browser can add a second video track and the <video> element may keep
      // rendering the old (ended) one, which looks like a solid-colored box.
      for (const current of remote.stream.getTracks()) {
        if (current.kind === track.kind && current !== track) remote.stream.removeTrack(current)
      }
      remote.stream.addTrack(track)
      publish()
    }
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && socket.connected) socket.emit('webrtc:ice-candidate', { roomId, to: peer.peerId, candidate: candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
      if (links.get(peer.peerId) !== link) return
      if (pc.connectionState === 'connected') {
        clearTimeout(link.timer)
        remote.status = 'connected'
        link.retried = false
        watchQuality(link)
      } else if (['disconnected', 'failed'].includes(pc.connectionState)) {
        remote.status = 'retrying'
        deadline(link)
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
  }
  socket.on('room:peers', event => {
    if (event.roomId !== roomId) return
    joined = true
    event.peers.forEach(add)
    socket.emit('room:media-state', { roomId, media })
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
      run(link, async () => {
        const pc = link.pc
        if (type === 'ice-candidate') {
          if (pc.remoteDescription) await pc.addIceCandidate(event.candidate)
          else link.pending.push(event.candidate)
          return
        }
        await pc.setRemoteDescription(event.description)
        for (const ice of link.pending.splice(0)) await pc.addIceCandidate(ice)
        if (type === 'offer') {
          for (const transceiver of pc.getTransceivers()) {
            transceiver.direction = 'sendrecv'
            if (transceiver.receiver.track.kind === 'video') preferEfficientCodecs(transceiver)
            const track = stream?.getTracks().find(t => t.kind === transceiver.receiver.track.kind)
            if (track) await transceiver.sender.replaceTrack(track)
          }
          await pc.setLocalDescription(await pc.createAnswer())
          socket.emit('webrtc:answer', { roomId, to: event.from, description: pc.localDescription })
        }
      })
    })
  }
  socket.on('disconnect', reset)
  return {
    setLocal(next: MediaStream | null, state: MediaState) {
      stream = next
      media = state
      next?.getTracks().filter(track => track.kind === 'video')
        .forEach(track => { track.contentHint = state.screenEnabled ? 'detail' : 'motion' })
      if (joined && socket.connected) socket.emit('room:media-state', { roomId, media })
      for (const link of links.values()) run(link, async () => {
        if (link.stateChannel?.readyState === 'open') link.stateChannel.send(JSON.stringify(state))
        for (const transceiver of link.pc.getTransceivers()) {
          const track = next?.getTracks().find(t => t.kind === transceiver.receiver.track.kind) ?? null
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
