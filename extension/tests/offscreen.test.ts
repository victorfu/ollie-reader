import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { rates } from '../src/englishBuddy/cost'

const rtc = vi.hoisted(() => vi.fn())
vi.mock('../src/englishBuddy/realtime', () => ({ connect: rtc }))
vi.mock('../fixtures/synthetic', () => ({ synthetic: async () => ({ track: {}, play: vi.fn() }) }))

const id = '12345678-1234-1234-1234-123456789abc'
const listener = () => ({ addListener: vi.fn() })
const port = () => ({
  name: 'buddy:' + id,
  sender: { id: 'local', url: 'chrome-extension://local/sidepanel.html' },
  onMessage: listener(), onDisconnect: listener(), postMessage: vi.fn(), disconnect: vi.fn(),
})
const event = listener()
const stream = vi.fn()
const track = { readyState: 'live', stop: vi.fn() }
const node = { connect: vi.fn(), disconnect: vi.fn() }
const issue = vi.fn()
const start = { op: 'start', id, secret: { clientSecret: 'ek_test', model: rates.model, expiresAt: Math.floor(Date.now()/1000) + 60 } }

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('__SYNTHETIC__', false)
  vi.stubGlobal('__DEMO__', false)
  vi.stubGlobal('addEventListener', vi.fn())
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    createMediaStreamSource() { return node }
    resume() {}
    close() {}
  })
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: stream } })
  stream.mockResolvedValue({ getTracks: () => [track], getAudioTracks: () => [track] })
  vi.stubGlobal('chrome', { runtime: { id: 'local', getURL: (path: string) => 'chrome-extension://local/' + path,
    onConnect: event, sendMessage: issue } })
  issue.mockResolvedValue('one-time')
  await import('../src/entrypoints/offscreen/main')
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetAllMocks(); vi.resetModules() })

it('rejects strangers and wrong sessions and releases replay and WebRTC at the cost threshold', async () => {
  const claim = event.addListener.mock.calls[0]![0]
  const external = port()
  external.sender.id = 'external'
  claim(external)
  expect(external.disconnect).toHaveBeenCalledOnce()
  const panel = port()
  claim(panel)
  const duplicate = port()
  claim(duplicate)
  expect(duplicate.disconnect).toHaveBeenCalledOnce()
  const receive = panel.onMessage.addListener.mock.calls[0]![0]
  receive({ ...start, id: 'wrong' })
  receive({ ...start, op: 'other' })
  expect(issue).not.toHaveBeenCalled()
  receive(start)
  receive(start)
  await vi.advanceTimersByTimeAsync(0)
  expect(rtc).toHaveBeenCalledOnce()
  expect(node.connect).toHaveBeenCalledOnce()
  expect(panel.postMessage).toHaveBeenCalledWith({ id, kind: 'ready' })
  const [, , signal, accept] = rtc.mock.calls[0]!
  accept({ type: 'response.done', response: { id: 'paid', status: 'cancelled', usage: {
    input_token_details: { text_tokens: 10, audio_tokens: 100000, cached_tokens: 0 }, output_tokens: 10,
  } } })
  expect(panel.postMessage).toHaveBeenLastCalledWith({ id, kind: 'error', reason: 'budget' })
  expect(signal.aborted).toBe(true)
  expect(track.stop).toHaveBeenCalledOnce()
  expect(node.disconnect).toHaveBeenCalledOnce()
})
it('does not touch getUserMedia if permission or gesture is missing', async () => {
  issue.mockResolvedValue(false)
  const panel = port()
  event.addListener.mock.calls[0]![0](panel)
  panel.onMessage.addListener.mock.calls[0]![0](start)
  await vi.advanceTimersByTimeAsync(0)
  expect(stream).not.toHaveBeenCalled()
  expect(panel.postMessage).toHaveBeenLastCalledWith({ id, kind: 'error', reason: 'gesture' })
})
it('pauses a synthetic connection when reasoning alone pushes a response over budget', async () => {
  vi.stubGlobal('__SYNTHETIC__', true)
  vi.stubGlobal('__ARMED__', true)
  vi.stubGlobal('__BUDGET__', 0.004)
  const panel = port()
  event.addListener.mock.calls[0]![0](panel)
  panel.onMessage.addListener.mock.calls[0]![0](start)
  await vi.advanceTimersByTimeAsync(0)
  const [, , signal, accept] = rtc.mock.calls[0]!
  accept({ type: 'response.done', response: { id: 'r', status: 'completed', usage: {
    input_token_details: { text_tokens: 0, audio_tokens: 0, cached_tokens: 0 },
    output_token_details: { text_tokens: 1500, reasoning_tokens: 500 },
  } } })
  expect(panel.postMessage).toHaveBeenCalledWith({
    id, kind: 'usage', totals: expect.objectContaining({ output: 2000, incomplete: false, pause: true }),
  })
  expect(panel.postMessage).toHaveBeenLastCalledWith({ id, kind: 'error', reason: 'budget' })
  expect(signal.aborted).toBe(true)
})
it('losing the panel while the capture ID is pending prevents capture', async () => {
  const panel = port()
  event.addListener.mock.calls[0]![0](panel)
  panel.onMessage.addListener.mock.calls[0]![0](start)
  panel.onDisconnect.addListener.mock.calls[0]![0]()
  await vi.advanceTimersByTimeAsync(0)
  expect(stream).not.toHaveBeenCalled()
  expect(rtc).not.toHaveBeenCalled()
})
it('releases the disconnected owner, notifies the worker and accepts a new session', async () => {
  const claim = event.addListener.mock.calls[0]![0]
  const first = port()
  claim(first)
  first.onMessage.addListener.mock.calls[0]![0](start)
  await vi.advanceTimersByTimeAsync(0)
  const disconnect = first.onDisconnect.addListener.mock.calls[0]![0]
  disconnect()
  expect(track.stop).toHaveBeenCalledOnce()
  expect(rtc.mock.calls[0]![2].aborted).toBe(true)
  expect(issue).toHaveBeenLastCalledWith({ op: 'stop', id })
  const next = port()
  const nextId = crypto.randomUUID()
  next.name = 'buddy:' + nextId
  claim(next)
  expect(next.disconnect).not.toHaveBeenCalled()
  next.onMessage.addListener.mock.calls[0]![0]({ ...start, id: nextId })
  await vi.advanceTimersByTimeAsync(0)
  disconnect()
  expect(issue).toHaveBeenLastCalledWith({ op: 'capture', id: nextId })
  expect(next.postMessage).toHaveBeenCalledWith({ id: nextId, kind: 'ready' })
  expect(rtc.mock.calls[1]![2].aborted).toBe(false)
})

it.each([true, false])('forwards early timing only for synthetic runs (synthetic: %s)', async synthetic => {
  vi.stubGlobal('__SYNTHETIC__', synthetic)
  vi.stubGlobal('__ARMED__', true)
  vi.stubGlobal('__BUDGET__', 1)
  const panel = port()
  event.addListener.mock.calls[0]![0](panel)
  panel.onMessage.addListener.mock.calls[0]![0](start)
  await vi.advanceTimersByTimeAsync(0)
  const accept = rtc.mock.calls[0]![3]
  accept({ type: 'input_audio_buffer.speech_started', item_id: 'a' })
  accept({ type: 'input_audio_buffer.speech_stopped', item_id: 'a' })
  accept({ type: 'response.created', response: { id: 'r' } })
  accept({ type: 'response.output_text.delta', response_id: 'r', delta: 'SKIP' })
  const timings = panel.postMessage.mock.calls.map(([message]) => message).filter(m => m.kind === 'timing')
  expect(timings).toEqual(synthetic ? [
    { id, kind: 'timing', turn: 1, stamp: { t1: expect.any(Number) } },
    { id, kind: 'timing', turn: 1, stamp: { t2: expect.any(Number) } },
  ] : [])
})

it.each(['initial', 'resume', 'connecting', 'before-ready', 'listening'])('stops a muted classroom track during %s', async stage => {
  const audio = { readyState: 'live', muted: stage === 'initial', stop: vi.fn(), onmute: null as (() => void) | null }
  stream.mockResolvedValue({ getTracks: () => [audio], getAudioTracks: () => [audio] })
  const resume = Promise.withResolvers<void>()
  const connected = Promise.withResolvers<void>()
  const close = vi.fn()
  vi.stubGlobal('AudioContext', class {
    state = 'running'
    createMediaStreamSource() { return node }
    resume() { return resume.promise }
    close = close
  })
  rtc.mockReturnValue(connected.promise)
  const panel = port()
  event.addListener.mock.calls[0]![0](panel)
  panel.onMessage.addListener.mock.calls[0]![0](start)
  await vi.advanceTimersByTimeAsync(0)
  if (stage === 'resume') audio.muted = true
  resume.resolve()
  await vi.advanceTimersByTimeAsync(0)
  if (stage === 'listening') {
    connected.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(panel.postMessage).toHaveBeenCalledWith({ id, kind: 'ready' })
  }
  if (stage === 'connecting' || stage === 'listening') {
    audio.muted = true
    audio.onmute?.()
  }
  // Chrome may update the property before dispatching the event.
  if (stage === 'before-ready') audio.muted = true
  connected.resolve()
  await vi.advanceTimersByTimeAsync(0)
  expect(panel.postMessage).toHaveBeenLastCalledWith({ id, kind: 'error', reason: 'sound' })
  if (stage !== 'listening') expect(panel.postMessage).not.toHaveBeenCalledWith({ id, kind: 'ready' })
  if (stage === 'initial' || stage === 'resume') expect(rtc).not.toHaveBeenCalled()
  else expect(rtc.mock.calls[0]![2].aborted).toBe(true)
  expect(audio.stop).toHaveBeenCalledOnce()
  if (stage !== 'initial') {
    expect(node.disconnect).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  }
})

it.each(['demo', 'synthetic', 'classroom'])('handles loss of network in the %s build', async mode => {
  vi.stubGlobal('__DEMO__', mode === 'demo')
  vi.stubGlobal('__SYNTHETIC__', mode === 'synthetic')
  vi.stubGlobal('__ARMED__', true)
  vi.stubGlobal('__BUDGET__', 1)
  const events = new EventTarget()
  vi.stubGlobal('addEventListener', events.addEventListener.bind(events))
  const panel = port()
  event.addListener.mock.calls[0]![0](panel)
  panel.onMessage.addListener.mock.calls[0]![0](start)
  await vi.advanceTimersByTimeAsync(0)
  expect(panel.postMessage).toHaveBeenCalledWith({ id, kind: 'ready' })
  events.dispatchEvent(new Event('offline'))
  if (mode === 'demo') {
    expect(track.stop).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(4800)
    expect(panel.postMessage).toHaveBeenCalledWith(expect.objectContaining({ id, kind: 'cards' }))
    expect(rtc).not.toHaveBeenCalled()
    events.dispatchEvent(new Event('pagehide'))
    expect(track.stop).toHaveBeenCalledOnce()
  } else {
    expect(panel.postMessage).toHaveBeenLastCalledWith({ id, kind: 'error', reason: 'network' })
    expect(rtc.mock.calls[0]![2].aborted).toBe(true)
  }
})

it('stops the classroom connection on the tenth ten-cent response, never one response late', async () => {
  const panel = port()
  event.addListener.mock.calls[0]![0](panel)
  panel.onMessage.addListener.mock.calls[0]![0](start)
  await vi.advanceTimersByTimeAsync(0)
  const [, , signal, accept] = rtc.mock.calls[0]!
  for (let i = 1; i <= 10; i++) {
    expect(signal.aborted).toBe(false)
    accept({ type: 'response.done', response: { id: String(i), status: 'completed', usage: {
      input_token_details: { text_tokens: 0, audio_tokens: 10000, cached_tokens: 0 }, output_tokens: 0,
    } } })
  }
  expect(signal.aborted).toBe(true)
  expect(panel.postMessage).toHaveBeenLastCalledWith({ id, kind: 'error', reason: 'budget' })
  expect(track.stop).toHaveBeenCalledOnce()
})
