import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mint, valid } from '../src/englishBuddy/api'
import { authAdapter } from '../src/englishBuddy/auth'

const mock = vi.hoisted(() => ({
  publish: vi.fn(), deleteApp: vi.fn(),
  signIn: vi.fn(), signOut: vi.fn(), credential: vi.fn(), getAuthToken: vi.fn(), clearAllCachedAuthTokens: vi.fn(),
  removeCachedAuthToken: vi.fn(), invalidate: vi.fn(), getManifest: vi.fn(), initialize: vi.fn(),
}))
vi.mock('firebase/app', () => ({ initializeApp: vi.fn(), deleteApp: mock.deleteApp }))
vi.mock('../src/englishBuddy/committedAccount', () => ({ verifyCommittedAccount: vi.fn() }))
vi.mock('firebase/auth/web-extension', () => ({
  GoogleAuthProvider: { credential: mock.credential }, indexedDBLocalPersistence: 'indexed', inMemoryPersistence: 'memory', updateCurrentUser: mock.publish,
  initializeAuth: mock.initialize, onAuthStateChanged: vi.fn(), setPersistence: vi.fn(),
  signInWithCredential: mock.signIn, signOut: mock.signOut,
}))
const api = vi.fn()
const secret = { clientSecret: 'ek_test', model: 'mini', expiresAt: Math.floor(Date.now() / 1000) + 60 }
const user = { uid: 'a', getIdToken: vi.fn() }
const send = (current = () => true) => mint(user, current, new AbortController().signal)
beforeEach(() => {
  vi.stubGlobal('__API__', 'https://api.example.org')
  vi.stubGlobal('__FIREBASE__', { appId: 'app', projectId: 'project', apiKey: 'public' })
  const session = { set: vi.fn() }
  const local = { get: async () => ({}), set: vi.fn(), remove: vi.fn() }
  vi.stubGlobal('chrome', { runtime: mock, identity: mock, storage: { session, local } })
  mock.signIn.mockResolvedValue({ user: { uid: 'A' } })
  mock.invalidate.mockResolvedValue(true)
  mock.initialize.mockReturnValue({ app: { options: {} }, authStateReady: () => Promise.resolve() })
  mock.getManifest.mockReturnValue({ oauth2: { client_id: 'configured' } })
  mock.getAuthToken.mockResolvedValue({ token: 'google' })
  mock.credential.mockReturnValue('credential')
  user.getIdToken.mockResolvedValue('firebase')
  vi.stubGlobal('fetch', api)
})
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals() })

it('exchanges Google only on explicit login, uses indexed DB, stops before sign-out and clears cache', async () => {
  const auth = authAdapter(mock.invalidate)!
  expect(mock.initialize.mock.calls[0]![1]).toEqual({ persistence: 'indexed' })
  expect(mock.getAuthToken).not.toHaveBeenCalled()
  await auth.login()
  expect(mock.getAuthToken).toHaveBeenCalledWith({ interactive: true })
  expect(mock.credential).toHaveBeenCalledWith(null, 'google')
  expect(mock.signIn).toHaveBeenCalledWith(expect.anything(), 'credential')
  expect(mock.publish).toHaveBeenCalledExactlyOnceWith(expect.anything(), { uid: 'A' })
  await auth.logout()
  expect(mock.invalidate).toHaveBeenCalledBefore(mock.signOut)
  expect(mock.signOut).toHaveBeenCalledOnce()
  expect(mock.clearAllCachedAuthTokens).toHaveBeenCalledOnce()
  authAdapter(mock.invalidate)
  expect(mock.getAuthToken).toHaveBeenCalledOnce()
})
it.each([['cancelled','cancelled'], ['supervised account','restricted'], ['invalid client','config']])('maps %s', async (msg, reason) => {
  mock.getAuthToken.mockRejectedValue(Error(msg))
  await expect(authAdapter(mock.invalidate)!.login()).rejects.toThrow(reason)
  expect(mock.signIn).not.toHaveBeenCalled()
})
it('rejects missing OAuth setup, missing token and removes invalid cached token once', async () => {
  mock.getManifest.mockReturnValueOnce({})
  expect(authAdapter(mock.invalidate)).toBeUndefined()
  mock.getAuthToken.mockResolvedValueOnce({})
  await expect(authAdapter(mock.invalidate)!.login()).rejects.toThrow('cancelled')
  mock.signIn.mockRejectedValue(Error('auth/invalid-credential'))
  await expect(authAdapter(mock.invalidate)!.login()).rejects.toThrow('config')
  expect(mock.removeCachedAuthToken).toHaveBeenCalledExactlyOnceWith({ token: 'google' })
})
it('uses Firebase only with a locked destination and refreshes once on 401', async () => {
  user.getIdToken.mockResolvedValueOnce('firebase').mockResolvedValueOnce('refreshed')
  api.mockResolvedValueOnce(new Response(null, { status: 401 })).mockResolvedValueOnce(Response.json(secret))
  expect(await send()).toEqual(secret)
  expect(user.getIdToken.mock.calls).toEqual([[false], [true]])
  expect(api.mock.calls[1]![1].headers.Authorization).toBe('Bearer refreshed')
  expect(api).toHaveBeenCalledWith('https://api.example.org/api/openai/english-buddy-session', expect.objectContaining({
    credentials: 'omit', redirect: 'error', body: '{"version":1}', headers: expect.objectContaining({ Authorization: 'Bearer firebase' }),
  }))
  expect(mock.getAuthToken).not.toHaveBeenCalled()
})
it.each([401, 403, 429, 502, 503, 500])('bounds retries for %i', async status => {
  api.mockImplementation(() => new Response(null, { status }))
  await expect(send()).rejects.toThrow()
  expect(api).toHaveBeenCalledTimes(status === 401 ? 2 : 1)
  if (status === 403) expect(user.getIdToken.mock.calls).toEqual([[false]])
})
it('drops stale accounts before fetch and validates expiration after fetch', async () => {
  await expect(send(vi.fn().mockReturnValueOnce(true).mockReturnValue(false))).rejects.toThrow('login')
  expect(api).not.toHaveBeenCalled()
  api.mockResolvedValueOnce(Response.json({ ...secret, expiresAt: 1 }))
  await expect(send()).rejects.toThrow('expired')
  expect(valid({ ...secret, clientSecret: 'sk_wrong' })).toBe(false)
  api.mockRejectedValueOnce(Error('offline'))
  await expect(send()).rejects.toThrow('offline')
})

it.each(['google', 'firebase'])('a later logout in another options page supersedes a pending %s sign-in', async stage => {
  let persisted: string | undefined = 'existing'
  const started = Promise.withResolvers<void>()
  const gate = Promise.withResolvers<void>()
  mock.initialize.mockImplementation((_, options) => ({ app: { options: {} }, persistence: options.persistence, authStateReady: async () => {} }))
  mock.publish.mockImplementation((_, user) => { persisted = user.uid })
  mock.signOut.mockImplementation(() => { persisted = undefined })
  if (stage === 'google') mock.getAuthToken.mockImplementation(async () => {
    started.resolve()
    await gate.promise
    return { token: 'google' }
  })
  mock.signIn.mockImplementation(async auth => {
    if (stage === 'firebase') { started.resolve(); await gate.promise }
    if (auth.persistence === 'indexed') persisted = 'old'
    return { user: { uid: 'old' } }
  })
  const owner = authAdapter(mock.invalidate)!
  const attempt = owner.login()
  await started.promise
  await owner.logout()
  gate.resolve()
  await attempt
  expect(persisted).toBeUndefined()
  expect(mock.publish).not.toHaveBeenCalled()
  if (stage === 'google') expect(mock.signIn).not.toHaveBeenCalled()
  else expect(mock.deleteApp).toHaveBeenCalledOnce()
})

it('a superseded login cannot overwrite or sign out a more recent login', async () => {
  const gate = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  mock.signIn.mockImplementationOnce(async () => {
    started.resolve()
    await gate.promise
    return { user: { uid: 'old' } }
  })
  const owner = authAdapter(mock.invalidate)!
  const attempt = owner.login()
  await started.promise
  await owner.login()
  gate.resolve()
  await attempt
  expect(mock.publish).toHaveBeenCalledExactlyOnceWith(expect.anything(), { uid: 'A' })
  expect(mock.signOut).not.toHaveBeenCalled()
})

it('rechecks the operation under the write lock after waiting for lesson shutdown', async () => {
  const pending = Promise.withResolvers<boolean>()
  const started = Promise.withResolvers<void>()
  mock.invalidate.mockImplementationOnce(() => { started.resolve(); return pending.promise })
  const owner = authAdapter(mock.invalidate)!
  const earlier = owner.login()
  await started.promise
  await owner.logout()
  pending.resolve(true)
  await earlier
  expect(mock.publish).not.toHaveBeenCalled()
  expect(mock.signOut).toHaveBeenCalledOnce()
  expect(mock.clearAllCachedAuthTokens).toHaveBeenCalledOnce()
})

it('distinguishes a failed Google cache cleanup from Firebase sign-out and supports retry', async () => {
  mock.clearAllCachedAuthTokens.mockRejectedValueOnce(Error('cache unavailable')).mockResolvedValueOnce(undefined)
  const session = authAdapter(mock.invalidate)!
  await expect(session.logout()).rejects.toThrow('cache')
  expect(mock.signOut).toHaveBeenCalledOnce()
  await session.retryClear()
  expect(mock.clearAllCachedAuthTokens).toHaveBeenCalledTimes(2)
  expect(mock.signOut).toHaveBeenCalledOnce()
})
