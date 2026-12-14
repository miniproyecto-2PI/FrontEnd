import { sendPasswordResetEmail } from 'firebase/auth'
import { auth, isFirebaseConfigured } from '../config/firebase'

export type PasswordResetErrorCode = 'INVALID_EMAIL' | 'TOO_MANY_ATTEMPTS' | 'NETWORK_ERROR' | 'UNAVAILABLE'

export class PasswordResetError extends Error {
  constructor(message: string, readonly code: PasswordResetErrorCode) {
    super(message)
    this.name = 'PasswordResetError'
  }
}

/**
 * E1-01 (evaluación heurística): envía el enlace para crear una contraseña nueva con
 * Firebase Authentication. Si el correo no tiene cuenta, se responde igual que si la
 * tuviera, para no revelar qué correos están registrados.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  if (!isFirebaseConfigured || !auth) {
    throw new PasswordResetError('La recuperación de contraseña no está disponible en este momento. Inténtalo más tarde.', 'UNAVAILABLE')
  }
  auth.languageCode = 'es'
  const cleanEmail = email.trim().toLowerCase()
  try {
    try {
      // Tras cambiar la contraseña, la página de Firebase ofrece volver a «Iniciar sesión».
      await sendPasswordResetEmail(auth, cleanEmail, { url: `${window.location.origin}/ingresar` })
    } catch (error) {
      const code = (error as { code?: string }).code
      // Si el dominio no está autorizado como destino de vuelta, se envía el enlace sin él.
      if (code !== 'auth/unauthorized-continue-uri' && code !== 'auth/invalid-continue-uri') throw error
      await sendPasswordResetEmail(auth, cleanEmail)
    }
  } catch (error) {
    const code = (error as { code?: string }).code ?? ''
    if (code === 'auth/user-not-found') return
    if (code === 'auth/invalid-email' || code === 'auth/missing-email') {
      throw new PasswordResetError('Escribe un correo válido, por ejemplo nombre@correo.com', 'INVALID_EMAIL')
    }
    if (code === 'auth/too-many-requests') {
      throw new PasswordResetError('Pediste varios enlaces seguidos. Espera unos minutos y vuelve a intentarlo.', 'TOO_MANY_ATTEMPTS')
    }
    if (code === 'auth/network-request-failed') {
      throw new PasswordResetError('No pudimos conectar. Revisa tu conexión a internet y vuelve a intentarlo.', 'NETWORK_ERROR')
    }
    throw new PasswordResetError('No pudimos enviar el enlace. Vuelve a intentarlo en unos minutos.', 'UNAVAILABLE')
  }
}
