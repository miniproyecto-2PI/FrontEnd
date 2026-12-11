import { signInWithPopup, signInWithEmailAndPassword } from 'firebase/auth'
import { auth, googleProvider, isFirebaseConfigured } from '../config/firebase'
import type {
  GoogleAuthResult,
  LoginCredentials,
  LoginResponse,
  RegisterFormData,
  RegisterResponse,
  UserProfile,
} from '../types/auth'
import { extractRefreshToken, parsePasswordLoginResponse } from './passwordLoginResponse'
import { getApiBaseUrl } from './apiClient'
import { getAccessToken, saveSessionTokens, tokenUid } from './session'
import { persistRegisteredAvatar } from './registeredAvatar'

const LEGACY_REGISTRATIONS_KEY = 'estudiemos_registered_users'
const REGISTER_TIMEOUT_MS = 30_000
const STORAGE_GOOGLE_PROFILE_KEY = 'estudiemos_google_profile'
const STORAGE_FAILED_ATTEMPTS_KEY = 'estudiemos_failed_attempts'
const MAX_FAILED_ATTEMPTS = 5
const LOCKOUT_DURATION_MS = 15 * 60 * 1000 // 15 minutos

export interface FailedAttemptsRecord {
  count: number
  lockoutUntil?: number
  email?: string
}

export function getFailedAttempts(): FailedAttemptsRecord {
  try {
    const raw = localStorage.getItem(STORAGE_FAILED_ATTEMPTS_KEY)
    if (!raw) return { count: 0 }
    const record = JSON.parse(raw) as FailedAttemptsRecord
    if (record.lockoutUntil && Date.now() > record.lockoutUntil) {
      localStorage.removeItem(STORAGE_FAILED_ATTEMPTS_KEY)
      return { count: 0 }
    }
    return record
  } catch {
    return { count: 0 }
  }
}

export function registerFailedAttempt(email?: string): FailedAttemptsRecord {
  const current = getFailedAttempts()
  const newCount = current.count + 1
  const lockoutUntil = newCount >= MAX_FAILED_ATTEMPTS ? Date.now() + LOCKOUT_DURATION_MS : undefined
  const updated: FailedAttemptsRecord = {
    count: newCount,
    lockoutUntil,
    email: email || current.email,
  }
  localStorage.setItem(STORAGE_FAILED_ATTEMPTS_KEY, JSON.stringify(updated))
  return updated
}

export function resetFailedAttempts(): void {
  localStorage.removeItem(STORAGE_FAILED_ATTEMPTS_KEY)
}

/** El registro antiguo persistía contraseñas; no se migran ni se leen. */
export function purgeLegacyRegisteredUsers() {
  try { localStorage.removeItem(LEGACY_REGISTRATIONS_KEY) } catch { /* El almacenamiento puede estar bloqueado. */ }
}

export class AuthError extends Error {
  code:
    | 'USERNAME_TAKEN'
    | 'EMAIL_ALREADY_IN_USE'
    | 'VALIDATION_ERROR'
    | 'NETWORK_ERROR'
    | 'INVALID_CREDENTIALS'
    | 'TOO_MANY_ATTEMPTS'
    | 'UNAUTHENTICATED'
    | 'UNKNOWN'
  field?: 'username' | 'email' | 'password' | 'nombres' | 'apellidos' | 'avatar' | 'general'

  constructor(message: string, code: AuthError['code'], field?: AuthError['field']) {
    super(message)
    this.name = 'AuthError'
    this.code = code
    this.field = field
  }
}

export async function generateUsernameSuggestions(name: string, email: string): Promise<string[]> {
  const emailPart = email.split('@')[0]?.toLowerCase().replace(/[^a-z0-9]/g, '_') || 'estudiante'
  const domainPart = email.split('@')[1]?.split('.')[0]?.toLowerCase() || 'estudio'
  const nameParts = name.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const firstName = nameParts[0] || 'user'
  const lastName = nameParts[1] || ''

  const candidates: string[] = [
    `${firstName}_${domainPart}`,
    lastName ? `${firstName}_${lastName}2` : `${firstName}_${Math.floor(Math.random() * 90 + 10)}`,
    lastName ? `${firstName[0]}_${lastName}_${domainPart}` : `${firstName}_academico`,
    emailPart.length <= 20 ? emailPart : emailPart.slice(0, 20),
  ]

  const suggestions: string[] = []
  for (const cand of candidates) {
    // Son propuestas de formato; la API valida la disponibilidad al confirmar.
    if (!suggestions.includes(cand) && /^[a-z0-9_.]{3,20}$/.test(cand)) {
      suggestions.push(cand)
    }
  }

  return suggestions.slice(0, 2)
}

/**
 * Sube una imagen de perfil a Cloudinary mediante el endpoint del backend:
 * POST /api/users/me/avatar (multipart/form-data con campo 'avatar')
 * Cumple con las especificaciones del backend (JPG, PNG o WebP, máx. 2 MB).
 */
async function uploadAvatarService(file: File, token: string): Promise<string> {
  const maxBytes = 2 * 1024 * 1024 // 2 MB
  if (file.size > maxBytes) {
    throw new AuthError('La imagen debe pesar máximo 2 MB.', 'VALIDATION_ERROR', 'avatar')
  }

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp']
  if (!allowedTypes.includes(file.type)) {
    throw new AuthError('Formato no permitido. Usa una imagen JPG, PNG o WebP.', 'VALIDATION_ERROR', 'avatar')
  }

  const formData = new FormData()
  formData.append('avatar', file)
  const response = await fetch(`${getApiBaseUrl()}/api/users/me/avatar`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    body: formData,
  })
  if (!response.ok) throw new Error(`No se pudo guardar la foto (${response.status}).`)
  const json = (await response.json()) as { data?: UserProfile }
  return json.data?.avatar || ''
}

function requestPasswordLogin(baseUrl: string, email: string, password: string, signal?: AbortSignal) {
  return fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, password }),
    signal,
  })
}

/**
 * Registro manual de usuario (US-01) alineado con POST /api/auth/register
 */
export async function registerUser(formData: RegisterFormData): Promise<RegisterResponse> {
  const baseUrl = getApiBaseUrl()
  const registerEndpoint = `${baseUrl}/api/auth/register`

  // Contrato exacto del backend (registerSchema requiere un avatar de AVATAR_IDS en registro)
  const isCustom = formData.avatar === 'custom' || formData.avatar.startsWith('http') || formData.avatar.startsWith('data:')
  const catalogAvatar = isCustom ? 'avatar-01' : formData.avatar

  const backendPayload = {
    firstName: formData.nombres.trim(),
    lastName: formData.apellidos.trim(),
    username: formData.username.trim(),
    avatar: catalogAvatar,
    email: formData.email.trim().toLowerCase(),
    password: formData.password,
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), REGISTER_TIMEOUT_MS)
  let body: unknown
  try {
    const response = await fetch(registerEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(backendPayload),
      signal: controller.signal,
    })
    body = await response.json().catch(() => null)
    if (controller.signal.aborted) throw controller.signal.reason
    if (!response.ok) {
      const error = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error
      if (error?.code === 'USERNAME_TAKEN') {
        throw new AuthError('Este nombre de usuario ya está en uso, prueba con otro.', 'USERNAME_TAKEN', 'username')
      }
      if (error?.code === 'EMAIL_IN_USE' || error?.code === 'EMAIL_ALREADY_IN_USE') {
        throw new AuthError('Este correo ya tiene una cuenta. ¿Quieres iniciar sesión?', 'EMAIL_ALREADY_IN_USE', 'email')
      }
      if (response.status === 400 || response.status === 409) {
        throw new AuthError(typeof error?.message === 'string' && error.message.trim()
          ? error.message : 'Revisa los datos del registro e intenta de nuevo.', 'VALIDATION_ERROR')
      }
      throw new AuthError(response.status === 503
        ? 'El servicio de registro no está disponible en este momento. Intenta de nuevo en unos minutos.'
        : response.status === 429
          ? 'Demasiados intentos. Espera unos minutos antes de volver a intentar.'
          : 'El servidor no pudo confirmar el registro. Intenta de nuevo.', 'NETWORK_ERROR')
    }
  } catch (error) {
    if (error instanceof AuthError) throw error
    throw new AuthError(controller.signal.aborted
      ? 'El servidor tardó demasiado en confirmar el registro. Si ya se creó la cuenta, intenta iniciar sesión; si no, vuelve a intentar.'
      : 'No pudimos comunicarnos con el servidor. Revisa tu conexión y vuelve a intentar.', 'NETWORK_ERROR')
  } finally {
    clearTimeout(timeout)
  }

  // Confirmar el perfil emitido por la API, incluso si no trae una sesión.
  const answer = body as { success?: unknown; message?: unknown; data?: UserProfile & { profile?: UserProfile } } | null
  const user = answer?.data?.profile ?? answer?.data
  if (answer?.success !== true || !user || typeof user.uid !== 'string' || !user.uid.trim()
    || typeof user.email !== 'string' || user.email.trim().toLowerCase() !== backendPayload.email
    || user.provider !== 'password' || user.profileComplete !== true
    || typeof user.firstName !== 'string' || typeof user.lastName !== 'string' || typeof user.username !== 'string') {
    throw new AuthError('La API no confirmó la creación de tu cuenta. Intenta de nuevo.', 'NETWORK_ERROR')
  }

  let session = parsePasswordLoginResponse(body)
  if (session && tokenUid(session.token) !== user.uid) session = null
  if (session) {
    saveSessionTokens({ idToken: session.token, refreshToken: extractRefreshToken(body) })
  } else {
    // Compatibilidad con la API que confirma el perfil sin iniciar sesión.
    try {
      const loginResponse = await requestPasswordLogin(baseUrl, backendPayload.email, backendPayload.password, AbortSignal.timeout(10_000))
      if (loginResponse.ok) {
        const loginBody: unknown = await loginResponse.json()
        const parsed = parsePasswordLoginResponse(loginBody)
        if (parsed?.user.uid === user.uid && tokenUid(parsed.token) === user.uid) {
          session = parsed
          saveSessionTokens({ idToken: session.token, refreshToken: extractRefreshToken(loginBody) })
        }
      }
    } catch { /* La cuenta sí fue confirmada: se puede iniciar sesión después. */ }
  }

  let finalAvatar = user.avatar || 'avatar-01'
  let avatarSaveFailed = false
  const avatarFile = formData.customAvatarFile
  if (avatarFile) {
    try {
      finalAvatar = await persistRegisteredAvatar(user.uid, async () => session, (token) => uploadAvatarService(avatarFile, token))
    } catch {
      avatarSaveFailed = true
    }
  }
  return {
    user: {
      ...user, id: user.uid, nombres: user.firstName, apellidos: user.lastName,
      avatarUrl: finalAvatar, avatar: finalAvatar,
    },
    message: typeof answer.message === 'string' ? answer.message : '¡Tu cuenta está lista!',
    avatarSaveFailed,
    sessionStarted: session !== null,
  }
}

/**
 * Inicio de sesión (US-03)
 * Valida credenciales manuales con la API o con Firebase y su perfil confirmado.
 */
export async function loginUserService(credentials: LoginCredentials): Promise<LoginResponse> {
  const baseUrl = getApiBaseUrl()
  const cleanEmail = credentials.email.trim().toLowerCase()
  const password = credentials.password

  // 1. Verificar si la cuenta está bloqueada temporalmente por rate limiting
  const failedRecord = getFailedAttempts()
  if (failedRecord.lockoutUntil && Date.now() < failedRecord.lockoutUntil) {
    if (!failedRecord.email || failedRecord.email.toLowerCase() === cleanEmail) {
      const remainingSeconds = Math.ceil((failedRecord.lockoutUntil - Date.now()) / 1000)
      const minutes = Math.floor(remainingSeconds / 60)
      const seconds = remainingSeconds % 60
      const timeFormatted = `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`
      throw new AuthError(
        `Demasiados intentos. Espera un momento e intenta de nuevo (tiempo restante: ${timeFormatted}).`,
        'TOO_MANY_ATTEMPTS'
      )
    }
  }

  // 2. Intentar autenticación centralizada en el Backend (POST /api/auth/login)
  try {
    const loginResponse = await requestPasswordLogin(baseUrl, cleanEmail, password)

    if (loginResponse.ok) {
      const body: unknown = await loginResponse.json().catch(() => null)
      const result = parsePasswordLoginResponse(body)
      if (!result || tokenUid(result.token) !== result.user.uid || result.user.email?.trim().toLowerCase() !== cleanEmail) {
        throw new AuthError('No pudimos obtener tu perfil del servidor. Intenta de nuevo.', 'UNKNOWN')
      }

      saveSessionTokens({ idToken: result.token, refreshToken: extractRefreshToken(body) })
      resetFailedAttempts()

      return result
    }

    if (loginResponse.status === 401 || loginResponse.status === 400) {
      const errJson = (await loginResponse.json().catch(() => ({}))) as Record<string, unknown>
      const errObj = (errJson.error || errJson) as Record<string, unknown>
      registerFailedAttempt(cleanEmail)
      throw new AuthError(
        typeof errObj.message === 'string' ? errObj.message : 'Correo o contraseña incorrectos',
        'INVALID_CREDENTIALS'
      )
    }

    if (loginResponse.status === 429) {
      throw new AuthError('Demasiados intentos. Espera un momento e intenta de nuevo', 'TOO_MANY_ATTEMPTS')
    }
  } catch (apiErr) {
    if (apiErr instanceof AuthError) throw apiErr
    // Si falla la API, solo se permite el respaldo autenticado de Firebase.
  }

  // 3. Si Firebase Client Auth está configurado opcionalmente
  if (isFirebaseConfigured && auth) {
    try {
      const cred = await signInWithEmailAndPassword(auth, cleanEmail, password)
      const idToken = await cred.user.getIdToken()


      const meResponse = await fetch(`${baseUrl}/api/users/me`, {
        headers: {
          Authorization: `Bearer ${idToken}`,
          Accept: 'application/json',
        },
      })

      if (meResponse.ok) {
        const json = (await meResponse.json()) as { data: UserProfile; message?: string }
        const profile = json.data
        if (profile.uid !== cred.user.uid || profile.email?.trim().toLowerCase() !== cleanEmail) {
          throw new AuthError('El perfil recibido no corresponde a esta cuenta.', 'UNKNOWN')
        }
        saveSessionTokens({ idToken, refreshToken: cred.user.refreshToken })
        resetFailedAttempts()
        return {
          user: {
            ...profile,
            id: profile.uid,
            nombres: profile.firstName,
            apellidos: profile.lastName,
            avatarUrl: profile.avatar || 'avatar-01',
          },
          token: idToken,
          message: json.message || '¡Bienvenido de nuevo!',
        }
      }
    } catch (err: unknown) {
      if (err instanceof AuthError) throw err
      const errorObj = err as { code?: string; message?: string }
      const code = errorObj?.code || ''
      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/user-not-found' ||
        code === 'auth/wrong-password' ||
        code === 'auth/invalid-email'
      ) {
        registerFailedAttempt(cleanEmail)
        // Criterio estricto de aceptación: mensaje genérico sin revelar cuál campo falló
        throw new AuthError('Correo o contraseña incorrectos', 'INVALID_CREDENTIALS')
      }
      if (code === 'auth/too-many-requests') {
        throw new AuthError('Demasiados intentos. Espera un momento e intenta de nuevo', 'TOO_MANY_ATTEMPTS')
      }
      if (code === 'auth/network-request-failed') {
        throw new AuthError('No pudimos conectar. Revisa tu conexión', 'NETWORK_ERROR')
      }
    }
  }

  throw new AuthError('No se pudo confirmar la cuenta. Intenta de nuevo.', 'NETWORK_ERROR')
}

/**
 * Canjea el ticket de un solo uso que la API entrega al volver del callback de Google.
 * POST /api/auth/google/exchange
 */
export async function exchangeGoogleTicketService(code: string): Promise<LoginResponse> {
  const response = await fetch(`${getApiBaseUrl()}/api/auth/google/exchange`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ code }),
  })

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = (body as { error?: { message?: string } } | null)?.error
    throw new AuthError(
      typeof error?.message === 'string' ? error.message : 'No pudimos completar el inicio de sesión con Google.',
      'UNAUTHENTICATED'
    )
  }

  const result = parsePasswordLoginResponse(body)
  if (!result || tokenUid(result.token) !== result.user.uid) {
    throw new AuthError('No pudimos obtener tu perfil de Google. Intenta de nuevo.', 'UNKNOWN')
  }

  saveSessionTokens({ idToken: result.token, refreshToken: extractRefreshToken(body) })
  return result
}

/**
 * Autenticación con Google (US-02, US-03)
 * Si el usuario ya tiene username (recurrente), profileComplete es true (US-03).
 * Si es nuevo, profileComplete es false y requiere elegir username (US-02).
 */
export async function signInWithGoogleService(): Promise<GoogleAuthResult> {
  const baseUrl = getApiBaseUrl()

  // 1. Si Firebase client SDK tiene credenciales reales, ejecutar flujo nativo
  if (isFirebaseConfigured && auth && googleProvider) {
    try {
      const cred = await signInWithPopup(auth, googleProvider)
      const idToken = await cred.user.getIdToken()

      // Consultar GET /api/users/me en el backend
      try {
        const meResponse = await fetch(`${baseUrl}/api/users/me`, {
          headers: {
            Authorization: `Bearer ${idToken}`,
            Accept: 'application/json',
          },
        })

        if (meResponse.ok) {
          const json = (await meResponse.json()) as { data: UserProfile; message?: string }
          const profile = json.data
          if (profile.uid !== cred.user.uid) throw new AuthError('El perfil recibido no corresponde a esta cuenta.', 'UNKNOWN')
          saveSessionTokens({ idToken, refreshToken: cred.user.refreshToken })
          return {
            user: {
              ...profile,
              id: profile.uid,
              nombres: profile.firstName,
              apellidos: profile.lastName,
              avatarUrl: profile.avatar || cred.user.photoURL || 'avatar-01',
            },
            isNewUser: !profile.profileComplete,
            token: idToken,
            message: json.message,
          }
        }
      } catch (apiErr) {
        if (apiErr instanceof AuthError) throw apiErr
        console.warn('[Google Auth] Backend no disponible para /api/users/me:', apiErr)
      }

      if (import.meta.env.PROD) throw new AuthError('Google confirmó tu cuenta, pero no pudimos cargar tu perfil. Intenta de nuevo.', 'NETWORK_ERROR')

      // Si el backend aún no responde, construir perfil inicial desde la cuenta de Google autenticada
      const displayName = cred.user.displayName || 'Estudiante Google'
      const names = displayName.split(' ')
      const firstName = names[0] || 'Estudiante'
      const lastName = names.slice(1).join(' ') || ''
      const googleProfile: UserProfile = {
        uid: cred.user.uid,
        id: cred.user.uid,
        email: cred.user.email || '',
        firstName,
        lastName,
        nombres: firstName,
        apellidos: lastName,
        username: null,
        avatarUrl: cred.user.photoURL || 'avatar-01',
        avatar: cred.user.photoURL || 'avatar-01',
        provider: 'google',
        profileComplete: false,
        createdAt: new Date().toISOString(),
      }

      saveSessionTokens({ idToken, refreshToken: cred.user.refreshToken })
      return {
        user: googleProfile,
        isNewUser: true,
        token: idToken,
        message: 'Por favor, elige tu nombre de usuario para completar tu registro.',
      }
    } catch (err: unknown) {
      const errorObj = err as { code?: string; message?: string }
      if (errorObj?.code === 'auth/popup-closed-by-user' || errorObj?.code === 'auth/cancelled-popup-request') {
        throw new AuthError('No pudimos conectar con Google. Se cerró la ventana emergente.', 'NETWORK_ERROR')
      }
      if (errorObj?.code === 'auth/popup-blocked') {
        throw new AuthError('Permite las ventanas emergentes para Estudiemos y vuelve a intentar.', 'NETWORK_ERROR')
      }
      if (errorObj?.code === 'auth/configuration-not-found' || errorObj?.code === 'auth/operation-not-allowed') {
        throw new AuthError(
          'El proveedor de Google no está activado en Firebase Authentication. Habilítalo en la consola de Firebase.',
          'NETWORK_ERROR'
        )
      }
      if (errorObj?.code === 'auth/unauthorized-domain') {
        throw new AuthError(
          'Este dominio no está autorizado en Firebase Authentication. Agrega el dominio en la consola de Firebase.',
          'NETWORK_ERROR'
        )
      }
      console.warn('[Google Auth] Error en popup nativo:', err)
      if (err instanceof AuthError) throw err
      if (import.meta.env.PROD) throw new AuthError('No pudimos conectar con Google. Intenta de nuevo.', 'NETWORK_ERROR')
      // Si falla por otra causa en entorno local sin red, permitir fallback
    }
  }

  // 2. Simulación interactiva: si el usuario de Google ya completó su perfil antes (recurrente US-03)
  if (import.meta.env.PROD) throw new AuthError('El ingreso con Google no está configurado en este sitio.', 'NETWORK_ERROR')
  const storedGoogleProfile = sessionStorage.getItem(STORAGE_GOOGLE_PROFILE_KEY)
  if (storedGoogleProfile) {
    try {
      const parsed = JSON.parse(storedGoogleProfile) as UserProfile
      if (parsed.profileComplete && parsed.username) {
        await new Promise((resolve) => setTimeout(resolve, 800))
        return {
          user: parsed,
          isNewUser: false, // Login con Google recurrente -> directo al panel (US-03)
          token: `mock_google_token_${Date.now()}`,
          message: '¡Bienvenido de nuevo!',
        }
      }
    } catch {
      // Ignorar error de parsing
    }
  }

  // 3. Primer ingreso con Google: perfil incompleto sin username (US-02)
  await new Promise((resolve) => setTimeout(resolve, 1200))

  const mockGoogleUser: UserProfile = {
    uid: `google_usr_${Date.now()}`,
    id: `google_usr_${Date.now()}`,
    firstName: 'Mateo',
    lastName: 'Cardona',
    nombres: 'Mateo',
    apellidos: 'Cardona',
    username: null, // Perfil incompleto obligatorio (US-02)
    email: 'mateo.cardona@udea.edu.co',
    avatar: 'avatar-02',
    avatarUrl: 'avatar-02',
    provider: 'google',
    profileComplete: false, // Bloquea acceso a rutas privadas hasta elegir username
    createdAt: new Date().toISOString(),
    institutionalDomain: 'Universidad de Antioquia',
  }

  return {
    user: mockGoogleUser,
    isNewUser: true,
    token: `mock_google_token_${Date.now()}`,
    message: 'Tomamos tus datos de Google. Elige tu nombre de usuario para continuar.',
  }
}

/**
 * Completar perfil eligiendo username único (US-02)
 * Alineado con POST /api/users/me/username
 */
export async function completeGoogleUsernameService(
  username: string,
  user: UserProfile,
  token?: string
): Promise<UserProfile> {
  const baseUrl = getApiBaseUrl()
  const cleanUsername = username.trim()
  const authToken = token || getAccessToken()

  // 1. Intentar llamar al backend si hay token disponible
  if (authToken) {
    try {
      const response = await fetch(`${baseUrl}/api/users/me/username`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({ username: cleanUsername }),
      })

      if (response.ok) {
        const json = (await response.json()) as { data: UserProfile }
        const profile = json.data
        return {
          ...profile,
          id: profile.uid,
          nombres: profile.firstName,
          apellidos: profile.lastName,
          avatarUrl: profile.avatar || 'avatar-02',
        }
      }

      if (response.status === 409) {
        throw new AuthError('Este nombre de usuario ya está en uso, prueba con otro.', 'USERNAME_TAKEN', 'username')
      }
    } catch (err) {
      if (err instanceof AuthError) throw err
    }
  }

  if (!import.meta.env.DEV || !authToken?.startsWith('mock_google_token_')) {
    throw new AuthError('No pudimos confirmar tu nombre de usuario. Intenta de nuevo.', 'NETWORK_ERROR')
  }

  const completedProfile: UserProfile = {
    ...user,
    username: cleanUsername,
    profileComplete: true,
    updatedAt: new Date().toISOString(),
  }
  sessionStorage.setItem(STORAGE_GOOGLE_PROFILE_KEY, JSON.stringify(completedProfile))
  return completedProfile
}
