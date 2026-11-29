import { auth, isFirebaseConfigured } from '../config/firebase'
import { ApiError, NETWORK_ERROR_MESSAGE, TIMEOUT_MESSAGE, parseApiError } from './apiErrors'
import {
  clearSessionTokens,
  tokenUid,
  getAccessToken,
  getRefreshToken,
  notifySessionExpired,
  saveSessionTokens,
} from './session'

/**
 * Cliente HTTP único para la API REST (Sprint 2+).
 * - Agrega `Authorization: Bearer <ID token>`.
 * - Si la API responde 401, intenta renovar la sesión una vez y repite la petición.
 * - Traduce cualquier fallo al contrato TS-05 (ApiError con code, message y fields).
 */

const REQUEST_TIMEOUT_MS = 30_000

/** VITE_API_URL apunta a un endpoint completo (TS-00); de ahí se toma solo el origen. */
export function getApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_URL as string | undefined
  if (!envUrl) return 'http://localhost:3000'
  try {
    const parsed = new URL(envUrl)
    return `${parsed.protocol}//${parsed.host}`
  } catch {
    return 'http://localhost:3000'
  }
}

export interface ApiSuccess<T> {
  data: T
  message: string
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  formData?: FormData
  signal?: AbortSignal
  cache?: RequestCache
  /** false para endpoints públicos. Por defecto envía el token. */
  auth?: boolean
}

const renewals = new Map<string, Promise<string | null>>()

async function requestNewToken(original: string): Promise<string | null> {
  const uid = tokenUid(original)
  if (!uid) return null
  let refreshToken = getRefreshToken()
  try {
    let idToken: string
    if (refreshToken) {
      const response = await fetch(`${getApiBaseUrl()}/api/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
      if (!response.ok) return null
      const { data } = await response.json()
      idToken = data.idToken
      refreshToken = data.refreshToken ?? refreshToken
    } else {
      // Compatibilidad con sesiones anteriores creadas por el SDK.
      const sdkUser = isFirebaseConfigured && auth?.currentUser
      if (!sdkUser || sdkUser.uid !== uid) return null
      idToken = await sdkUser.getIdToken(true)
    }
    if (tokenUid(idToken) !== uid || getAccessToken() !== original) return null
    saveSessionTokens({ idToken, refreshToken })
    return idToken
  } catch {
    return null
  }
}

export function refreshAccessToken(original = getAccessToken()): Promise<string | null> {
  if (!original || original !== getAccessToken()) return Promise.resolve(null)
  const pending = renewals.get(original)
  if (pending) return pending
  const renewal = requestNewToken(original).finally(() => renewals.delete(original))
  renewals.set(original, renewal)
  return renewal
}

export async function currentToken(): Promise<string | null> {
  return getAccessToken()
}

async function send(path: string, options: ApiRequestOptions, token: string | null): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort('timeout'), REQUEST_TIMEOUT_MS)
  const onExternalAbort = () => controller.abort(options.signal?.reason)
  if (options.signal?.aborted) onExternalAbort()
  else options.signal?.addEventListener('abort', onExternalAbort)

  try {
    return await fetch(`${getApiBaseUrl()}${path}`, {
      method: options.method ?? 'GET',
      cache: options.cache,
      headers,
      body: options.formData ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
      signal: controller.signal,
    })
  } catch (error) {
    if (options.signal?.aborted) throw error
    if (controller.signal.aborted) throw new ApiError(0, 'TIMEOUT', TIMEOUT_MESSAGE)
    throw new ApiError(0, 'NETWORK_ERROR', NETWORK_ERROR_MESSAGE)
  } finally {
    clearTimeout(timeout)
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<ApiSuccess<T>> {
  const useAuth = options.auth !== false
  let token = useAuth ? await currentToken() : null

  if (useAuth && !token) {
    notifySessionExpired()
    throw parseApiError(401, null)
  }

  let response = await send(path, options, token)

  if (response.status === 401 && useAuth) {
    const stored = getAccessToken()
    if (stored === token) {
      const renewed = await refreshAccessToken(token)
      if (renewed) {
        token = renewed
        response = await send(path, options, token)
      }
    } else if (stored && tokenUid(stored) && tokenUid(stored) === tokenUid(token)) {
      token = stored
      response = await send(path, options, token)
    }
    if (response.status === 401 && token === getAccessToken()) {
      clearSessionTokens()
      notifySessionExpired()
    }
  }

  const body: unknown = await response.json().catch(() => null)

  if (!response.ok) throw parseApiError(response.status, body)

  const envelope = body as { data?: T; message?: unknown } | null
  return {
    data: envelope?.data as T,
    message: typeof envelope?.message === 'string' ? envelope.message : '',
  }
}

export { ApiError }
