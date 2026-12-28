import { sequence } from './questions'
import { clock } from '../src/englishBuddy/turns'

type PlaybackEvent = { kind: 'sample'; index: number; t0: number } | { kind: 'end' }

/** Only packaged, locally synthesized files. No tab capture in this build. */
export async function synthetic(parent: AbortSignal, send: (e: PlaybackEvent) => void, onFailure?: () => void) {
  parent.throwIfAborted()
  const interrupted = new AbortController()
  const signal = AbortSignal.any([parent, interrupted.signal])
  const ctx = new AudioContext()
  const output = ctx.createMediaStreamDestination()
  const track = output.stream.getAudioTracks()[0]!
  function fail() {
    if (signal.aborted) return
    interrupted.abort(Error('sound'))
    onFailure?.()
  }
  function check() {
    if (ctx.state !== 'running' || track.readyState !== 'live' || track.muted) fail()
    signal.throwIfAborted()
  }
  signal.addEventListener('abort', () => {
    ctx.onstatechange = null
    track.onended = track.onmute = null
    track.stop()
    void ctx.close()
  }, { once: true })
  await ctx.resume()
  check()
  ctx.onstatechange = () => { if (ctx.state !== 'running') fail() }
  track.onended = track.onmute = fail

  async function playSample(buffer: AudioBuffer, index: number) {
    const node = ctx.createBufferSource()
    node.buffer = buffer
    node.connect(output)
    node.connect(ctx.destination)
    const leadMs = 100
    const start = ctx.currentTime + leadMs / 1000
    const end = start + buffer.duration
    const stamp = ctx.getOutputTimestamp()
    const t0 = stamp.contextTime ? performance.timeOrigin + stamp.performanceTime! +
      (end - stamp.contextTime) * 1000 : clock() + leadMs + buffer.duration * 1000

    // Wall time can expire while Web Audio is suspended. Only the source's
    // ended event starts the response window. A missing event fails the run.
    const finished = Promise.withResolvers<void>()
    const wake = () => finished.resolve()
    signal.addEventListener('abort', wake, { once: true })
    let timer = setTimeout(fail, leadMs + buffer.duration * 1000 + 2000)
    // Preserve the previous spacing, including the next sample’s lead time.
    const responseMs = (index === 19 ? 8000 : 4800) - leadMs
    node.onended = () => {
      clearTimeout(timer)
      timer = setTimeout(wake, responseMs)
    }
    try {
      node.start(start)
      send({ kind: 'sample', index, t0 })
      await finished.promise
      check()
      // Allow for audio rendering blocks and timer jitter, but not a frozen clock.
      if (ctx.currentTime < end + responseMs / 1000 - 0.1) fail()
      signal.throwIfAborted()
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', wake)
      node.onended = null
      node.disconnect()
    }
  }

  async function play() {
    for (const index of sequence(__FULL__)) {
      check()
      const file = await fetch(chrome.runtime.getURL('audio/' + index + '.wav'), { signal })
      const buffer = await ctx.decodeAudioData(await file.arrayBuffer())
      check()
      await playSample(buffer, index)
    }
    check()
    send({ kind: 'end' })
  }
  return { track, play }
}
