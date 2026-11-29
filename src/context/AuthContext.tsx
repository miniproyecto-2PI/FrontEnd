import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { GoogleAuthResult, LoginCredentials, RegisterFormData, RegisterResponse, UserProfile } from '../types/auth'
import {
  completeGoogleUsernameService,
  loginUserService,
  registerUser,
  signInWithGoogleService,
} from '../services/authService'
import { auth, isFirebaseConfigured } from '../config/firebase'
import { signOut } from 'firebase/auth'
import { SESSION_EXPIRED_EVENT, clearSessionTokens, getAccessToken, tokenUid, saveSessionTokens } from '../services/session'

interface AuthContextType {
  user: UserProfile | null
  isAuthenticated: boolean
  profileComplete: boolean
  isLoading: boolean
  login: (credentials: LoginCredentials) => Promise<UserProfile>
  register: (data: RegisterFormData) => Promise<RegisterResponse>
  loginWithGoogle: () => Promise<GoogleAuthResult>
  completeUsername: (username: string) => Promise<UserProfile>
  cancelGoogleAuth: () => void
  logout: () => void
  setUserDirectly: (user: UserProfile | null) => void
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

const AUTH_USER_KEY = 'estudiemos_active_session'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)

  useEffect(() => {
    const restore = () => {
      try {
        const stored = localStorage.getItem(AUTH_USER_KEY)
        const profile: UserProfile | null = stored ? JSON.parse(stored) : null
        const token = getAccessToken()
        const uid = tokenUid(token)
        setUser(token && (!uid || uid === profile?.uid) ? profile : null)
      } catch {
        setUser(null)
      }
    }
    restore()
    setIsLoading(false)
    const sync = (event: StorageEvent) => {
      if (event.key === AUTH_USER_KEY || event.key === null) restore()
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  const persistUser = (newUser: UserProfile | null) => {
    setUser(newUser)
    try {
      if (newUser) {
        localStorage.setItem(AUTH_USER_KEY, JSON.stringify(newUser))
      } else {
        localStorage.removeItem(AUTH_USER_KEY)
      }
    } catch {
      // Storage quota or error
    }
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
    persistUser(null)
  }

  // La API respondió 401 y no se pudo renovar el token: la sesión venció.
  // ProtectedRoute lleva al login conservando la ruta pedida.
  useEffect(() => {
    const handleExpired = () => {
      clearSessionTokens()
      persistUser(null)
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, handleExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleExpired)
  }, [])

  const setUserDirectly = (newUser: UserProfile | null) => {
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
