/** Código TS-05 con el que el servidor rechazó un envío del chat (useRoomRealtime lo lanza como mensaje). */
export function chatErrorCode(error: unknown): string | undefined {
  return error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : undefined
}

/** TS-11: el tiempo real limita los envíos por usuario (10 en 10 s) y responde TOO_MANY_REQUESTS. */
export function isChatRateLimited(error: unknown): boolean {
  return chatErrorCode(error) === 'TOO_MANY_REQUESTS'
}
