import { afterEach, expect, it, vi } from 'vitest'
import type { Target } from '../src/englishBuddy/policy'

const { issue, initialize, account, notify } = vi.hoisted(() => ({
  issue: vi.fn(), initialize: vi.fn(), account: vi.fn(async () => 'signed in'), notify: vi.fn(),
}))
vi.mock('../src/englishBuddy/auth', () => ({
  notifyAuthChange: notify,
  authAdapter: (invalidate: () => Promise<void>) => {
    initialize()
    return { account, logout: invalidate, issue }
  },
}))

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

it('coordinates actual worker listeners across wakeups, rapid clicks, untrusted messages and tab changes', async () => {
  vi.stubGlobal('defineBackground', (fn: () => void) => ({ main: fn }))
  vi.stubGlobal('__SYNTHETIC__', false)
  let target: Target | undefined
  let offscreen = false
  const tab = { id: 14, windowId: 3, active: true, url: 'https://nativecamp.net/lesson' }
  const event = () => ({ addListener: vi.fn() })
  const open = vi.fn()
  const capture = vi.fn().mockResolvedValue('once')
  const create = vi.fn(() => { offscreen = true })
  const close = vi.fn(() => { offscreen = false })
  const panel = { contextType: 'panel', documentId: 'panel', windowId: -1 }
  const chrome = {
    windows: { WINDOW_ID_NONE: -1 },
    runtime: {
      id: 'extension', onMessage: event(), getURL: (f: string) => 'chrome-extension://extension/' + f,
      ContextType: { SIDE_PANEL: 'panel', OFFSCREEN_DOCUMENT: 'hidden' },
      getContexts: ({ contextTypes, documentIds, windowIds }: chrome.runtime.ContextFilter) => {
        const contexts = [panel]
        if (offscreen) contexts.push({ contextType: 'hidden', documentId: 'offscreen', windowId: -1 })
        return contexts.filter(c =>
          (!contextTypes || contextTypes.some(type => type === c.contextType)) &&
          (!documentIds || documentIds.includes(c.documentId)) &&
          (!windowIds || windowIds.includes(c.windowId)))
      },
    },
    action: { onClicked: event() },
    tabs: { get: () => tab, onActivated: event(), onUpdated: event(), onRemoved: event(), onDetached: event(), onReplaced: event() },
    permissions: { onRemoved: event() }, sidePanel: { open, onClosed: event() },
    offscreen: { Reason: {}, createDocument: create, closeDocument: close },
    tabCapture: { getMediaStreamId: capture },
    storage: { session: {
      get: () => ({ target }), set: (data: { target: Target }) => { target = data.target },
      remove: () => { target = undefined },
    } },
  }
  vi.stubGlobal('chrome', chrome)
  let drain = Promise.resolve()
  vi.stubGlobal('navigator', { locks: {
    request(_: string, fn: () => Promise<void>) { drain = drain.then(fn); return drain },
  } })
  const start = async () => {
    vi.resetModules()
    const entry = await import('../src/entrypoints/background')
    await entry.default.main()
  }
  const fire = (e: ReturnType<typeof event>, ...args: unknown[]) => e.addListener.mock.calls.at(-1)![0](...args)
  async function message(op: string, page: string, id = target?.id, sender = 'extension', windowId = 3) {
    const reply = vi.fn()
    fire(chrome.runtime.onMessage, { op, id, windowId }, { id: sender, documentId: 'panel', url: chrome.runtime.getURL(page) }, reply)
    await drain
    await new Promise(resolve => setImmediate(resolve))
    return reply.mock.calls[0]?.[0]
  }
  await start()
  fire(chrome.action.onClicked, tab)
  expect(open).toHaveBeenCalledWith({ windowId: 3 })
  fire(chrome.action.onClicked, tab)
  await drain
  const id = target!.id
  expect(await message('prepare', 'sidepanel.html', id, 'external')).toBeUndefined()
  expect(await message('capture', 'sidepanel.html')).toBeUndefined()
  expect(await message('prepare', 'sidepanel.html', id, 'extension', 4)).toBe(false)
  panel.documentId = 'other'
  expect(await message('prepare', 'sidepanel.html')).toBe(false)
  panel.documentId = 'panel'
  panel.contextType = 'tab'
  expect(await message('prepare', 'sidepanel.html')).toBe(false)
  panel.contextType = 'panel'
  panel.windowId = 4
  expect(await message('prepare', 'sidepanel.html')).toBe(false)
  panel.windowId = -1
  expect(create).not.toHaveBeenCalled()
  // Chromium reports WINDOW_ID_NONE even when the panel is open in window 3.
  expect(await message('prepare', 'sidepanel.html')).toBe(true)
  expect(await message('prepare', 'sidepanel.html')).toBe(false)
  expect(await message('retry', 'sidepanel.html')).toBe(false)
  expect(await message('mint', 'options.html')).toBeUndefined()
  expect(await message('mint', 'offscreen.html')).toBeUndefined()
  expect(await message('login', 'sidepanel.html')).toBeUndefined()
  expect(await message('mint', 'sidepanel.html', 'stale')).toEqual({ error: 'gesture' })
  expect(issue).not.toHaveBeenCalled()
  expect(await message('account', 'options.html')).toEqual({ account: 'signed in' })
  expect(await message('account', 'options.html')).toEqual({ account: 'signed in' })
  issue.mockResolvedValueOnce({ clientSecret: 'ek_test' })
  expect(await message('mint', 'sidepanel.html')).toEqual({ secret: { clientSecret: 'ek_test' } })
  expect(initialize).toHaveBeenCalledOnce()
  await start()
  fire(chrome.action.onClicked, tab)
  await drain
  expect(target!.id).toBe(id)
  expect(create).toHaveBeenCalledOnce()
  expect(await message('capture', 'offscreen.html', 'stale')).toBe(false)
  expect(await message('capture', 'offscreen.html')).toBe('once')
  expect(await message('capture', 'offscreen.html')).toBe(false)
  expect(capture).toHaveBeenCalledExactlyOnceWith({ targetTabId: 14 })
  fire(chrome.sidePanel.onClosed, { windowId: 2 })
  await drain
  expect(close).not.toHaveBeenCalled()
  fire(chrome.tabs.onUpdated, 14, { status: 'loading' })
  await drain
  expect(close).toHaveBeenCalledOnce()
  expect(target).toBeUndefined()
  expect(await message('capture', 'offscreen.html', id)).toBe(false)
  panel.windowId = tab.windowId
  // A panel crash may not deliver onClosed or the panel's own stop request.
  fire(chrome.action.onClicked, tab)
  await drain
  const lost = target!.id
  expect(await message('prepare', 'sidepanel.html')).toBe(true)
  expect(await message('capture', 'offscreen.html')).toBe('once')
  await start()
  expect(await message('stop', 'offscreen.html', lost, 'external')).toBeUndefined()
  expect(offscreen).toBe(true)
  expect(await message('stop', 'offscreen.html', lost)).toBe(true)
  expect(offscreen).toBe(false)
  expect(await message('retry', 'sidepanel.html')).toBe(true)
  expect(target!.id).not.toBe(lost)
  expect(await message('prepare', 'sidepanel.html')).toBe(true)
  expect(await message('stop', 'offscreen.html', lost)).toBe(false)
  expect(offscreen).toBe(true)
  expect(await message('capture', 'offscreen.html')).toBe('once')
  // A suspended worker can wake with a live offscreen connection but no
  // Firebase session. No options page or mint request should be necessary.
  account.mockResolvedValueOnce('')
  await start()
  await new Promise(resolve => setImmediate(resolve))
  await drain
  expect(offscreen).toBe(false)
  expect(target).toBeUndefined()
  expect(notify).toHaveBeenCalledExactlyOnceWith('login')
  fire(chrome.action.onClicked, tab)
  await drain
  expect(await message('prepare', 'sidepanel.html')).toBe(true)
  expect(await message('stop', 'offscreen.html')).toBe(true)
  fire(chrome.action.onClicked, tab)
  await drain
  expect(target!.pending).toBe(true)
  expect(await message('prepare', 'sidepanel.html')).toBe(true)
  // The panel can also disappear during mint, before it has opened a port.
  panel.documentId = 'replacement'
  const orphan = target!.id
  fire(chrome.action.onClicked, tab)
  await drain
  expect(target!.id).not.toBe(orphan)
  expect(offscreen).toBe(false)
  panel.documentId = 'panel'
  expect(await message('prepare', 'sidepanel.html')).toBe(true)
  const beforeRetry = target!.id
  const abandoned = Promise.withResolvers<void>()
  issue.mockReturnValueOnce(abandoned.promise)
  await message('mint', 'sidepanel.html')
  const oldSignal = issue.mock.calls.at(-1)![0]
  panel.documentId = 'replacement'
  expect(await message('retry', 'sidepanel.html')).toBe(true)
  expect(oldSignal.aborted).toBe(true)
  abandoned.resolve()
  expect(target!.id).not.toBe(beforeRetry)
  expect(await message('stop', 'offscreen.html', beforeRetry)).toBe(false)
  expect(offscreen).toBe(false)
  panel.documentId = 'panel'
  for (const action of ['close', 'switch', 'logout', 'removed', 'permission']) {
    fire(chrome.action.onClicked, tab)
    await drain
    expect(await message('prepare', 'sidepanel.html')).toBe(true)
    if (action === 'close') fire(chrome.sidePanel.onClosed, { windowId: 3 })
    if (action === 'switch') fire(chrome.tabs.onActivated, { tabId: 15, windowId: 3 })
    if (action === 'logout') {
      const pending = Promise.withResolvers<void>()
      issue.mockReturnValueOnce(pending.promise)
      await message('mint', 'sidepanel.html')
      const signal = issue.mock.calls.at(-1)![0]
      expect(signal.aborted).toBe(false)
      await message('logout', 'options.html')
      expect(signal.aborted).toBe(true)
      pending.resolve()
    }
    if (action === 'removed') fire(chrome.tabs.onRemoved, 14)
    if (action === 'permission') fire(chrome.permissions.onRemoved)
    await drain
    expect(target).toBeUndefined()
    expect(offscreen).toBe(false)
  }

  // The synthetic build only runs on the local API version page and never captures a tab.
  vi.stubGlobal('__SYNTHETIC__', true)
  vi.stubGlobal('__API__', 'http://127.0.0.1:3000')
  await start()
  capture.mockClear()
  for (const url of [tab.url, 'http://127.0.0.1:3000/', 'http://127.0.0.1:3000/api/version']) {
    tab.url = url
    fire(chrome.action.onClicked, tab)
    await drain
    const allowed = url.endsWith('/api/version')
    expect(target!.allowed).toBe(allowed)
    expect(await message('prepare', 'sidepanel.html')).toBe(allowed)
    expect(await message('capture', 'offscreen.html')).toBe(allowed ? 'synthetic' : false)
    fire(chrome.sidePanel.onClosed, { windowId: 3 })
    await drain
  }
  expect(capture).not.toHaveBeenCalled()
})
