import { allowedPage, internal, stopFor, type Target } from '../englishBuddy/policy'
import { authAdapter, notifyAuthChange } from '../englishBuddy/auth'
import type { AccountAction, AccountReply, IssueReply } from '../englishBuddy/authClient'

export default defineBackground(() => {
  const test = __SYNTHETIC__ ? __API__ + '/api/version' : undefined
  const locked = <T>(fn: () => Promise<T>) => navigator.locks.request('buddy-session', fn)
  let owner: ReturnType<typeof authAdapter>
  function auth() {
    return owner ??= authAdapter(() => cancelIf(() => true))
  }
  let issuing: AbortController | undefined
  async function read(): Promise<Target | undefined> {
    return (await chrome.storage.session.get('target')).target as Target | undefined
  }
  async function exists() {
    return (await chrome.runtime.getContexts({ contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT] })).length > 0
  }
  async function hasPanel(win: number, documentId?: string) {
    if (!documentId) return false
    // Chromium can report WINDOW_ID_NONE for a side panel. Preparation also
    // checks the window obtained by the panel via windows.getCurrent().
    const panels = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.SIDE_PANEL],
      documentIds: [documentId],
      windowIds: [win, chrome.windows.WINDOW_ID_NONE],
    })
    return panels.length > 0
  }
  function abortIssue() {
    issuing?.abort()
    issuing = undefined
  }
  async function clear() {
    abortIssue()
    await chrome.storage.session.remove('target')
    if (await exists()) await chrome.offscreen.closeDocument()
  }
  function cancelIf(matches: (target: Target) => boolean) {
    return locked(async () => {
      const target = await read()
      if (target && matches(target)) await clear()
    })
  }
  // Offscreen capture can outlive this worker. Check the restored account
  // on wake without blocking message registration or stopping a newer run.
  async function reconcileLesson() {
    const saved = await read()
    if (!saved?.claimed || !saved.panelDocumentId) return
    let reason: 'login' | 'persistence' = 'login'
    try {
      if (await auth()?.account()) return
    } catch {
      reason = 'persistence'
    }
    await locked(async () => {
      const active = await read()
      if (active?.id !== saved.id || !active.claimed || !active.panelDocumentId) return
      await clear()
      await notifyAuthChange(reason)
    })
  }
  void reconcileLesson()
  chrome.action.onClicked.addListener(tab => {
    if (tab.id == null || tab.incognito) return
    const win = tab.windowId
    const opened = chrome.sidePanel.open({ windowId: win })
    const tabId = tab.id
    void locked(async () => {
      await opened
      const old = await read()
      // During mint the offscreen document exists but the port isn't open yet.
      // A reloaded panel must be able to replace that orphaned session.
      if (old?.tab === tabId && (old.pending || (await exists() && await hasPanel(old.win, old.panelDocumentId)))) return
      if (old) await clear()
      const target: Target = { id: crypto.randomUUID(), tab: tabId, win, pending: true, allowed: allowedPage(tab.url, test) }
      await chrome.storage.session.set({ target })
    }).catch(() => chrome.action.setTitle({ title: 'English Buddy · Retry' }))
  })
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    void cancelIf(t => stopFor(t, { kind: 'active', tab: tabId, win: windowId }))
  })
  const navigate = (tab: number) => { void cancelIf(t => stopFor(t, { kind: 'navigate', tab })) }
  chrome.tabs.onUpdated.addListener((tab, change) => {
    if (change.status === 'loading' || change.url !== undefined) navigate(tab)
  })
  chrome.tabs.onRemoved.addListener(navigate)
  chrome.tabs.onDetached.addListener(navigate)
  chrome.tabs.onReplaced.addListener((_, old) => navigate(old))
  chrome.sidePanel.onClosed.addListener(({ windowId }) => {
    void cancelIf(t => stopFor(t, { kind: 'close', win: windowId }))
  })
  chrome.permissions.onRemoved.addListener(() => { void cancelIf(() => true) })

  async function request(op: string, id: string, documentId?: string, panelWindowId?: number) {
    const target = await read()
    if (!target || target.id !== id) return false
    if (op === 'stop') {
      abortIssue()
      await chrome.storage.session.set({ target: { ...target, pending: false, panelDocumentId: undefined } })
      if (await exists()) await chrome.offscreen.closeDocument()
      return true
    }
    if (!target.allowed) return false
    const tab = await chrome.tabs.get(target.tab)
    if (!tab.active || tab.windowId !== target.win || tab.pendingUrl || !allowedPage(tab.url, test)) return false
    if (op === 'retry' && !target.pending) {
      if (await exists()) {
        if (await hasPanel(target.win, target.panelDocumentId)) return false
        await chrome.offscreen.closeDocument()
      }
      abortIssue()
      await chrome.storage.session.set({ target: { ...target, pending: true, claimed: false, panelDocumentId: undefined, id: crypto.randomUUID() } })
      return true
    }
    if (op === 'prepare') {
      if (!target.pending || panelWindowId !== target.win || !await hasPanel(target.win, documentId)) return false
      await chrome.storage.session.set({ target: { ...target, pending: false, panelDocumentId: documentId } })
      if (!await exists()) await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: [chrome.offscreen.Reason.USER_MEDIA, chrome.offscreen.Reason.WEB_RTC],
        justification: __SYNTHETIC__ ? 'Play built-in synthetic questions and send them over WebRTC.' :
          'Play selected tab audio locally once and send it via WebRTC for text suggestions.',
      })
      return true
    }
    if (op === 'capture' && target.panelDocumentId && !target.pending && !target.claimed) {
      await chrome.storage.session.set({ target: { ...target, claimed: true } })
      if (__SYNTHETIC__) return 'synthetic'
      return chrome.tabCapture.getMediaStreamId({ targetTabId: target.tab })
    }
    return false
  }

  async function account(op: AccountAction): Promise<AccountReply> {
    const session = auth()
    if (!session) return { error: 'config' }
    if (op !== 'account') await session[op]()
    return { account: await session.account() }
  }

  async function issue(id: string, documentId?: string): Promise<IssueReply> {
    // Release the session lock before waiting on Firebase or the API so
    // navigation, logout and Stop can always cancel the request.
    const controller = await locked(async () => {
      const target = await read()
      if (!target?.allowed || target.id !== id || target.pending || target.claimed ||
          !documentId || target.panelDocumentId !== documentId || issuing || !await hasPanel(target.win, documentId)) return
      issuing = new AbortController()
      return issuing
    })
    if (!controller) return { error: 'gesture' }
    try {
      const session = auth()
      if (!session) return { error: 'config' }
      const secret = await session.issue(controller.signal)
      controller.signal.throwIfAborted()
      return { secret }
    } finally {
      if (issuing === controller) issuing = undefined
    }
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    const fail = (e: unknown) => {
      const code = e instanceof Error ? e.message : ''
      reply({ error: ['login', 'denied', 'limit', 'disabled', 'expired', 'model', 'config', 'restricted', 'cancelled', 'cache', 'persistence'].includes(code)
        ? code : 'network' })
    }
    if (internal(sender, 'options.html') && ['account', 'login', 'logout', 'retryClear'].includes(msg?.op)) {
      void account(msg.op).then(reply, fail)
      return true
    }
    if (internal(sender, 'sidepanel.html') && msg?.op === 'mint' && typeof msg.id === 'string') {
      void issue(msg.id, sender.documentId).then(reply, fail)
      return true
    }
    if (typeof msg?.id !== 'string' || !(
      (internal(sender, 'sidepanel.html') && ['stop', 'prepare', 'retry'].includes(msg.op)) ||
      (internal(sender, 'offscreen.html') && ['capture', 'stop'].includes(msg.op))
    )) return
    void locked(() => request(msg.op, msg.id, sender.documentId, msg.windowId)).then(reply, () => reply(false))
    return true
  })
})
