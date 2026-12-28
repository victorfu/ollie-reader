import { deleteApp, initializeApp } from 'firebase/app'
import {
  GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth, inMemoryPersistence,
  onIdTokenChanged, signInWithCredential, signOut, updateCurrentUser, type Auth, type UserCredential,
} from 'firebase/auth/web-extension'

export function initializeBuddyAuth(config: typeof __FIREBASE__) {
  return initializeAuth(initializeApp(config, 'english-buddy-v1'), { persistence: indexedDBLocalPersistence })
}

// Web Locks serialize changes across extension pages. The session key holds
// only a random operation ID, never a credential or user identifier.
const intentKey = 'buddyAuthIntent'
function locked(work: () => Promise<void>) {
  return navigator.locks.request('buddy-auth', work)
}
async function current(id: string) {
  return (await chrome.storage.session.get(intentKey))[intentKey] === id
}

export function authSession(auth: Auth, provider: {
  authorize(): Promise<(exchange: Auth) => Promise<UserCredential>>
  invalidate(): Promise<unknown>
  clear(): Promise<void>
}) {
  const ready = auth.authStateReady()
  function watch(fn: (uid?: string, email?: string | null) => void) {
    return onIdTokenChanged(auth, user => fn(user?.uid, user?.email))
  }
  async function login() {
    const id = crypto.randomUUID()
    // Queue the intent first, but call Identity in the original user gesture.
    const [, exchange] = await Promise.all([
      locked(() => chrome.storage.session.set({ [intentKey]: id })),
      provider.authorize(),
      ready,
    ])
    if (!await current(id)) return
    // signInWithCredential writes before resolving. Isolate that write so a
    // later logout can finish without waiting for the remote exchange.
    const app = initializeApp(auth.app.options, 'buddy-exchange-' + id)
    try {
      const { user } = await exchange(initializeAuth(app, { persistence: inMemoryPersistence }))
      if (!await current(id)) return
      await provider.invalidate()
      await locked(async () => {
        if (!await current(id)) return
        await updateCurrentUser(auth, user)
        await chrome.storage.session.remove(intentKey)
      })
    } finally {
      await deleteApp(app)
    }
  }
  async function logout() {
    await locked(async () => {
      try {
        await chrome.storage.session.remove(intentKey)
        await provider.invalidate()
      } finally {
        try { await ready; await signOut(auth) }
        finally { await provider.clear() }
      }
    })
  }
  return { ready, watch, login, logout, current: () => auth.currentUser }
}

export function authAdapter() {
  const config = __FIREBASE__
  if (!config.apiKey || !config.appId || !config.projectId || !chrome.runtime.getManifest().oauth2?.client_id) return
  return authSession(initializeBuddyAuth(config), {
    invalidate: () => chrome.runtime.sendMessage({ op: 'invalidate' }),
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
