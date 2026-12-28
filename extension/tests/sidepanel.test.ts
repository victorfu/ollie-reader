// @vitest-environment jsdom
import { act, createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { createScoreSheet } from '../fixtures/metrics'
import { rates } from '../src/englishBuddy/cost'
import { useView } from '../src/englishBuddy/Panel'
import { replay } from '../fixtures/replay'
import { turns } from '../src/englishBuddy/turns'
import { m } from '../src/i18n/messages/buddy'

let root: Root
vi.mock('react-dom/client', async importOriginal => {
  const { createRoot } = await importOriginal<typeof import('react-dom/client')>()
  return { createRoot: (element: HTMLElement) => (root = createRoot(element)) }
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('__SYNTHETIC__', false)
  document.body.innerHTML = '<div id="root"></div>'
})
afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

const button = () => document.querySelector('button')!
const card = () => document.querySelector('article')?.textContent
const status = () => document.querySelector('[role="status"]')?.textContent
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

async function mount() {
  const mint = vi.fn().mockResolvedValue({ secret: { clientSecret: 'ek_test' } })
  const retry = vi.fn<() => Promise<boolean>>()
  let target = { id: 'old', pending: false, allowed: true, win: 1, tab: 2 }
  let sync: (changes?: Record<string, unknown>) => Promise<void>
  let receive: (message: unknown) => void
  const port = {
    onDisconnect: { addListener: vi.fn() },
    onMessage: { addListener: (fn: typeof receive) => { receive = fn } },
    postMessage: vi.fn(), disconnect: vi.fn(),
  }
  vi.stubGlobal('chrome', {
    windows: { getCurrent: async () => ({ id: 1 }) },
    storage: { session: {
      get: async () => ({ target }),
      onChanged: { addListener: (fn: typeof sync) => { sync = fn }, removeListener: vi.fn() },
    } },
    runtime: {
      connect: () => port,
      sendMessage: async ({ op }: { op: string }) => op === 'retry' ? retry() : op === 'mint' ? mint() : true,
    },
  })
  await act(async () => { await import('../src/entrypoints/sidepanel/main') })
  const accept = turns(rates.model, event => receive({ id: target.id, ...event }))
  return {
    port, retry, mint,
    accept,
    async start(ready = true) {
      target = { ...target, id: 'new', win: 1, pending: true }
      await act(async () => { await sync() })
      if (ready) act(() => receive({ id: target.id, kind: 'ready' }))
    },
    async leave() {
      target = { ...target, pending: false, win: 2 }
      await act(async () => { await sync({ target: {} }) })
    },
    async changeAccount(reason?: string) {
      await act(async () => { await sync({ buddyAuthRevision: { newValue: { reason } } }) })
    },
    speak(index: number, id: string) { act(() => replay(index, id, accept)) },
  }
}

it('keeps usage in the summary without a spending alert or interruption', async () => {
  const f = await mount()
  await f.start()
  act(() => f.accept({ type: 'response.done', response: { id: 'usage', status: 'completed', usage: {
    input_token_details: { text_tokens: 0, audio_tokens: 120000, cached_tokens: 0 }, output_tokens: 0,
  } } }))
  expect(document.querySelector('details')?.textContent).toContain('US$ 1.2000')
  expect(document.querySelector('[role="alert"]')).toBeNull()
  expect(status()).toBe(m.listening)
  expect(button().textContent).toBe(m.stop)
})

it('sends one retry even across the gap between worker acceptance and target sync', async () => {
  const f = await mount()
  const gate = Promise.withResolvers<boolean>()
  f.retry.mockReturnValueOnce(gate.promise).mockResolvedValue(false)
  act(() => { button().click(); button().click() })
  expect(button().disabled).toBe(true)
  await act(async () => { gate.resolve(true) })
  expect(button().disabled).toBe(true)
  act(() => button().click())
  expect(f.retry).toHaveBeenCalledOnce()
  await f.start()
  expect(f.port.postMessage).toHaveBeenCalledOnce()
  expect(status()).toBe(m.listening)
  expect(button().textContent).toBe(m.stop)
})

it('never lets a late rejection hide Stop for a newer active session', async () => {
  const f = await mount()
  const gate = Promise.withResolvers<boolean>()
  f.retry.mockReturnValueOnce(gate.promise)
  act(() => button().click())
  await f.start()
  await act(async () => { gate.resolve(false) })
  expect(status()).toBe(m.listening)
  expect(button().textContent).toBe(m.stop)
  act(() => button().click())
  expect(f.port.disconnect).toHaveBeenCalledOnce()
  expect(status()).toBe(m.idle)
})

it('re-enables retry on a current worker failure', async () => {
  const f = await mount()
  f.retry.mockResolvedValueOnce(false).mockRejectedValueOnce(Error('worker unavailable'))
  await act(async () => button().click())
  expect(status()).toBe(m.error)
  expect(button().disabled).toBe(false)
  await act(async () => button().click())
  expect(f.retry).toHaveBeenCalledTimes(2)
  expect(button().disabled).toBe(false)
  expect(f.port.postMessage).not.toHaveBeenCalled()
})

it('expires previous cards 3500 ms after the first interruption despite repeated SKIPs', async () => {
  const f = await mount()
  await f.start()
  f.speak(0, 'answer')
  const first = card()
  expect(first).toBeTruthy()
  f.speak(15, 'skip1')
  await tick(2000)
  f.speak(16, 'skip2')
  await tick(1499)
  expect(card()).toBe(first)
  expect(document.querySelector('.old')).not.toBeNull()
  await tick(1)
  expect(card()).toBeUndefined()
  f.speak(17, 'skip3')
  expect(card()).toBeUndefined()
})

it('a fresh answer cancels the old deadline and still expires after 30 seconds', async () => {
  const f = await mount()
  await f.start()
  f.speak(0, 'answer')
  f.speak(15, 'skip')
  await tick(3000)
  f.speak(1, 'new')
  await tick(29999)
  expect(card()).toBe('Because it makes me feel relaxed.')
  await tick(1)
  expect(card()).toBeUndefined()
})

it.each([0, 1])('cancels the pending paint on Stop after %i frames', async elapsed => {
  const f = await mount()
  await f.start()
  const queued = new Map<number, FrameRequestCallback>()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { queued.set(++id, cb); return id })
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => queued.delete(handle))
  f.speak(1, 'old')
  if (elapsed) {
    const cb = queued.get(id)!
    queued.delete(id)
    act(() => cb(0))
  }
  expect(queued.size).toBe(1)
  const stale = queued.get(id)!
  act(() => button().click())
  expect(queued.size).toBe(0)
  act(() => stale(0))
  expect(queued.size).toBe(0)
  expect(status()).toBe(m.idle)
})

function mountScoreSheet() {
  const sheet = createScoreSheet()
  const paint = vi.fn(sheet.paint)
  let ui: ReturnType<typeof useView>
  function Harness() {
    ui = useView(paint)
    return null
  }
  const app = createRoot(document.getElementById('root')!)
  act(() => app.render(createElement(Harness)))
  function answer(cards: { R1: string; R2?: string }) {
    const event = { kind: 'cards' as const, turn: 1, cards, stamp: { t1: 100, t3: 200 } }
    sheet.update(event)
    act(() => ui.update(event))
  }
  function start() {
    sheet.reset()
    act(() => ui.reset())
    sheet.update({ kind: 'sample', index: 0, t0: 50 })
    sheet.update({ kind: 'previous', turn: 1 })
  }
  start()
  return { sheet, paint, answer, start }
}

it('keeps the first paint when another card in the same turn commits one frame later', async () => {
  const f = mountScoreSheet()
  f.answer({ R1: 'Yes.' })
  await tick(16)
  f.answer({ R1: 'Yes.', R2: 'No.' })
  await tick(16)
  expect(f.paint).toHaveBeenCalledOnce()
  const first = f.sheet.rows[0]!.t4
  expect(first).toBeDefined()
  await tick(16)
  expect(f.paint).toHaveBeenCalledTimes(2)
  expect(f.sheet.rows[0]!.t4).toBe(first)
  expect(f.sheet.rows[0]!.t5).toBeGreaterThan(first!)
})

it('cancels the old second frame when the next run reuses the same turn', async () => {
  const f = mountScoreSheet()
  f.answer({ R1: 'Old.' })
  await tick(16)
  f.start()
  f.answer({ R1: 'New.' })
  await tick(16)
  expect(f.paint).not.toHaveBeenCalled()
  await tick(16)
  expect(f.paint).toHaveBeenCalledOnce()
  expect(f.sheet.rows[0]!.r1).toBe('New.')
})

it('marks a stopped response incomplete while retaining settled usage across tab changes', async () => {
  const f = await mount()
  await f.start()
  f.speak(0, 'settled')
  act(() => {
    f.accept({ type: 'input_audio_buffer.speech_started', item_id: 'b' })
    f.accept({ type: 'input_audio_buffer.speech_stopped', item_id: 'b' })
    f.accept({ type: 'response.created', response: { id: 'second' } })
    f.accept({ type: 'response.output_text.delta', response_id: 'second', delta: 'R1|Yes.\n' })
  })
  expect(card()).toBe('Yes.')
  act(() => button().click())
  const summary = document.querySelector('details')!.textContent
  expect(summary).toContain(m.incomplete)
  expect(summary).toContain(m.count + ' 1')
  expect(summary).not.toContain('US$')
  await f.leave()
  expect(document.querySelector('details')?.textContent).toBe(summary)
  expect(card()).toBeUndefined()
  await f.changeAccount()
  expect(document.querySelector('details')).toBeNull()
})

it('keeps the complete summary after a normal stop and clears it for a new lesson', async () => {
  const f = await mount()
  await f.start()
  f.speak(0, 'settled')
  act(() => button().click())
  await f.leave()
  expect(document.querySelector('details')?.textContent).toContain('US$')
  expect(document.querySelector('details')?.textContent).not.toContain(m.incomplete)
  await f.start()
  expect(document.querySelector('details')).toBeNull()
})

it.each(['target-first', 'auth-first'])('retains the re-login hint when Firebase expires during mint (%s)', async order => {
  const f = await mount()
  const pending = Promise.withResolvers<{ error: string }>()
  f.mint.mockReturnValueOnce(pending.promise)
  await f.start(false)
  expect(status()).toBe(m.starting)
  if (order === 'target-first') await f.leave()
  await f.changeAccount('login')
  if (order === 'auth-first') await f.leave()
  await act(async () => pending.resolve({ error: 'network' }))
  expect(status()).toBe(m.error)
  expect(document.querySelector('[role=alert]')?.textContent).toBe(m.login)
  expect(f.port.postMessage).not.toHaveBeenCalled()
  await f.changeAccount()
  expect(status()).toBe(m.idle)
  expect(document.querySelector('[role=alert]')?.textContent).not.toBe(m.login)
})

it.each(['stop', 'tab'])('marks usage incomplete between speech_stopped and response.created on %s', async how => {
  const f = await mount()
  await f.start()
  f.speak(0, 'paid')
  act(() => {
    f.accept({ type: 'input_audio_buffer.speech_started', item_id: 'next' })
    f.accept({ type: 'input_audio_buffer.speech_stopped', item_id: 'next' })
  })
  expect(status()).toBe(m.responding)
  if (how === 'stop') act(() => button().click())
  else await f.leave()
  const summary = document.querySelector('details')!.textContent
  expect(summary).toContain(m.incomplete)
  expect(summary).toContain(m.count + ' 1')
  expect(summary).not.toContain('US$')
})
