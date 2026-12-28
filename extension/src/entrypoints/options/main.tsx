import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { authAdapter } from '../../englishBuddy/auth'
import { m, explanation } from '../../i18n/messages/buddy'
import '../../style.css'

const auth = __DEMO__ ? undefined : authAdapter()
function Options() {
  const [account, setAccount] = useState('')
  const [busy, setBusy] = useState(!!auth)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!auth) return
    const unwatch = auth.watch((uid, email) => setAccount(uid ? email || uid : ''))
    void auth.ready.then(() => setBusy(false), () => setError(m.config))
    return unwatch
  }, [])
  async function act(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try { await action() }
    catch (e) { setError(explanation(e instanceof Error ? e.message : 'network')) }
    finally { setBusy(false) }
  }
  return <main>
    <h1>English Buddy</h1>
    <strong>{m.options}</strong>
    <p>{__DEMO__ ? m.demoPrivacy : __SYNTHETIC__ ? m.syntheticPrivacy : m.privacy}</p>
    {auth ? <>
      <section>
        <article>{account || (busy ? m.wait : m.out)}</article>
        {account && <p>{m.signed}</p>}
        <button disabled={busy} onClick={() => act(auth.login)}>{account ? m.renew : m.signIn}</button>
        {account && <button className="quiet" disabled={busy} onClick={() => act(auth.logout)}>{m.signOut}</button>}
      </section>
      <p>{m.profile}</p>
    </> : <p>{__DEMO__ ? m.demo : m.config}</p>}
    {error && <p role="alert">{error}</p>}
  </main>
}
createRoot(document.getElementById('root')!).render(<Options/>)
