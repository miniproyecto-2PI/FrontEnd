type Activation<T> = {
  canActivate: () => boolean
  reserve: () => Promise<void>
  unreserve: () => void
  activate: (capture: T) => void
  release: (capture: T) => void
}

/** Swap a validated source without acquiring or releasing the active room reservation. */
export async function activateScreenCapture<T>(next: T, previous: T | null, actions: Activation<T>) {
  if (!actions.canActivate()) return false
  let activated = false
  try {
    if (!previous) await actions.reserve()
    if (!actions.canActivate()) return false
    actions.activate(next)
    activated = true
    if (previous) actions.release(previous)
    return true
  } finally {
    if (!previous && !activated) actions.unreserve()
  }
}
