/** Same-origin handoff between live tabs. Only the selected tab sends tokens. */
export const TAB_SESSION_CHANNEL = 'estudiemos:session-handoff:v1'

export type TabSession = { uid: string; idToken: string; refreshToken: string | null }
type Channel = Pick<BroadcastChannel, 'addEventListener' | 'removeEventListener' | 'postMessage'>
type Envelope = { type: string; requestId: string; tabId?: unknown; uid?: unknown; session?: unknown }

function envelope(data: unknown): Envelope | null {
  if (!data || typeof data !== 'object' || !('type' in data) || typeof data.type !== 'string'
    || !('requestId' in data) || typeof data.requestId !== 'string') return null
  return data as Envelope
}

function isTabSession(value: unknown): value is TabSession {
  return !!value && typeof value === 'object'
    && 'uid' in value && typeof value.uid === 'string' && !!value.uid
    && 'idToken' in value && typeof value.idToken === 'string' && !!value.idToken
    && 'refreshToken' in value && (value.refreshToken === null || typeof value.refreshToken === 'string')
}

export function respondToTabSessions(channel: Channel, tabId: string, current: () => TabSession | null) {
  function receive(event: MessageEvent) {
    const message = envelope(event.data)
    if (!message || (message.type !== 'discover' && message.type !== 'take')) return
    const session = current()
    if (!session) return
    if (message.type === 'discover') {
      channel.postMessage({ type: 'offer', requestId: message.requestId, tabId, uid: session.uid })
    } else if (message.tabId === tabId && message.uid === session.uid) {
      channel.postMessage({ type: 'session', requestId: message.requestId, tabId, session })
    }
  }
  channel.addEventListener('message', receive)
  return () => channel.removeEventListener('message', receive)
}

export function requestTabSession(channel: Channel, requestId: string, signal: AbortSignal,
  { discoveryMs = 600, responseMs = 1200 } = {}): Promise<TabSession | null> {
  if (signal.aborted) return Promise.resolve(null)
  return new Promise(resolve => {
    const offers = new Map<string, string>()
    let selection: { uid: string; tabId: string } | undefined
    let timer: ReturnType<typeof setTimeout>
    function finish(session: TabSession | null) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      channel.removeEventListener('message', receive)
      resolve(session)
    }
    function abort() { finish(null) }
    function receive(event: MessageEvent) {
      const msg = envelope(event.data)
      if (!msg || msg.requestId !== requestId || signal.aborted) return
      if (!selection && msg.type === 'offer' && typeof msg.uid === 'string' && msg.uid
        && typeof msg.tabId === 'string' && msg.tabId && !offers.has(msg.uid)) {
        offers.set(msg.uid, msg.tabId)
      } else if (selection && msg.type === 'session' && msg.tabId === selection.tabId
        && isTabSession(msg.session) && msg.session.uid === selection.uid) {
        finish(msg.session)
      }
    }
    channel.addEventListener('message', receive)
    signal.addEventListener('abort', abort, { once: true })
    timer = setTimeout(() => {
      // Do not pick a user implicitly if distinct accounts are open.
      if (offers.size !== 1) { finish(null); return }
      const [[uid, tabId]] = offers
      selection = { uid, tabId }
      timer = setTimeout(abort, responseMs)
      try { channel.postMessage({ type: 'take', requestId, ...selection }) } catch { finish(null) }
    }, discoveryMs)
    try { channel.postMessage({ type: 'discover', requestId }) } catch { finish(null) }
  })
}

export async function restoreTabSession<T extends { uid: string }>({ signal, canRestore, request, validate, store }: {
  signal: AbortSignal
  canRestore: () => boolean
  request: () => Promise<TabSession | null>
  validate: (session: TabSession, signal: AbortSignal) => Promise<T | null>
  store: (session: TabSession, user: T) => void
}): Promise<T | null> {
  const empty = () => !signal.aborted && canRestore()
  if (!empty()) return null
  try {
    const session = await request()
    if (!session || !empty()) return null
    const user = await validate(session, signal)
    if (user?.uid !== session.uid || !empty()) return null
    store(session, user)
    return user
  } catch {
    return null
  }
}
