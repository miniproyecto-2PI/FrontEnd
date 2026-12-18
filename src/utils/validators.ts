import type { RegisterFormData, FormErrors } from '../types/auth'

export const USERNAME_REGEX = /^[a-zA-Z0-9_.]{3,20}$/
export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/
export const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/

export const KNOWN_UNIVERSITIES: Record<string, string> = {
  'correounivalle.edu.co': 'Universidad del Valle'
}

export function getUniversityName(email: string): string | null {
  if (!email || !email.includes('@')) return null
  const domain = email.split('@')[1]?.toLowerCase().trim()
  if (!domain) return null
  return KNOWN_UNIVERSITIES[domain] ?? (domain.endsWith('.edu.co') ? 'Institución de Educación Superior' : null)
}

/** Reglas del nombre de usuario en una línea, para mostrarlas antes de escribir (P03-01, U-P04-01). */
export const USERNAME_RULE = 'De 3 a 20 caracteres: letras sin tilde, números, punto (.) o guion bajo (_). Sin espacios, guiones (-) ni @.'

/** U-P04-01: nombra el carácter que sobra para que la corrección sea inmediata. */
function invalidCharacterMessage(username: string): string | null {
  const invalid = [...username].find((char) => !/[a-zA-Z0-9_.]/.test(char))
  if (invalid === undefined) return null
  if (invalid === '-') return 'El guion (-) no se admite. Usa guion bajo (_) o punto (.), por ejemplo maria_gomez.'
  if (invalid === '@') return 'No escribas la @: la agregamos nosotros. Usa letras, números, punto (.) o guion bajo (_).'
  if (/\p{L}/u.test(invalid)) {
    return `La «${invalid}» no se admite. Escribe las letras sin tilde ni ñ, por ejemplo «n» en lugar de «ñ».`
  }
  return `El carácter «${invalid}» no se admite. Usa letras, números, punto (.) o guion bajo (_).`
}

export function validateUsername(username: string): string | null {
  const trimmed = username.trim()
  if (!trimmed) {
    return 'El nombre de usuario es obligatorio.'
  }
  if (/\s/.test(username)) {
    return 'El nombre de usuario no puede contener espacios.'
  }
  const invalidCharacter = invalidCharacterMessage(trimmed)
  if (invalidCharacter) return invalidCharacter
  if (trimmed.length < 3 || trimmed.length > 20) {
    return 'El nombre de usuario debe tener entre 3 y 20 caracteres.'
  }
  if (!USERNAME_REGEX.test(username)) {
    return 'Solo se permiten letras, números, punto (.) o guion bajo (_).'
  }
  return null
}

/** Letras (con tildes y ñ), espacios, apóstrofo y guion. */
const PERSON_NAME_REGEX = /^[\p{L}\p{M}]+(?:[ '’-][\p{L}\p{M}]+)*$/u

/**
 * E2-10: nombres y apellidos con al menos 2 letras y sin números ni símbolos.
 * La API solo exige de 1 a 50 caracteres; esta regla es más estricta y compatible.
 */
export function validatePersonName(value: string, label: 'nombres' | 'apellidos'): string | null {
  const trimmed = value.trim().replace(/\s+/g, ' ')
  if (!trimmed) return `Escribe tus ${label}.`
  if (trimmed.length > 50) return `Tus ${label} pueden tener máximo 50 caracteres.`
  if (!PERSON_NAME_REGEX.test(trimmed)) {
    return `Escribe tus ${label} solo con letras, sin números ni símbolos. Por ejemplo: ${label === 'nombres' ? 'María José' : 'Gómez Díaz'}.`
  }
  if (trimmed.replace(/[^\p{L}]/gu, '').length < 2) return `Tus ${label} deben tener al menos 2 letras.`
  return null
}

export function validateEmail(email: string): string | null {
  const trimmed = email.trim()
  if (!trimmed) {
    return 'El correo electrónico es obligatorio.'
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return 'Escribe un correo válido, por ejemplo nombre@correo.com'
  }
  return null
}

export function validatePassword(password: string): string | null {
  if (!password) {
    return 'La contraseña es obligatoria.'
  }
  if (password.length < 8) {
    return 'La contraseña debe tener mínimo 8 caracteres.'
  }
  if (!/(?=.*[A-Za-z])/.test(password) || !/(?=.*\d)/.test(password)) {
    return 'La contraseña debe contener al menos una letra y un número.'
  }
  return null
}

export function validateRegisterForm(data: RegisterFormData): { isValid: boolean; errors: FormErrors; firstErrorField: keyof RegisterFormData | null } {
  const errors: FormErrors = {}
  let firstErrorField: keyof RegisterFormData | null = null

  // Nombres y apellidos (E2-10)
  const nombresError = validatePersonName(data.nombres, 'nombres')
  if (nombresError) {
    errors.nombres = nombresError
    if (!firstErrorField) firstErrorField = 'nombres'
  }
  const apellidosError = validatePersonName(data.apellidos, 'apellidos')
  if (apellidosError) {
    errors.apellidos = apellidosError
    if (!firstErrorField) firstErrorField = 'apellidos'
  }

  // Username
  const usernameError = validateUsername(data.username)
  if (usernameError) {
    errors.username = usernameError
    if (!firstErrorField) firstErrorField = 'username'
  }

  // La foto de perfil es opcional: sin foto se muestran las iniciales

  // Correo
  const emailError = validateEmail(data.email)
  if (emailError) {
    errors.email = emailError
    if (!firstErrorField) firstErrorField = 'email'
  }

  // Contraseña
  const passwordError = validatePassword(data.password)
  if (passwordError) {
    errors.password = passwordError
    if (!firstErrorField) firstErrorField = 'password'
  }

  // Confirmar contraseña
  if (!data.confirmPassword) {
    errors.confirmPassword = 'Debes confirmar tu contraseña.'
    if (!firstErrorField) firstErrorField = 'confirmPassword'
  } else if (data.password !== data.confirmPassword) {
    errors.confirmPassword = 'Las contraseñas no coinciden. Escribe la misma contraseña para confirmar.'
    if (!firstErrorField) firstErrorField = 'confirmPassword'
  }

  const isValid = Object.keys(errors).length === 0
  return { isValid, errors, firstErrorField }
}

