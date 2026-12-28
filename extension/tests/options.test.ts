// @vitest-environment jsdom
import { act } from 'react'
import type { Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

let root: Root
vi.mock('react-dom/client', async importOriginal => {
  const { createRoot } = await importOriginal<typeof import('react-dom/client')>()
  return { createRoot: (element: HTMLElement) => (root = createRoot(element)) }
})
vi.mock('../src/englishBuddy/auth', () => ({ authAdapter: () => undefined }))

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
