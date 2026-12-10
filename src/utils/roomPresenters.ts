export type Presenter = { peerId: string; uid: string; name: string }
type Snapshot = { presenter?: Presenter | null; presenters?: Presenter[] }
type Presentations = { multiple: boolean; presenters: Presenter[] }

export function initialPresentations(snapshot: Snapshot = {}): Presentations {
  if (Array.isArray(snapshot.presenters)) {
    return { multiple: true, presenters: [...new Map(snapshot.presenters.map(presenter => [presenter.peerId, presenter])).values()] }
  }
  return { multiple: false, presenters: snapshot.presenter ? [snapshot.presenter] : [] }
}

export function updatePresentations(state: Presentations, change: { started: Presenter } | { stopped: string }): Presentations {
  if ('stopped' in change) {
    return { ...state, presenters: state.presenters.filter(presenter => presenter.peerId !== change.stopped) }
  }
  const presenter = change.started
  if (!state.multiple) return { ...state, presenters: [presenter] }
  return { ...state, presenters: state.presenters.some(item => item.peerId === presenter.peerId)
    ? state.presenters.map(item => item.peerId === presenter.peerId ? presenter : item)
    : [...state.presenters, presenter] }
}
