import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { connectRoomMedia, mediaOff } from '../src/services/roomMedia.ts'
import { selectPresentationTracks } from '../src/utils/presentationTracks.ts'

function setup(t, id) {
  const roomId = 'ABCDEFGH'
  const sent = []
  const events = new Map()
  const links = []
  class Connection {
    constructor() { links.push(this) }
    candidates = []
    senders = []
    signalingState = 'stable'
    setConfiguration(value) { this.config = value }
    addTransceiver(trackOrKind) {
      const track = typeof trackOrKind === 'string' ? null : trackOrKind
      const kind = track?.kind ?? trackOrKind
      this.senders.push({ receiver: { track: { kind } }, sender: {
        track, async replaceTrack(track) { this.track = track },
      } })
    }
    createDataChannel() {
      this.channel = { readyState: 'connecting', sent: [], send(value) { this.sent.push(JSON.parse(value)) } }
      return this.channel
    }
    getTransceivers() { return this.senders }
    async createOffer(options) { this.offers = [...(this.offers ?? []), options ?? {}]; return { type: 'offer', sdp: 'offer' } }
    async createAnswer() { return { type: 'answer', sdp: 'answer' } }
    async setLocalDescription(sdp) { this.localDescription = sdp }
    async setRemoteDescription(sdp) {
      this.remoteDescription = sdp
      if (sdp.type === 'offer') for (const kind of ['audio','video','video']) this.addTransceiver(kind)
    }
    async addIceCandidate(candidate) { this.candidates.push(candidate) }
    close() { this.signalingState = 'closed' }
  }
  t.after(() => {
    delete globalThis.window
    delete globalThis.RTCPeerConnection
    delete globalThis.MediaStream
  })
  globalThis.window = { RTCPeerConnection: Connection, setTimeout }
  globalThis.RTCPeerConnection = Connection
  globalThis.MediaStream = class {
    tracks = []
    getTracks() { return this.tracks }
    addTrack(track) { this.tracks.push(track) }
    removeTrack(track) { this.tracks = this.tracks.filter(value => value !== track) }
    events = []
    dispatchEvent(event) { this.events.push(event.type) }
  }
  const socket = { id, connected: true, active: true, on: (event, handler) => events.set(event, handler),
    emit: (event, payload) => sent.push([event,payload]),
    timeout: () => ({ emitWithAck: async () => ({ ok:true, data: { iceServers: [] } }) }) }
  let peers = []
  const session = connectRoomMedia(socket, roomId, list => { peers = list })
  t.after(() => session.leave())
  return { roomId, session, sent, links, socket, peers: () => peers,
    receive: (event, data) => events.get(event)({ roomId, ...data }) }
}

test('una conexión por par remoto, sin duplicados, y limpieza al salir', async t => {
  const env = setup(t, 'A')
  const peers = ['A','B','C'].map(peerId => ({ peerId, uid: peerId, media: mediaOff }))
  env.receive('room:peers', { peers })
  env.receive('room:peer-joined', { peer: peers[1] })
  await flush()
  assert.equal(env.links.length, 2)
  assert.deepEqual(env.sent.filter(([e]) => e === 'webrtc:offer').map(([,p]) => p.to), ['B','C'])
  env.receive('room:peer-left', { peerId:'B', roomId:'OTRASALA' })
  assert.equal(env.peers().length, 2)
  env.receive('room:peer-left', { peerId:'B' })
  assert.equal(env.links[0].signalingState, 'closed')
  assert.equal(env.peers().length, 1)
  env.session.leave()
  assert.equal(env.links[1].signalingState, 'closed')
  assert.equal(env.sent.at(-1)[0], 'room:leave')
})

test('el receptor conserva ICE temprano y adjunta audio y video al responder', async t => {
  const env = setup(t,'B')
  const tracks = [{kind:'audio'}, {kind:'video'}]
  env.session.setLocal({getTracks: () => tracks}, { micEnabled:true, cameraEnabled:true })
  env.receive('room:peers', { peers:[{peerId:'A',uid:'ana',media:mediaOff}] })
  env.receive('webrtc:ice-candidate', {from:'A',candidate:{candidate:'ice'}})
  env.receive('webrtc:offer', {from:'A',description:{type:'offer',sdp:'offer'}})
  await flush()
  assert.deepEqual(env.links[0].candidates, [{candidate:'ice'}])
  assert.deepEqual(env.links[0].senders.map(t => t.sender.track), [...tracks, null])
  assert.equal(env.sent.at(-1)[0], 'webrtc:answer')
  env.receive('room:peer-media', { peerId:'A', media:{micEnabled:true,cameraEnabled:false} })
  assert.equal(env.peers()[0].media.micEnabled,true)
  env.session.setLocal(null,mediaOff)
  await flush()
  assert.deepEqual(env.links[0].senders.map(t => t.sender.track), [null,null,null])
})

test('envía pantalla y cámara simultáneamente y actualiza cada fuente sin renegociar', async t => {
  const env = setup(t, 'A')
  const mic = { kind: 'audio', readyState: 'live' }
  const camera = { kind: 'video', readyState: 'live' }
  const screen = { kind: 'video', readyState: 'live' }
  const mixed = { kind: 'audio', readyState: 'live' }
  const devices = [mic, camera]
  const options = { micEnabled: true, cameraEnabled: true }
  const outgoing = (capture, audio) => ({ getTracks: () => selectPresentationTracks(devices, capture, audio) })
  env.session.setLocal(outgoing(null), options)
  env.receive('room:peers', { peers: [{ peerId: 'B', uid: 'bea', media: mediaOff }] })
  await flush()
  const tracks = () => env.links[0].senders.map(({ sender }) => sender.track)
  assert.deepEqual(tracks(), [...devices, null])

  env.session.setLocal(outgoing(screen, mixed), { ...options, screenEnabled: true }, screen)
  await flush()
  assert.deepEqual(tracks(), [mixed, camera, screen])
  assert.equal(screen.contentHint, 'detail')

  env.session.setLocal({ getTracks: () => [mic] }, { micEnabled: true, cameraEnabled: false, screenEnabled: true }, screen)
  await flush()
  assert.deepEqual(tracks(), [mic, null, screen])

  env.session.setLocal(outgoing(null), options)
  await flush()
  assert.deepEqual(tracks(), [...devices, null])
  assert.equal(camera.contentHint, 'motion')
  assert.equal(env.links.length, 1)
  assert.equal(env.sent.filter(([event]) => event === 'webrtc:offer').length, 1)
})

test('separa las pistas remotas aunque llegue primero la pantalla', async t => {
  const env = setup(t, 'A')
  env.receive('room:peers', { peers: [{ peerId: 'B', uid: 'bea', media: mediaOff }] })
  await flush()
  const link = env.links[0]
  const [audio, camera, screen] = link.getTransceivers()
  const restored = { kind: 'video', id: 'camera-restored' }
  for (const transceiver of [screen, audio, camera]) link.ontrack({ track: transceiver.receiver.track, transceiver })
  link.ontrack({ track: restored, transceiver: camera })
  assert.deepEqual(env.peers()[0].stream.getTracks(), [audio.receiver.track, restored])
  assert.deepEqual(env.peers()[0].screenStream.getTracks(), [screen.receiver.track])
})

test('los dos navegadores reciben un estado inicial cuando Realtime solo anuncia peerId y uid', async t => {
  const first = setup(t, 'A')
  first.receive('room:peer-joined', { peer: { peerId: 'B', uid: 'bea' } })
  const second = setup(t, 'B')
  second.receive('room:peers', { peers: [{ peerId: 'A', uid: 'ana' }, { peerId: 'B', uid: 'bea' }] })
  for (const env of [first, second]) {
    assert.equal(env.peers().length, 1)
    assert.equal(env.peers()[0].media.cameraEnabled, false)
    assert.equal(env.peers()[0].media.micEnabled, false)
  }
  const channel = first.links[0].channel
  channel.readyState = 'open'
  channel.onopen()
  const enabled = { micEnabled: true, cameraEnabled: true }
  second.links[0].channel.onmessage({ data: JSON.stringify(channel.sent[0]) })
  first.session.setLocal(null, enabled)
  await flush()
  second.links[0].channel.onmessage({ data: JSON.stringify(channel.sent.at(-1)) })
  assert.deepEqual(second.peers()[0].media, enabled)
  second.receive('room:peer-media', { peerId: 'A' })
  assert.deepEqual(second.peers()[0].media, enabled)
})

const peer = (peerId, media = mediaOff) => ({ peerId, uid: 'uid-' + peerId, media })

test('TS-10: una caída breve del socket no cierra las llamadas y al volver solo se quita a quien salió', async t => {
  const env = setup(t, 'A')
  env.receive('room:peers', { peers: [peer('A'), peer('B'), peer('C')] })
  await flush()
  assert.equal(env.links.length, 2)
  env.socket.connected = false
  env.receive('disconnect', {})
  assert.ok(env.links.every(link => link.signalingState !== 'closed'))
  assert.equal(env.peers().length, 2)
  // Vuelve con otro socket y el servidor conservó su lugar: C salió mientras tanto.
  env.socket.id = 'A2'
  env.socket.connected = true
  env.receive('room:peers', { resumedFrom: 'A', peers: [peer('A2'), peer('B', { micEnabled: true, cameraEnabled: false })] })
  await flush()
  assert.equal(env.links.length, 2, 'no crea conexiones nuevas')
  assert.notEqual(env.links[0].signalingState, 'closed')
  assert.equal(env.links[1].signalingState, 'closed')
  assert.deepEqual(env.peers().map(item => [item.peerId, item.media.micEnabled]), [['B', true]])
})

test('TS-10: si el servidor no conservó su lugar, cierra las llamadas anteriores y negocia de nuevo', async t => {
  const env = setup(t, 'A')
  env.receive('room:peers', { peers: [peer('A'), peer('B')] })
  await flush()
  env.socket.connected = false
  env.receive('disconnect', {})
  env.socket.id = 'A2'
  env.socket.connected = true
  env.receive('room:peers', { peers: [peer('A2'), peer('B')] })
  await flush()
  assert.equal(env.links.length, 2)
  assert.equal(env.links[0].signalingState, 'closed')
  assert.deepEqual(env.sent.filter(([e]) => e === 'webrtc:offer').map(([, p]) => p.to), ['B', 'B'])
})

test('TS-10: una desconexión intencional sí cierra las llamadas', async t => {
  const env = setup(t, 'A')
  env.receive('room:peers', { peers: [peer('A'), peer('B')] })
  await flush()
  env.socket.active = false
  env.receive('disconnect', {})
  assert.equal(env.links[0].signalingState, 'closed')
  assert.equal(env.peers().length, 0)
})

test('TS-10: room:peer-replaced cambia el peerId sin cerrar la conexión ni renegociar', async t => {
  const env = setup(t, 'A')
  env.receive('room:peers', { peers: [peer('A'), peer('B')] })
  await flush()
  const offers = env.sent.filter(([e]) => e === 'webrtc:offer').length
  env.receive('room:peer-replaced', { previousPeerId: 'B', peer: peer('B2', { micEnabled: true, cameraEnabled: true }) })
  assert.equal(env.links.length, 1)
  assert.notEqual(env.links[0].signalingState, 'closed')
  assert.deepEqual(env.peers().map(item => [item.peerId, item.media.cameraEnabled]), [['B2', true]])
  env.receive('webrtc:answer', { from: 'B2', description: { type: 'answer', sdp: 'answer' } })
  await flush()
  assert.equal(env.links[0].remoteDescription.type, 'answer')
  env.links[0].onicecandidate({ candidate: { toJSON: () => ({ candidate: 'c' }) } })
  assert.equal(env.sent.at(-1)[1].to, 'B2')
  assert.equal(env.sent.filter(([e]) => e === 'webrtc:offer').length, offers)
})

test('TS-10: sigue reintentando ICE después del primer fallo y lo reporta al servidor', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const env = setup(t, 'A')
  env.receive('room:peers', { peers: [peer('A'), peer('B')] })
  await flush()
  const pc = env.links[0]
  pc.connectionState = 'failed'
  pc.onconnectionstatechange()
  assert.deepEqual(env.sent.at(-1), ['webrtc:connection-state', { roomId: env.roomId, peerId: 'B', state: 'failed', restarts: 0 }])
  for (const wait of [1500, 12000, 16000, 20000]) {
    t.mock.timers.tick(wait)
    await flush()
  }
  const restarts = pc.offers.filter(options => options.iceRestart)
  assert.equal(restarts.length, 4, 'un reinicio por intento, no solo uno')
  assert.equal(env.peers()[0].status, 'failed')
  pc.connectionState = 'connected'
  pc.onconnectionstatechange()
  assert.equal(env.peers()[0].status, 'connected')
})

test('avisa addtrack y removetrack al llegar las pistas remotas para que el audio se reproduzca', async t => {
  const env = setup(t, 'B')
  env.receive('room:peers', { peers: [peer('A'), peer('B')] })
  env.receive('webrtc:offer', { from: 'A', description: { type: 'offer', sdp: 'offer' } })
  await flush()
  const pc = env.links[0]
  const [audio] = pc.getTransceivers()
  const stream = env.peers()[0].stream
  pc.ontrack({ track: { kind: 'audio', id: 'a1' }, transceiver: audio })
  assert.deepEqual(stream.events, ['addtrack'])
  pc.ontrack({ track: stream.getTracks()[0], transceiver: audio })
  assert.deepEqual(stream.events, ['addtrack'], 'la misma pista no se anuncia dos veces')
  pc.ontrack({ track: { kind: 'audio', id: 'a2' }, transceiver: audio })
  assert.deepEqual(stream.events, ['addtrack', 'removetrack', 'addtrack'])
  assert.deepEqual(stream.getTracks().map(track => track.id), ['a2'])
})
