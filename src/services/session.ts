/**
 * Almacenamiento de la sesión emitida por la API (POST /api/auth/login, /refresh).
 * El ID token de Firebase dura 1 h; el refresh token permite pedir uno nuevo sin
 * volver a escribir la contraseña.
 *
 * Se usa sessionStorage (no localStorage) para que cada pestaña tenga su propia
 * sesión: iniciar sesión en una pestaña no debe cambiar al usuario de las demás.
 */

export const ACCESS_TOKEN_KEY = 'estudiemos_auth_token'
export const REFRESH_TOKEN_KEY = 'estudiemos_refresh_token'
export const ACTIVE_USER_KEY = 'estudiemos_active_session'
const TAB_RESTORE_BLOCK_KEY = 'estudiemos_tab_restore_blocked'

/** Evento global que el AuthContext escucha para cerrar la sesión cuando vence. */
export const SESSION_EXPIRED_EVENT = 'estudiemos:session-expired'

const SESSION_KEYS = [ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, ACTIVE_USER_KEY]
let legacyMigrationDone = false

/**
 * Versiones anteriores guardaban la sesión en localStorage, que se comparte entre
 * pestañas. Se copia una sola vez a sessionStorage para no cerrar la sesión de los
 * usuarios que ya estaban dentro y se elimina la copia compartida.
 */
function migrateLegacySessionOnce() {
  if (legacyMigrationDone) return
  legacyMigrationDone = true
  try {
    for (const key of SESSION_KEYS) {
      const legacy = localStorage.getItem(key)
      if (legacy === null) continue
      if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, legacy)
      localStorage.removeItem(key)
    }
  } catch {
    // Almacenamiento no disponible (modo privado o cuota llena)
  }
}

function read(key: string): string | null {
  migrateLegacySessionOnce()
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string | null) {
  migrateLegacySessionOnce()
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    // Almacenamiento no disponible (modo privado o cuota llena)
  }
}

function tokenClaims(token: string | null): { sub?: unknown; exp?: unknown } | null {
  if (!token) return null
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    return null
  }
}

/** Identifica al dueño local de un token. La API verifica su firma. */
export function tokenUid(token: string | null): string | null {
  const uid = tokenClaims(token)?.sub
  return typeof uid === 'string' ? uid : null
}

/** Filtra ofertas obsoletas; no sustituye la validación de la API. */
export function hasUnexpiredAccessToken(token: string | null, now = Date.now()) {
  const expires = tokenClaims(token)?.exp
  return typeof expires === 'number' && Number.isFinite(expires) && expires * 1000 > now
}

export function getAccessToken(): string | null {
  return read(ACCESS_TOKEN_KEY)
}

export function getRefreshToken(): string | null {
  return read(REFRESH_TOKEN_KEY)
}

/** Perfil JSON del usuario activo en esta pestaña. */
export function getActiveUser(): string | null {
  return read(ACTIVE_USER_KEY)
}

export function saveActiveUser(value: string | null) {
  write(ACTIVE_USER_KEY, value)
}

export function saveSessionTokens(tokens: { idToken: string; refreshToken?: string | null }) {
  write(ACCESS_TOKEN_KEY, tokens.idToken)
  write(REFRESH_TOKEN_KEY, tokens.refreshToken ?? null)
  write(TAB_RESTORE_BLOCK_KEY, null)
}

/** Do not re-enter a signed-out tab using another tab's account. */
export function blockTabSessionRestore() {
  write(TAB_RESTORE_BLOCK_KEY, '1')
}

export function canRestoreTabSession() {
  return !getAccessToken() && !getActiveUser() && !read(TAB_RESTORE_BLOCK_KEY)
}

export function clearSessionTokens() {
  write(ACCESS_TOKEN_KEY, null)
  write(REFRESH_TOKEN_KEY, null)
}

export function notifySessionExpired() {
  window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT))
}
