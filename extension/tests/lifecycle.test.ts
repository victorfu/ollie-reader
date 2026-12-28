import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Lesson } from '../src/englishBuddy/lesson'
import { allowedPage, internal, stopFor } from '../src/englishBuddy/policy'
import { capture } from '../src/englishBuddy/audio'
import { connect, safeSession } from '../src/englishBuddy/realtime'

const target = { id: 'first', pending: true, allowed: true, tab: 1, win: 2 }
const secret = { model: 'mini', clientSecret: 'ek_temp', expiresAt: Date.now() / 1000 | 0 }
const next = () => vi.advanceTimersByTimeAsync(0)
beforeEach(() => { vi.useFakeTimers(); secret.expiresAt = Math.floor(Date.now() / 1000) + 60 })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

function fixture() {
  let uid: string | undefined = 'A'
  let notify: (uid?: string) => void
  let disconnect: () => void
  let update: (e: unknown) => void
  const auth = {
    ready: Promise.resolve(), current: () => uid ? { uid, getIdToken: vi.fn() } : null,
    watch(fn: typeof notify) { notify = fn; return vi.fn() },
  }
  const port = { disconnect: vi.fn(), postMessage: vi.fn(),
    onDisconnect: { addListener(fn: typeof disconnect) { disconnect = fn } },
    onMessage: { addListener(fn: typeof update) { update = fn } } }
  const deps = {
    demo: false, auth, worker: vi.fn().mockResolvedValue(true), mint: vi.fn().mockResolvedValue(secret),
    open: vi.fn().mockReturnValue(port), state: vi.fn(), update: vi.fn(), reset: vi.fn(),
  }
  return { deps, port, lesson: new Lesson(deps), change(next?: string) { uid = next; notify(uid) },
    disconnect: () => disconnect(), send: (e: unknown) => update(e) }
}
it.each(['auth', 'worker', 'mint', 'capture', 'ready'])('Stop during %s is idempotent and discards late work', async stage => {
  const f = fixture()
  const gate = Promise.withResolvers<void>()
  if (stage === 'auth') f.deps.auth.ready = gate.promise
  if (stage === 'worker') f.deps.worker.mockReturnValueOnce(gate.promise.then(() => true))
  if (stage === 'mint') f.deps.mint.mockReturnValueOnce(gate.promise.then(() => secret))
  const pending = f.lesson.start(target)
  await next()
  if (stage === 'ready') f.send({ id: target.id, kind: 'ready' })
  f.lesson.stop()
  f.lesson.stop()
  gate.resolve()
  await pending
  if (stage === 'auth' || stage === 'worker') expect(f.deps.mint).not.toHaveBeenCalled()
  if (stage === 'ready' || stage === 'capture') {
    expect(f.port.disconnect).toHaveBeenCalledOnce()
    f.send({ id: target.id, kind: 'ready' })
  } else expect(f.deps.open).not.toHaveBeenCalled()
  expect(f.deps.state).toHaveBeenLastCalledWith('idle', undefined)
  expect(f.deps.worker.mock.calls.filter(c => c[0] === 'stop')).toHaveLength(1)
})
it.each(['B', undefined])('invalidates late secret on switch/logout %s', async uid => {
  const f = fixture()
  const gate = Promise.withResolvers<typeof secret>()
  f.deps.mint.mockReturnValue(gate.promise)
  const start = f.lesson.start(target)
  await next()
  f.change(uid)
  gate.resolve(secret)
  await start
  expect(f.deps.mint.mock.calls[0]![2].aborted).toBe(true)
  expect(f.deps.open).not.toHaveBeenCalled()
})
it('deduplicates clicks, ignores a stale port, stops on revocation and does not auto-login', async () => {
  const f = fixture()
  await Promise.all([f.lesson.start(target), f.lesson.start(target)])
  expect(f.deps.mint).toHaveBeenCalledOnce()
  expect(f.port.postMessage).toHaveBeenCalledExactlyOnceWith({ op: 'start', id: target.id, secret })
  f.send({ id: 'other', kind: 'ready' })
  expect(f.deps.state).toHaveBeenCalledOnce()
  f.change()
  expect(f.port.disconnect).toHaveBeenCalledOnce()
  await f.lesson.start(target)
  expect(f.deps.mint).toHaveBeenCalledOnce()
  expect(f.deps.state).toHaveBeenLastCalledWith('error', 'login')
})
it('releases on disconnect, panel close and startup timeout', async () => {
  for (const mode of ['timeout', 'disconnect', 'close']) {
    const f = fixture()
    await f.lesson.start(target)
    if (mode === 'timeout') await vi.advanceTimersByTimeAsync(35001)
    if (mode === 'close') f.lesson.dispose()
    if (mode === 'disconnect') f.disconnect()
    expect(f.port.disconnect).toHaveBeenCalledOnce()
  }
})
it('rejects blocked targets and unavailable capture before connecting', async () => {
  const f = fixture()
  await f.lesson.start({ ...target, allowed: false })
  expect(f.deps.mint).not.toHaveBeenCalled()
  f.deps.worker.mockResolvedValue(false)
  await f.lesson.start(target)
  expect(f.deps.mint).not.toHaveBeenCalled()
  expect(f.deps.open).not.toHaveBeenCalled()
})
it('never mints on a rejected prepare or a user change during preparation', async () => {
  const f = fixture()
  f.deps.worker.mockRejectedValueOnce(Error('network'))
  await f.lesson.start(target)
  expect(f.deps.mint).not.toHaveBeenCalled()
  const prepared = Promise.withResolvers<boolean>()
  f.deps.worker.mockReturnValueOnce(prepared.promise)
  const start = f.lesson.start(target)
  await next()
  expect(f.deps.mint).not.toHaveBeenCalled()
  f.change('B')
  prepared.resolve(true)
  await start
  expect(f.deps.mint).not.toHaveBeenCalled()
  expect(f.deps.open).not.toHaveBeenCalled()
})
it('handles navigation, switching and close using only persisted binding, even after worker restart', () => {
  const saved = structuredClone(target)
  expect(stopFor(saved, { kind: 'active', tab: 3, win: 1 })).toBe(false)
  expect(stopFor(saved, { kind: 'active', tab: 3, win: 2 })).toBe(true)
  expect(stopFor(saved, { kind: 'close', win: 1 })).toBe(false)
  expect(stopFor(saved, { kind: 'close', win: 2 })).toBe(true)
  expect(stopFor(saved, { kind: 'navigate', tab: 1 })).toBe(true)
})
it('rejects external senders, unexpected paths, host suffix attacks and local pages in production', () => {
  vi.stubGlobal('chrome', { runtime: { id: 'mine', getURL: (s: string) => 'chrome-extension://mine/' + s } })
  const url = 'chrome-extension://mine/sidepanel.html'
  expect(internal({ id: 'other', url }, 'sidepanel.html')).toBe(false)
  expect(internal({ id: 'mine', url }, 'options.html')).toBe(false)
  expect(internal({ id: 'mine', url }, 'sidepanel.html')).toBe(true)
  for (const raw of ['http://nativecamp.net', 'https://notnativecamp.net/', 'https://nativecamp.net.other/', 'https://nativecamp.net@evil.org/', 'http://127.0.0.1:4179/', undefined]) expect(allowedPage(raw)).toBe(false)
  expect(allowedPage('https://nativecamp.net/lesson')).toBe(true)
  expect(allowedPage('https://www.nativecamp.net/')).toBe(true)
})

it.each(['ended', 'suspended', 'abort', 'late'])('uses audio-only tab constraints, single playback and releases on %s', async mode => {
  const ac = new AbortController()
  const track = { stop: vi.fn(), readyState: 'live', onended: vi.fn() }
  const media = vi.fn().mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] })
  const source = { connect: vi.fn(), disconnect: vi.fn() }
  const ctx = { state: 'running', destination: {}, resume: vi.fn(), close: vi.fn(), createMediaStreamSource: () => source, onstatechange: vi.fn() }
  vi.stubGlobal('AudioContext', class { constructor() { return ctx } })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: media } })
  const work = capture('tab-only', ac.signal, () => ac.abort())
  if (mode === 'late') { ac.abort(); await expect(work).rejects.toThrow() }
  else {
    expect(await work).toBe(track)
    expect(source.connect).toHaveBeenCalledExactlyOnceWith(ctx.destination)
    if (mode === 'ended') track.onended()
    if (mode === 'suspended') { ctx.state = 'suspended'; ctx.onstatechange() }
    if (mode === 'abort') ac.abort()
    expect(source.disconnect).toHaveBeenCalledOnce()
    expect(ctx.close).toHaveBeenCalledOnce()
  }
  expect(track.stop).toHaveBeenCalledOnce()
  expect(media).toHaveBeenCalledExactlyOnceWith({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: 'tab-only' } }, video: false })
})
it('waits for verified session before track attachment and shuts down on channel failure', async () => {
  vi.stubGlobal('__VAD__', 400)
  vi.stubGlobal('__SYNTHETIC__', false)
  const session = { model: 'mini', output_modalities: ['text'], audio: { input: { turn_detection: {
    type: 'server_vad', create_response: true, interrupt_response: true, silence_duration_ms: 400,
  } } } }
  expect(safeSession({ ...session, output_modalities: ['audio'] }, 'mini', 400)).toBe(false)
  const sender = { replaceTrack: vi.fn() }
  const channel = { close: vi.fn(), onmessage: vi.fn(), onerror: vi.fn() }
  const pc = { close: vi.fn(), addTransceiver: () => ({ sender }), createDataChannel: () => channel,
    createOffer: () => ({ sdp: 'offer' }), setLocalDescription: vi.fn(), setRemoteDescription: vi.fn() }
  vi.stubGlobal('RTCPeerConnection', class { constructor() { return pc } })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('sdp')))
  const ac = new AbortController()
  const work = connect(secret, {} as MediaStreamTrack, ac.signal, vi.fn(), () => ac.abort())
  await next()
  expect(sender.replaceTrack).not.toHaveBeenCalled()
  channel.onmessage({ data: JSON.stringify({ type: 'session.created', session }) })
  await work
  expect(sender.replaceTrack).toHaveBeenCalledOnce()
  channel.onerror()
  expect(pc.close).toHaveBeenCalledOnce()
  expect(channel.close).toHaveBeenCalledOnce()
})
