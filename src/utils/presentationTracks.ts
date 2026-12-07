export function selectPresentationTracks<T extends Pick<MediaStreamTrack, 'kind' | 'readyState'>>(
  devices: readonly T[], screen: T | null, mixedAudio?: T,
): T[] {
  const live = devices.filter(track => track.readyState === 'live')
  if (!screen || screen.readyState !== 'live') return live
  const audio = mixedAudio?.readyState === 'live' ? mixedAudio : live.find(track => track.kind === 'audio')
  return audio ? [audio, screen] : [screen]
}
