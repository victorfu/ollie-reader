import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import { authFailure, requestSecret } from '../../englishBuddy/authClient'
import { Lesson } from '../../englishBuddy/lesson'
import { Panel, useView } from '../../englishBuddy/Panel'
import type { Target } from '../../englishBuddy/policy'
import { m } from '../../i18n/messages/buddy'
import { createScoreSheet } from '../../../fixtures/metrics'

async function worker(op: string, id: string): Promise<boolean> {
  const windowId = op === 'prepare' ? (await chrome.windows.getCurrent()).id : undefined
  return chrome.runtime.sendMessage({ op, id, windowId })
}

function SidePanel() {
  const [sheet] = useState(() => __SYNTHETIC__ ? createScoreSheet() : undefined)
  const ui = useView(sheet?.paint)
  const [target, choose] = useState<Target>()
  const lesson = useRef<Lesson>(undefined)
  const retryTarget = useRef<string>(undefined)
  const [retrying, setRetrying] = useState(false)
  function clearRetry() {
    retryTarget.current = undefined
    setRetrying(false)
  }
  useEffect(() => {
    const session = new Lesson({
      worker, mint: requestSecret,
      open: id => chrome.runtime.connect({ name: 'buddy:' + id }),
      state(phase, reason) {
        if (phase === 'stopping') sheet?.stop()
        ui.state(phase, reason)
      },
      reset() {
        clearRetry()
        ui.reset()
        sheet?.reset()
      },
      update(e) {
        ui.update(e)
        sheet?.update(e)
      },
    })
    lesson.current = session
    let disposed = false
    let revision = 0
    let authError: string | undefined
    async function sync(changes?: Record<string, chrome.storage.StorageChange>) {
      if (disposed) return
      if (changes?.buddyAuthRevision) {
        authError = authFailure(changes.buddyAuthRevision)
        session.invalidate()
      }
      if (changes && !changes.target && !changes.buddyAuthRevision) return
      const seq = ++revision
      const win = await chrome.windows.getCurrent()
      const data = await chrome.storage.session.get('target')
      if (disposed || seq !== revision) return
      const t = data.target as Target | undefined
      if (authError || !t || t.win !== win.id) {
        clearRetry()
        choose(undefined)
        session.stop()
        ui.state(authError ? 'error' : 'idle', authError)
        return
      }
      if (retryTarget.current && retryTarget.current !== t.id) clearRetry()
      choose(t)
      if (__SYNTHETIC__ && !__ARMED__) return ui.state('error', 'disabled')
      if (t.pending) void session.start(t)
    }
    function close() { disposed = true; retryTarget.current = undefined; session.stop() }
    chrome.storage.session.onChanged.addListener(sync)
    window.addEventListener('pagehide', close)
    void sync()
    return () => {
      close()
      window.removeEventListener('pagehide', close)
      chrome.storage.session.onChanged.removeListener(sync)
    }
  }, [])
  async function retry() {
    if (!target || retryTarget.current || (__SYNTHETIC__ && !__ARMED__)) return
    // Lock immediately, including the gap before React disables the button.
    // A successful retry hands off to sync() with a new target ID.
    retryTarget.current = target.id
    setRetrying(true)
    const accepted = await worker('retry', target.id).catch(() => false)
    if (accepted || retryTarget.current !== target.id) return
    clearRetry()
    ui.state('error', 'gesture')
  }
  function download() {
    if (!sheet) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([sheet.exportCsv(__FULL__)], { type: 'text/csv' }))
    link.download = 'buddy-vad-' + __VAD__ + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return <>
    <Panel view={ui.view} stop={() => lesson.current?.stop()}
      retry={target?.allowed && (!__SYNTHETIC__ || __ARMED__) ? retry : undefined}
      retrying={retrying}
      options={() => chrome.runtime.openOptionsPage()}/>
    {__SYNTHETIC__ && !!sheet?.rows.length && <button onClick={download}>{m.export}</button>}
  </>
}
createRoot(document.getElementById('root')!).render(<SidePanel/>)
