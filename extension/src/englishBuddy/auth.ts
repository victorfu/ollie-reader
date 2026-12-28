import { deleteApp, initializeApp } from 'firebase/app'
import {
  GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth, inMemoryPersistence,
  onAuthStateChanged, setPersistence, signInWithCredential, signOut, updateCurrentUser, type Auth, type User, type UserCredential,
} from 'firebase/auth/web-extension'
import { mint } from './api'
import { verifyCommittedAccount } from './committedAccount'

// Only the background worker owns persistent Auth. In particular, opening a
// panel or an options page must not start another SDK lookup against IndexedDB.
export function initializeBuddyAuth(config: typeof __FIREBASE__) {
  return initializeAuth(initializeApp(config, 'english-buddy-v1'), { persistence: indexedDBLocalPersistence })
}

export function notifyAuthChange(reason?: 'login' | 'persistence') {
  return chrome.storage.session.set({ buddyAuthRevision: { id: crypto.randomUUID(), reason } })
}

export function authSession(auth: Auth, provider: {
  authorize(): Promise<(exchange: Auth) => Promise<UserCredential>>
  invalidate(): Promise<unknown>
  clear(): Promise<void>
}) {
  let intent = 0
  let changing = false
  let writing = false
  let persistenceFailed = false
  // A worker may be terminated during a write, or even the fallback
  // sign-out may fail. Store only a boolean, never an account or token.
  const pendingKey = 'buddyAuthWritePending'
  const ready = Promise.all([auth.authStateReady(), chrome.storage.local.get(pendingKey)])
    .then(([, data]) => { persistenceFailed = data[pendingKey] === true })

  // Even getIdToken(false) can refresh and write to persistence. Serialize
  // those writes with sign-out and account replacement, never with API fetch.
  async function locked<T>(work: () => Promise<T>): Promise<T> {
    return navigator.locks.request('buddy-auth', work)
  }

  // Firebase replaces currentUser before committing IndexedDB. On failure
  // never expose that transient identity, even if the cleanup also fails.
  async function writeAccount(user: User | null) {
    writing = true
    try {
      await chrome.storage.local.set({ [pendingKey]: true })
      // Initialization can silently fall back to memory. Re-select IndexedDB
      // so a successful account write or removal must reach the durable store.
      await setPersistence(auth, indexedDBLocalPersistence)
      if (user) await updateCurrentUser(auth, user)
      else await signOut(auth)
      await verifyCommittedAccount(auth, user)
      await chrome.storage.local.remove(pendingKey)
      persistenceFailed = false
    } catch {
      persistenceFailed = true
      await signOut(auth).catch(() => {})
      await notifyAuthChange('persistence')
      throw Error('persistence')
    } finally {
      writing = false
    }
    await notifyAuthChange()
  }

  async function login() {
    const id = ++intent
    changing = true
    try {
      const [exchange] = await Promise.all([provider.authorize(), ready])
      if (id !== intent) return
      // The remote exchange may outlive a logout. It must only write to memory.
      const app = initializeApp(auth.app.options, 'buddy-exchange-' + crypto.randomUUID())
      try {
        const { user } = await exchange(initializeAuth(app, { persistence: inMemoryPersistence }))
        if (id !== intent) return
        await provider.invalidate()
        await locked(async () => {
          if (id === intent) await writeAccount(user)
        })
      } finally { await deleteApp(app) }
    } finally {
      if (id === intent) changing = false
    }
  }

  async function clearCache() {
    try { await provider.clear() }
    catch { throw Error('cache') }
  }

  async function logout() {
    const id = ++intent
    changing = true
    // Cancel capture immediately and reserve the next SDK write before a
    // subsequent login can publish. A failed cleanup must not skip sign-out.
    const shutdown = provider.invalidate().catch(() => false)
    try {
      await locked(async () => {
        await shutdown
        await ready
        try { await writeAccount(null) }
        catch (error) {
          await clearCache().catch(() => {})
          throw error
        }
        await clearCache()
      })
    } finally {
      if (id === intent) changing = false
    }
  }

  async function issue(signal: AbortSignal) {
    const version = intent
    await ready
    signal.throwIfAborted()
    const user = auth.currentUser
    const current = () => !changing && !persistenceFailed && version === intent && auth.currentUser === user
    if (!user || !current()) throw Error('login')
    return mint({
      uid: user.uid,
      getIdToken: refresh => locked(async () => {
        signal.throwIfAborted()
        if (!current()) throw Error('login')
        return user.getIdToken(refresh)
      }),
    }, current, signal)
  }

  async function account() {
    await ready
    return locked(async () => persistenceFailed ? '' : auth.currentUser?.email || auth.currentUser?.uid || '')
  }

  async function retryClear() {
    await ready
    await locked(async () => {
      if (!changing && !auth.currentUser) await clearCache()
    })
  }

  // The worker checks the initial identity against any surviving lesson.
  // Explicit writes publish their own notification after the commit.
  let initial = true
  onAuthStateChanged(auth, user => {
    if (initial) { initial = false; return }
    if (writing) return
    void notifyAuthChange(user ? undefined : 'login')
    void provider.invalidate()
  })
  return { account, login, logout, retryClear, issue }
}

export function authAdapter(invalidate: () => Promise<unknown>) {
  const config = __FIREBASE__
  if (!config.apiKey || !config.appId || !config.projectId || !chrome.runtime.getManifest().oauth2?.client_id) return
  return authSession(initializeBuddyAuth(config), {
    invalidate,
    clear: () => chrome.identity.clearAllCachedAuthTokens(),
    async authorize() {
      let result: chrome.identity.GetAuthTokenResult
      try {
        result = await chrome.identity.getAuthToken({ interactive: true })
      } catch (e) {
        if (/supervis|child|restrict|policy|blocked/i.test(String(e))) throw Error('restricted')
        if (/cancel|denied|approve/i.test(String(e))) throw Error('cancelled')
        throw Error('config')
      }
      const { token } = result
      if (!token) throw Error('cancelled')
      return async exchange => {
        try {
          return await signInWithCredential(exchange, GoogleAuthProvider.credential(null, token))
        } catch (e) {
          if (/invalid-credential|invalid-oauth-access-token/.test(String(e))) {
            await chrome.identity.removeCachedAuthToken({ token })
            throw Error('config')
          }
          throw Error('network')
        }
      }
    },
  })
}
