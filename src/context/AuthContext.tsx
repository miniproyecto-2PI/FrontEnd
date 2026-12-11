import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { GoogleAuthResult, LoginCredentials, RegisterFormData, RegisterResponse, UserProfile } from '../types/auth'
import {
  completeGoogleUsernameService,
  exchangeGoogleTicketService,
  loginUserService,
  registerUser,
  signInWithGoogleService,
} from '../services/authService'
import { auth, isFirebaseConfigured } from '../config/firebase'
import { signOut } from 'firebase/auth'
import { getApiBaseUrl } from '../services/apiClient'
import { requestTabSession, respondToTabSessions, restoreTabSession, TAB_SESSION_CHANNEL } from '../services/tabSession'
import type { TabSession } from '../services/tabSession'
import {
  SESSION_EXPIRED_EVENT,
  blockTabSessionRestore,
  canRestoreTabSession,
  clearSessionTokens,
  getAccessToken,
  getActiveUser,
  getRefreshToken,
  hasUnexpiredAccessToken,
  saveActiveUser,
  tokenUid,
  saveSessionTokens,
} from '../services/session'

interface AuthContextType {
  user: UserProfile | null
  isAuthenticated: boolean
  profileComplete: boolean
  isLoading: boolean
  login: (credentials: LoginCredentials) => Promise<UserProfile>
  register: (data: RegisterFormData) => Promise<RegisterResponse>
  loginWithGoogle: () => Promise<GoogleAuthResult>
  /** Canjea el ticket que el backend entrega al volver del callback de Google. */
  completeGoogleLogin: (code: string) => Promise<GoogleAuthResult>
  completeUsername: (username: string) => Promise<UserProfile>
  cancelGoogleAuth: () => void
  logout: () => void
  setUserDirectly: (user: UserProfile | null) => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

function readTabUser(): UserProfile | null {
  try {
    const value = getActiveUser()
    return value ? JSON.parse(value) as UserProfile : null
  } catch { return null }
}

function shareableSession(): TabSession | null {
  const idToken = getAccessToken()
  const uid = tokenUid(idToken)
  if (!uid || !idToken || !hasUnexpiredAccessToken(idToken) || readTabUser()?.uid !== uid) return null
  return { uid, idToken, refreshToken: getRefreshToken() }
}

async function verifyTabSession(session: TabSession, signal: AbortSignal): Promise<UserProfile | null> {
  if (tokenUid(session.idToken) !== session.uid) return null
  const response = await fetch(`${getApiBaseUrl()}/api/users/me`, {
    signal, cache: 'no-store',
    headers: { Authorization: `Bearer ${session.idToken}`, Accept: 'application/json' },
  })
  if (!response.ok) return null
  const body = await response.json() as { data?: UserProfile } | null
  const profile = body?.data
  return profile?.uid === session.uid && typeof profile.profileComplete === 'boolean' ? profile : null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)

  useEffect(() => {
    const profile = readTabUser()
    const token = getAccessToken()
    const uid = tokenUid(token)
    if (token && profile && (uid === profile.uid || (import.meta.env.DEV && !uid))) setUser(profile)

    if (typeof BroadcastChannel !== 'function') {
      setIsLoading(false)
      return
    }
    let channel: BroadcastChannel
    let tabId: string
    try {
      tabId = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
      channel = new BroadcastChannel(TAB_SESSION_CHANNEL)
    } catch {
      setIsLoading(false)
      return
    }
    const stopResponding = respondToTabSessions(channel, tabId, shareableSession)
    if (!canRestoreTabSession()) {
      setIsLoading(false)
      return () => { stopResponding(); channel.close() }
    }

    const attempt = new AbortController()
    const timeout = window.setTimeout(() => attempt.abort(), 7000)
    let mounted = true
    void restoreTabSession({
      signal: attempt.signal,
      canRestore: canRestoreTabSession,
      request: () => requestTabSession(channel, tabId, attempt.signal),
      validate: verifyTabSession,
      store: (session, restored) => {
        saveSessionTokens(session)
        const stored = JSON.stringify(restored)
        saveActiveUser(stored)
        if (getAccessToken() !== session.idToken || getActiveUser() !== stored) {
          clearSessionTokens()
          saveActiveUser(null)
          throw new Error('Esta pestaña no tiene almacenamiento de sesión disponible.')
        }
      },
    }).then(restored => {
      if (mounted && restored && tokenUid(getAccessToken()) === restored.uid) setUser(restored)
    }).finally(() => {
      window.clearTimeout(timeout)
      if (mounted) setIsLoading(false)
    })

    return () => {
      mounted = false
      window.clearTimeout(timeout)
      attempt.abort()
      stopResponding()
      channel.close()
    }
  }, [])

  const persistUser = (newUser: UserProfile | null) => {
    setUser(newUser)
    saveActiveUser(newUser ? JSON.stringify(newUser) : null)
  }

  const login = async (credentials: LoginCredentials): Promise<UserProfile> => {
    const response = await loginUserService(credentials)
    persistUser(response.user)
    return response.user
  }

  const register = async (data: RegisterFormData): Promise<RegisterResponse> => {
    const response = await registerUser(data)
    // Sin sesión iniciada no se marca como autenticado: la tarjeta de éxito lleva al login
    if (response.sessionStarted === false) {
      clearSessionTokens()
      persistUser(null)
    } else {
      persistUser(response.user)
    }
    return response
  }

  const loginWithGoogle = async (): Promise<GoogleAuthResult> => {
    const result = await signInWithGoogleService()
    if (result.token?.startsWith('mock_google_token_')) saveSessionTokens({ idToken: result.token })
    persistUser(result.user)
    return result
  }

  const completeGoogleLogin = async (code: string): Promise<GoogleAuthResult> => {
    const response = await exchangeGoogleTicketService(code)
    persistUser(response.user)
    return {
      user: response.user,
      isNewUser: !response.user.profileComplete,
      token: response.token,
      message: response.message,
    }
  }

  const completeUsername = async (username: string): Promise<UserProfile> => {
    if (!user) throw new Error('No hay una sesión activa para completar el nombre de usuario.')
    const updated = await completeGoogleUsernameService(username, user)
    persistUser(updated)
    return updated
  }

  const cancelGoogleAuth = () => {
    persistUser(null)
  }

  const logout = () => {
    if (isFirebaseConfigured && auth) {
      try {
        void signOut(auth)
      } catch {
        // Ignorar
      }
    }
    clearSessionTokens()
    blockTabSessionRestore()
    persistUser(null)
  }

  // La API respondió 401 y no se pudo renovar el token: la sesión venció.
  // ProtectedRoute lleva al login conservando la ruta pedida.
  useEffect(() => {
    const handleExpired = () => {
      clearSessionTokens()
      blockTabSessionRestore()
      persistUser(null)
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, handleExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleExpired)
  }, [])

  const setUserDirectly = (newUser: UserProfile | null) => {
    if (newUser && (user?.uid !== newUser.uid || tokenUid(getAccessToken()) !== newUser.uid)) return
    persistUser(newUser)
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        profileComplete: Boolean(user?.profileComplete),
        isLoading,
        login,
        register,
        loginWithGoogle,
        completeGoogleLogin,
        completeUsername,
        cancelGoogleAuth,
        logout,
        setUserDirectly,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth debe ser utilizado dentro de un AuthProvider')
  }
  return context
}
