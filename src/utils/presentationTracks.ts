export function selectPresentationTracks<T extends Pick<MediaStreamTrack, 'kind' | 'readyState'>>(
  devices: readonly T[], screen: T | null, mixedAudio?: T,
): T[] {
  const live = devices.filter(track => track.readyState === 'live')
  if (!screen || screen.readyState !== 'live') return live
  const audio = mixedAudio?.readyState === 'live' ? mixedAudio : live.find(track => track.kind === 'audio')
  // Camera remains on the device stream. Screen has its own sender.
  const camera = live.find(track => track.kind === 'video')
  return [audio, camera].filter((track): track is T => Boolean(track))
}
