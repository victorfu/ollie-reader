import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { accountAction, authFailure, type AccountAction } from '../../englishBuddy/authClient'
import { m, explanation } from '../../i18n/messages/buddy'
import '../../style.css'

function Options() {
  const [account, setAccount] = useState('')
  const [busy, setBusy] = useState(true)
  const [configured, setConfigured] = useState(true)
  const [error, setError] = useState('')
  const revision = useRef(0)
  useEffect(() => {
    async function sync(changes?: Record<string, chrome.storage.StorageChange>) {
      if (changes && !changes.buddyAuthRevision) return
      const seq = ++revision.current
      try {
        const next = await accountAction('account')
        if (seq === revision.current) {
          setAccount(next)
          if (changes?.buddyAuthRevision && authFailure(changes.buddyAuthRevision) === 'persistence') setError('persistence')
          else if (next) setError('')
        }
      } catch (e) {
        if (seq !== revision.current) return
        if (e instanceof Error && e.message === 'config') setConfigured(false)
        else setError('network')
      }
    }
    chrome.storage.session.onChanged.addListener(sync)
    void sync().then(() => setBusy(false))
    return () => {
      revision.current++
      chrome.storage.session.onChanged.removeListener(sync)
    }
  }, [])
  async function act(op: AccountAction) {
    const seq = ++revision.current
    setBusy(true)
    setError('')
    try {
      const next = await accountAction(op)
      if (seq === revision.current) setAccount(next)
    } catch (e) {
      // The account revision changes on sign-out, before Chrome finishes
      // clearing its token cache. That notification cannot cancel this error.
      const code = e instanceof Error ? e.message : 'network'
      if (seq === revision.current || code === 'cache' || code === 'persistence') setError(code)
    } finally { setBusy(false) }
  }
  return <main>
    <h1>English Buddy</h1>
    <strong>{m.options}</strong>
    <p>{__SYNTHETIC__ ? m.syntheticPrivacy : m.privacy}</p>
    {configured ? <>
      <section>
        <article>{account || (busy ? m.wait : m.out)}</article>
        {account && <p>{m.signed}</p>}
        <button disabled={busy} onClick={() => act('login')}>{account ? m.renew : m.signIn}</button>
        {account && <button className="quiet" disabled={busy} onClick={() => act('logout')}>{m.signOut}</button>}
        {!account && error === 'cache' && <button className="quiet" disabled={busy} onClick={() => act('retryClear')}>{m.retryClear}</button>}
      </section>
      <p>{m.profile}</p>
    </> : <p>{m.config}</p>}
    {error && <p role="alert">{explanation(error)}</p>}
  </main>
}
createRoot(document.getElementById('root')!).render(<Options/>)
