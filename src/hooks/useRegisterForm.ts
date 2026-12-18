import { useEffect, useRef, useState } from 'react'
import type { FormEvent, RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { PRESET_AVATARS } from '../constants/avatars'
import { AuthError } from '../services/authService'
import type { FormErrors, RegisterFormData, UserProfile } from '../types/auth'
import {
  getUniversityName,
  validatePersonName,
  validateRegisterForm,
  validateUsername,
} from '../utils/validators'

/** Campos que se llenan en el paso 1 del registro. */
const STEP_ONE_FIELDS: ReadonlyArray<keyof RegisterFormData> = ['nombres', 'apellidos', 'username']

export interface GeneralAlertState {
  variant: 'error' | 'warning' | 'info'
  title?: string
  message: string
  action?: 'retry' | 'login'
}

export type UsernameStatus = 'idle' | 'taken'

export interface UseRegisterFormReturn {
  formData: RegisterFormData
  errors: FormErrors
  generalAlert: GeneralAlertState | null
  isLoading: boolean
  isGoogleConnecting: boolean
  successUser: UserProfile | null
  avatarSaveFailed: boolean
  /** false si la cuenta se creó pero no se pudo iniciar sesión automáticamente. */
  sessionStarted: boolean
  usernameStatus: UsernameStatus
  detectedUniversity: string | null
  step: 1 | 2
  refs: {
    nombres: RefObject<HTMLInputElement | null>
    apellidos: RefObject<HTMLInputElement | null>
    username: RefObject<HTMLInputElement | null>
    email: RefObject<HTMLInputElement | null>
    password: RefObject<HTMLInputElement | null>
    confirmPassword: RefObject<HTMLInputElement | null>
  }
  handleChange: (field: keyof RegisterFormData, value: string) => void
  handlePresetAvatarSelect: (id: string) => void
  handleCustomAvatarSelect: (file: File, previewUrl: string) => void
  handleClearCustomAvatar: () => void
  handleUsernameBlur: () => void
  handleNextStep: () => void
  handlePrevStep: () => void
  handleSubmit: (e?: FormEvent) => Promise<void>
  handleGoogleSignIn: () => Promise<void>
  handleCancelGoogle: () => void
  setGeneralAlert: (alert: GeneralAlertState | null) => void
  dismissAlert: () => void
}

export function useRegisterForm(): UseRegisterFormReturn {
  const navigate = useNavigate()
  const { register, loginWithGoogle, isAuthenticated, profileComplete } = useAuth()

  // Form Data State
  const [formData, setFormData] = useState<RegisterFormData>({
    nombres: '',
    apellidos: '',
    username: '',
    email: '',
    avatar: PRESET_AVATARS[0].id,
    password: '',
    confirmPassword: '',
  })

  // Status & Feedback States
  const [errors, setErrors] = useState<FormErrors>({})
  const [generalAlert, setGeneralAlert] = useState<GeneralAlertState | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isGoogleConnecting, setIsGoogleConnecting] = useState(false)
  const [successUser, setSuccessUser] = useState<UserProfile | null>(null)
  const [avatarSaveFailed, setAvatarSaveFailed] = useState(false)
  const [sessionStarted, setSessionStarted] = useState(true)
  const [usernameStatus, setUsernameStatus] = useState<UsernameStatus>('idle')
  const submitting = useRef(false)
  const [detectedUniversity, setDetectedUniversity] = useState<string | null>(null)
  const [step, setStep] = useState<1 | 2>(1)

  // Focusable Field References
  const nombresRef = useRef<HTMLInputElement>(null)
  const apellidosRef = useRef<HTMLInputElement>(null)
  const usernameRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const confirmPasswordRef = useRef<HTMLInputElement>(null)

  // Redirección si ya está autenticado con perfil completo
  useEffect(() => {
    if (isAuthenticated && profileComplete && !successUser) {
      navigate('/panel', { replace: true })
    }
  }, [isAuthenticated, profileComplete, successUser, navigate])

  // Detección automática de dominio universitario
  useEffect(() => {
    const uni = getUniversityName(formData.email)
    setDetectedUniversity(uni)
  }, [formData.email])

  const focusFirstErrorField = (field: keyof RegisterFormData) => {
    const refMap: Partial<Record<keyof RegisterFormData, RefObject<HTMLInputElement | null>>> = {
      nombres: nombresRef,
      apellidos: apellidosRef,
      username: usernameRef,
      email: emailRef,
      password: passwordRef,
      confirmPassword: confirmPasswordRef,
    }
    const targetRef = refMap[field]
    if (targetRef?.current) {
      targetRef.current.focus()
      targetRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  const handleUsernameBlur = () => {
    const error = validateUsername(formData.username)
    if (error) {
      setErrors((prev) => ({ ...prev, username: error }))
      setUsernameStatus('idle')
      return
    }

  }

  const handleChange = (field: keyof RegisterFormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
    if (field === 'username') setUsernameStatus('idle')

    const errorKey = field as keyof FormErrors
    if (errors[errorKey]) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next[errorKey]
        return next
      })
    }
    if (generalAlert?.action !== 'retry') {
      setGeneralAlert(null)
    }
  }

  const handleCustomAvatarSelect = (file: File, previewUrl: string) => {
    setFormData((prev) => ({
      ...prev,
      customAvatarFile: file,
      customAvatarPreview: previewUrl,
    }))

    if (errors.avatar) {
      setErrors((prev) => {
        const next = { ...prev }
        delete next.avatar
        return next
      })
    }
    if (generalAlert?.action !== 'retry') {
      setGeneralAlert(null)
    }
  }

  const handleClearCustomAvatar = () => {
    setFormData((prev) => ({
      ...prev,
      customAvatarFile: null,
      customAvatarPreview: null,
    }))
  }

  const handlePresetAvatarSelect = (id: string) => {
    handleChange('avatar', id)
    handleClearCustomAvatar()
  }

  const dismissAlert = () => setGeneralAlert(null)

  const handleGoogleSignIn = async () => {
    setIsGoogleConnecting(true)
    setGeneralAlert(null)

    try {
      const result = await loginWithGoogle()
      setIsGoogleConnecting(false)

      // Criterio US-02: si es su primer ingreso o perfil incompleto, va a /elegir-usuario
      if (result.isNewUser || !result.user.profileComplete) {
        navigate('/elegir-usuario')
      } else {
        navigate('/panel')
      }
    } catch (err) {
      setIsGoogleConnecting(false)
      const msg = err instanceof Error ? err.message : 'No pudimos conectar con Google. Intenta de nuevo'
      setGeneralAlert({
        variant: 'error',
        title: 'Error de ingreso con Google',
        message: msg,
      })
    }
  }

  const handleCancelGoogle = () => {
    setIsGoogleConnecting(false)
    setGeneralAlert({
      variant: 'info',
      title: 'Ingreso cancelado',
      message: 'Se canceló la conexión con Google. Puedes intentar de nuevo o registrarte manualmente.',
    })
  }

  const handleSubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault()
    if (submitting.current) return
    setGeneralAlert(null)

    const { isValid, errors: validationErrors, firstErrorField } = validateRegisterForm(formData)

    if (!isValid) {
      setErrors(validationErrors)
      const count = Object.keys(validationErrors).length
      // Si el error está en el paso 1 (nombres, apellidos o usuario), se vuelve a ese paso:
      // si no, la persona cree que el problema está en el correo o la contraseña.
      const onStepOne = firstErrorField !== null && STEP_ONE_FIELDS.includes(firstErrorField)
      setGeneralAlert({
        variant: 'error',
        title: `Por favor corrige ${count} ${count === 1 ? 'campo' : 'campos'} para continuar`,
        message: onStepOne
          ? 'Te devolvimos al paso 1 para corregir tus datos. Conservamos lo que escribiste en el paso 2.'
          : 'Revisa los campos señalados a continuación. Conservamos tu información para que solo corrijas los datos con observaciones.',
      })
      if (onStepOne && firstErrorField) {
        setStep(1)
        requestAnimationFrame(() => focusFirstErrorField(firstErrorField))
      } else if (firstErrorField) {
        focusFirstErrorField(firstErrorField)
      }
      return
    }

    submitting.current = true
    setIsLoading(true)

    try {
      const response = await register(formData)
      setAvatarSaveFailed(Boolean(response.avatarSaveFailed))
      setSessionStarted(response.sessionStarted !== false)
      setSuccessUser(response.user)
    } catch (err: unknown) {
      if (err instanceof AuthError) {
        if (err.code === 'USERNAME_TAKEN') {
          setUsernameStatus('taken')
          setStep(1)
          setErrors((prev) => ({
            ...prev,
            username: 'Este nombre de usuario ya está en uso, prueba con otro.',
          }))
          setGeneralAlert({
            variant: 'error',
            title: 'Nombre de usuario no disponible',
            message: 'El nombre de usuario ingresado ya pertenece a otra cuenta. Por favor elige uno diferente.',
          })
          requestAnimationFrame(() => focusFirstErrorField('username'))
          return
        }

        if (err.code === 'EMAIL_ALREADY_IN_USE') {
          setErrors((prev) => ({
            ...prev,
            email: 'Este correo ya tiene una cuenta. ¿Quieres iniciar sesión?',
          }))
          setGeneralAlert({
            variant: 'warning',
            title: 'Conflicto de autenticación',
            message: 'Este correo institucional ya tiene una cuenta activa en Estudiemos.',
            action: 'login',
          })
          focusFirstErrorField('email')
          return
        }

        if (err.code === 'NETWORK_ERROR') {
          setGeneralAlert({
            variant: 'error',
            title: 'No pudimos confirmar el registro',
            message: err.message,
            action: 'retry',
          })
          return
        }

        setGeneralAlert({
          variant: 'error',
          title: 'Error en el registro',
          message: err.message,
        })
      } else {
        setGeneralAlert({
          variant: 'error',
          title: 'Error de conexión',
          message: 'No pudimos conectarnos con el servidor. Revisa tu conexión a internet e inténtalo nuevamente.',
          action: 'retry',
        })
      }
    } finally {
      submitting.current = false
      setIsLoading(false)
    }
  }

  const handleNextStep = () => {
    const stepErrors: FormErrors = {}
    // Misma regla que al enviar (E2-10): un número en los apellidos se avisa aquí, no en el paso 2.
    const nombresErr = validatePersonName(formData.nombres, 'nombres')
    if (nombresErr) stepErrors.nombres = nombresErr
    const apellidosErr = validatePersonName(formData.apellidos, 'apellidos')
    if (apellidosErr) stepErrors.apellidos = apellidosErr
    const userErr = validateUsername(formData.username)
    if (userErr) stepErrors.username = userErr
    else if (usernameStatus === 'taken') stepErrors.username = 'Este nombre de usuario ya está en uso, prueba con otro.'

    if (Object.keys(stepErrors).length > 0) {
      setErrors((prev) => ({ ...prev, ...stepErrors }))
      if (stepErrors.nombres) nombresRef.current?.focus()
      else if (stepErrors.apellidos) apellidosRef.current?.focus()
      else if (stepErrors.username) usernameRef.current?.focus()
      return
    }

    setErrors({})
    setGeneralAlert(null)
    setStep(2)
    setTimeout(() => emailRef.current?.focus(), 50)
  }

  const handlePrevStep = () => {
    setStep(1)
    setGeneralAlert(null)
  }

  return {
    formData,
    errors,
    generalAlert,
    isLoading,
    isGoogleConnecting,
    successUser,
    avatarSaveFailed,
    sessionStarted,
    usernameStatus,
    detectedUniversity,
    step,
    refs: {
      nombres: nombresRef,
      apellidos: apellidosRef,
      username: usernameRef,
      email: emailRef,
      password: passwordRef,
      confirmPassword: confirmPasswordRef,
    },
    handleChange,
    handlePresetAvatarSelect,
    handleCustomAvatarSelect,
    handleClearCustomAvatar,
    handleUsernameBlur,
    handleNextStep,
    handlePrevStep,
    handleSubmit,
    handleGoogleSignIn,
    handleCancelGoogle,
    setGeneralAlert,
    dismissAlert,
  }
}
