// @vitest-environment jsdom
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

let root: Root
vi.mock('react-dom/client', async importOriginal => {
  const { createRoot } = await importOriginal<typeof import('react-dom/client')>()
  return { createRoot: (element: HTMLElement) => (root = createRoot(element)) }
})

afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

for (const locale of ['zh-TW', 'en-US']) {
  it.each(['classroom', 'synthetic'])('explains the actual audio source and costs for %s in ' + locale, async mode => {
    const zh = locale === 'zh-TW'
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(locale)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('chrome', {
      storage: { session: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } },
      runtime: { sendMessage: async () => ({ error: 'config' }) },
    })
    vi.stubGlobal('__SYNTHETIC__', mode === 'synthetic')
    document.body.innerHTML = '<div id="root"></div>'
    await act(async () => { await import('../src/entrypoints/options/main') })
    const notice = document.querySelector('main > p')!.textContent
    if (mode === 'classroom') {
      expect(notice).toMatch(zh ? /分頁聲音/ : /tab audio/i)
      expect(notice).toContain('ZDR')
    } else {
      expect(notice).toMatch(zh ? /合成/ : /synthetic/i)
      expect(notice).toMatch(zh ? /不擷取分頁/ : /not capture tab/i)
    }
    expect(notice).toContain('OpenAI')
    expect(notice).toMatch(zh ? /API 費用/ : /API charges/i)
  })
}

it('ignores a late account response after another page signs out', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('__SYNTHETIC__', false)
  const login = Promise.withResolvers<{ account: string }>()
  const sendMessage = vi.fn().mockResolvedValueOnce({ account: 'old' })
    .mockReturnValueOnce(login.promise).mockResolvedValue({ account: '' })
  const onChanged = { addListener: vi.fn(), removeListener: vi.fn() }
  vi.stubGlobal('chrome', { storage: { session: { onChanged } }, runtime: { sendMessage } })
  document.body.innerHTML = '<div id="root"></div>'
  await act(async () => { await import('../src/entrypoints/options/main') })
  expect(document.querySelector('article')!.textContent).toBe('old')
  act(() => document.querySelector('button')!.click())
  expect(sendMessage).toHaveBeenLastCalledWith({ op: 'login' })
  await act(async () => { await onChanged.addListener.mock.calls[0]![0]({ buddyAuthRevision: {} }) })
  await act(async () => login.resolve({ account: 'old' }))
  expect(document.querySelectorAll('button')).toHaveLength(1)
  expect(document.querySelector('article')!.textContent).not.toBe('old')
})

it('keeps the Google cleanup error across the sign-out notification and retries only cleanup', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('__SYNTHETIC__', false)
  const cleanup = Promise.withResolvers<{ error: string }>()
  const sendMessage = vi.fn().mockResolvedValueOnce({ account: 'parent' })
    .mockReturnValueOnce(cleanup.promise).mockResolvedValue({ account: '' })
  const onChanged = { addListener: vi.fn(), removeListener: vi.fn() }
  vi.stubGlobal('chrome', { storage: { session: { onChanged } }, runtime: { sendMessage } })
  document.body.innerHTML = '<div id="root"></div>'
  await act(async () => { await import('../src/entrypoints/options/main') })
  act(() => document.querySelector<HTMLButtonElement>('button.quiet')!.click())
  expect(sendMessage).toHaveBeenLastCalledWith({ op: 'logout' })
  await act(async () => { await onChanged.addListener.mock.calls[0]![0]({ buddyAuthRevision: {} }) })
  await act(async () => cleanup.resolve({ error: 'cache' }))
  const { m } = await import('../src/i18n/messages/buddy')
  expect(document.querySelector('article')!.textContent).toBe(m.out)
  expect(document.querySelector('[role=alert]')?.textContent).toBe(m.cache)
  const retry = document.querySelector<HTMLButtonElement>('button.quiet')!
  expect(retry.textContent).toBe(m.retryClear)
  await act(async () => retry.click())
  expect(sendMessage).toHaveBeenLastCalledWith({ op: 'retryClear' })
  expect(document.querySelector('[role=alert]')).toBeNull()
})
