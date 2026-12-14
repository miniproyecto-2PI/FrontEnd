import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { PasswordResetError, requestPasswordReset } from '../services/passwordReset'
import { validateEmail } from '../utils/validators'

type Status = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent'; email: string } | { kind: 'error'; message: string }

/** /recuperar-contrasena · E1-01: pedir el enlace para crear una contraseña nueva. */
export function ForgotPasswordPage() {
  const location = useLocation()
  const initialEmail = (location.state as { email?: string } | null)?.email ?? ''
  const [email, setEmail] = useState(initialEmail)
  const [fieldError, setFieldError] = useState<string>()
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const emailRef = useRef<HTMLInputElement>(null)
  const sentHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (status.kind === 'sent') sentHeading.current?.focus()
  }, [status.kind])

  const handleSubmit = async (event?: FormEvent) => {
    event?.preventDefault()
    if (status.kind === 'sending') return
    const error = validateEmail(email)
    if (error) {
      setFieldError(error)
      emailRef.current?.focus()
      return
    }
    setFieldError(undefined)
    setStatus({ kind: 'sending' })
    try {
      await requestPasswordReset(email)
      setStatus({ kind: 'sent', email: email.trim().toLowerCase() })
    } catch (failure) {
      if (failure instanceof PasswordResetError && failure.code === 'INVALID_EMAIL') {
        setStatus({ kind: 'idle' })
        setFieldError(failure.message)
        emailRef.current?.focus()
        return
      }
      setStatus({ kind: 'error', message: failure instanceof Error ? failure.message : 'No pudimos enviar el enlace.' })
    }
  }

  return (
    <main id="main-content" tabIndex={-1}
      className="min-h-[calc(100vh-140px)] bg-[#f5faff] py-8 sm:py-12 px-4 sm:px-6 flex items-center justify-center focus:outline-none">
      <div className="w-full max-w-[460px] bg-white border border-[#dfe9f1] rounded-2xl shadow-sm p-6 sm:p-9">
        {status.kind === 'sent' ? (
          <div className="flex flex-col gap-4">
            <h1 ref={sentHeading} tabIndex={-1} className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102c40] focus:outline-none">
              Revisa tu correo
            </h1>
            <Alert variant="success" role="status">
              Si <strong>{status.email}</strong> tiene una cuenta en Estudiemos, te enviamos un enlace para crear una
              contraseña nueva. Puede tardar unos minutos; revisa también la carpeta de spam.
            </Alert>
            <p className="text-sm text-[#526679]">
              Si te registraste con Google, no necesitas contraseña: usa «Continuar con Google» al iniciar sesión.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link to="/ingresar"
                className="inline-flex min-h-12 flex-1 items-center justify-center rounded-lg bg-[#1f4e79] px-5 text-sm font-semibold text-white! hover:bg-[#163a5a]">
                Volver a iniciar sesión
              </Link>
              <Button variant="outline" size="lg" onClick={() => setStatus({ kind: 'idle' })}>
                Usar otro correo
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="mb-6">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#102c40]">
                Recupera tu contraseña
              </h1>
              <p className="text-sm text-[#526679] mt-1.5 leading-relaxed">
                Escribe el correo con el que te registraste y te enviaremos un enlace para crear una contraseña nueva.
              </p>
            </div>
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
              {status.kind === 'error' && (
                <Alert variant="error" title="No pudimos enviar el enlace"
                  action={<Button type="button" variant="outline" size="sm" onClick={() => void handleSubmit()}>Reintentar</Button>}>
                  {status.message}
                </Alert>
              )}
              <Input
                ref={emailRef}
                label="Correo electrónico"
                id="reset-email"
                type="email"
                name="email"
                autoComplete="email"
                placeholder="ejemplo@universidad.edu.co"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  if (fieldError) setFieldError(undefined)
                }}
                error={fieldError}
                readOnly={status.kind === 'sending'}
                required
              />
              <Button type="submit" size="lg" fullWidth isLoading={status.kind === 'sending'} loadingText="Enviando enlace…">
                Enviar enlace
              </Button>
              {status.kind === 'sending' && <p role="status" className="sr-only">Enviando enlace…</p>}
              <p className="pt-4 border-t border-[#edf2f7] text-center text-sm text-[#526679]">
                ¿Ya la recordaste?{' '}
                <Link to="/ingresar" className="font-bold text-[#1f4e79] hover:underline rounded px-1">Iniciar sesión</Link>
              </p>
            </form>
          </>
        )}
      </div>
    </main>
  )
}
