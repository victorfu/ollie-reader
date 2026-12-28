export function hasAudio(track: MediaStreamTrack | undefined): track is MediaStreamTrack {
  return track?.readyState === 'live' && !track.muted
}

export async function capture(streamId: string, signal: AbortSignal, fail: () => void) {
  signal.throwIfAborted()
  if (!streamId) throw Error('gesture')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: streamId } } as MediaTrackConstraints,
    video: false,
  })
  function release() { for (const track of stream.getTracks()) track.stop() }
  const track = stream.getAudioTracks()[0]
  if (signal.aborted || !hasAudio(track)) {
    release()
    signal.throwIfAborted()
    throw Error('sound')
  }
  // A source can stop providing audio while the track is still live.
  track.onmute = track.onended = () => { if (!signal.aborted) fail() }
  signal.addEventListener('abort', () => {
    track.onmute = track.onended = null
    release()
  }, { once: true })
  const context = new AudioContext()
  signal.addEventListener('abort', () => { void context.close() }, { once: true })
  const source = context.createMediaStreamSource(stream)
  signal.addEventListener('abort', () => source.disconnect(), { once: true })
  source.connect(context.destination)
  const timeout = Promise.withResolvers<void>()
  const timer = setTimeout(() => timeout.reject(Error('sound')), 1500)
  signal.addEventListener('abort', () => timeout.resolve(), { once: true })
  try {
    await Promise.race([context.resume(), timeout.promise])
  } finally { clearTimeout(timer) }
  signal.throwIfAborted()
  if (context.state !== 'running' || !hasAudio(track)) throw Error('sound')
  context.onstatechange = () => { if (!signal.aborted && context.state !== 'running') fail() }
  return track
}
