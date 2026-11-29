import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { AuthError } from '../services/authService'

interface CallbackError {
  title: string
  message: string
}

const ERROR_MESSAGES: Record<string, CallbackError> = {
  GOOGLE_CANCELLED: {
    title: 'Ingreso cancelado',
    message: 'Cancelaste el inicio de sesión con Google. Puedes intentarlo de nuevo cuando quieras.',
  },
  UNAUTHENTICATED: {
    title: 'No pudimos confirmar tu cuenta',
    message: 'No pudimos confirmar la cuenta de Google. Intenta de nuevo.',
  },
  SERVICE_UNAVAILABLE: {
    title: 'Google no está disponible',
    message: 'El inicio de sesión con Google no está disponible en este momento. Ingresa con tu correo y contraseña.',
  },
  EMAIL_IN_USE: {
    title: 'Ese correo ya tiene una cuenta',
    message: 'Este correo ya tiene una cuenta con contraseña. Ingresa con tu correo y contraseña.',
  },
}

const INCOMPLETE_LINK_ERROR: CallbackError = {
  title: 'No pudimos completar el inicio de sesión',
  message: 'El enlace de Google está incompleto o venció. Intenta de nuevo desde la página de ingreso.',
}

/** Solo acepta rutas internas para evitar redirecciones a otro sitio. */
function safeRedirectPath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/panel'
  return value
}

export function GoogleCallbackPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { completeGoogleLogin } = useAuth()
  // React.StrictMode vuelve a ejecutar el efecto: el ticket es de un solo uso.
  const startedRef = useRef(false)
  const [error, setError] = useState<CallbackError | null>(null)
  const [isExchanging, setIsExchanging] = useState(true)

  const code = searchParams.get('code')
  const errorCode = searchParams.get('error')
  const redirect = safeRedirectPath(searchParams.get('redirect'))

  useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true

    if (errorCode) {
      setError(ERROR_MESSAGES[errorCode] ?? INCOMPLETE_LINK_ERROR)
      setIsExchanging(false)
      return
    }

    if (!code) {
      setError(INCOMPLETE_LINK_ERROR)
      setIsExchanging(false)
      return
    }

    completeGoogleLogin(code)
      .then((result) => {
        if (result.user.profileComplete) {
          navigate(redirect, { replace: true })
        } else {
          navigate('/elegir-usuario', { replace: true, state: { from: { pathname: redirect } } })
        }
      })
      .catch((err: unknown) => {
        setError({
          title: 'No pudimos iniciar sesión con Google',
          message:
            err instanceof AuthError
              ? err.message
              : 'Ocurrió un problema al conectar con Google. Intenta de nuevo.',
        })
        setIsExchanging(false)
      })
  }, [code, errorCode, redirect, completeGoogleLogin, navigate])

  return (
    <main
      id="main-content"
      className="min-h-[calc(100vh-140px)] bg-[#f5faff] py-8 sm:py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center"
    >
      <section
        aria-labelledby="google-callback-title"
        aria-busy={isExchanging}
        className="w-full max-w-[480px] bg-white border border-[#dfe9f1] rounded-2xl shadow-sm p-6 sm:p-9 text-center animate-in fade-in duration-200"
      >
        {isExchanging ? (
          <>
            <div className="relative w-20 h-20 mx-auto mb-6 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border-4 border-slate-100" />
              <div className="absolute inset-0 rounded-full border-4 border-[#4285F4] border-t-transparent animate-spin" />
              <div className="w-12 h-12 rounded-full bg-[#f8fafc] flex items-center justify-center shadow-xs">
                <svg className="w-6 h-6" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3h3.86c2.26-2.09 3.685-5.17 3.685-9.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.26v3.09C3.26 21.36 7.36 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.61H1.26C.46 8.23 0 10.06 0 12s.46 3.77 1.26 5.39l4.01-3.1z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.36 0 3.26 2.64 1.26 6.61l4.01 3.1c.95-2.85 3.6-4.96 6.73-4.96z"
                  />
                </svg>
              </div>
            </div>

            <h1 id="google-callback-title" className="text-xl sm:text-2xl font-bold text-[#102c40] tracking-tight">
              Conectando con Google…
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-[#526679] leading-relaxed max-w-sm mx-auto" role="status">
              Estamos verificando tu cuenta y preparando tu sesión en esta pestaña.
            </p>
          </>
        ) : (
          <>
            <div className="w-16 h-16 mx-auto mb-5 rounded-full bg-red-50 flex items-center justify-center">
              <svg
                className="w-8 h-8 text-red-600"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path strokeLinecap="round" d="M12 8v5m0 3h.01" />
              </svg>
            </div>

            <h1 id="google-callback-title" className="text-xl sm:text-2xl font-bold text-[#102c40] tracking-tight">
              {error?.title ?? 'No pudimos iniciar sesión'}
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-[#526679] leading-relaxed max-w-sm mx-auto" role="alert">
              {error?.message ?? 'Ocurrió un problema al conectar con Google. Intenta de nuevo.'}
            </p>

            <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
              <Link
                to="/ingresar"
                className="inline-flex items-center justify-center font-semibold rounded-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1f4e79] bg-[#1f4e79] text-white hover:bg-[#173d5e] text-sm px-4 py-2.5 min-h-[42px]"
              >
                Volver a ingresar
              </Link>
              <Link
                to="/"
                className="inline-flex items-center justify-center font-semibold rounded-lg transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#1f4e79] border border-[#c9d8e5] text-[#1f4e79] hover:bg-[#f5faff] text-sm px-4 py-2.5 min-h-[42px]"
              >
                Ir al inicio
              </Link>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
