export type Target = {
  id: string
  tab: number
  win: number
  pending: boolean
  claimed?: boolean
  allowed: boolean
  panelDocumentId?: string
}

export function allowedPage(raw: string | undefined, testUrl?: string) {
  if (!raw) return false
  try {
    const url = new URL(raw)
    if (testUrl) return url.href === testUrl
    return url.protocol === 'https:' && !url.port && !url.username && !url.password &&
      (url.hostname === 'nativecamp.net' || url.hostname.endsWith('.nativecamp.net'))
  } catch { return false }
}

export function internal(sender: chrome.runtime.MessageSender | undefined, page: string) {
  return !!sender && sender.id === chrome.runtime.id &&
    sender.url === chrome.runtime.getURL(page) && !sender.tab?.incognito
}

export function stopFor(target: Target, event:
  | { kind: 'active'; tab: number; win: number }
  | { kind: 'close'; win: number }
  | { kind: 'navigate'; tab: number }
) {
  if (event.kind === 'navigate') return target.tab === event.tab
  return target.win === event.win && (event.kind === 'close' || target.tab !== event.tab)
}
