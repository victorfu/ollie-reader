// Exercise the real Firebase SDK and its IndexedDB writes. Only the database
// implementation, network and extension APIs are local test doubles.
import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { deleteApp, getApps } from 'firebase/app'
import { signInAnonymously } from 'firebase/auth/web-extension'
import { authSession, initializeBuddyAuth } from '../src/englishBuddy/auth'

function localStorageArea() {
  const values: Record<string, unknown> = {}
  return {
    get: async () => ({ ...values }),
    set: async (patch: Record<string, unknown>) => { Object.assign(values, patch) },
    remove: async (key: string) => { delete values[key] },
  }
}

afterEach(async () => {
  vi.restoreAllMocks()
  await Promise.all(getApps().map(deleteApp))
  vi.unstubAllGlobals()
})

it.each(['lookup', 'refresh', '401'] as const)('logout and account replacement survive a delayed %s and worker restart', async stage => {
  vi.stubGlobal('__API__', 'https://api.invalid')
  vi.stubGlobal('chrome', { storage: { local: localStorageArea(), session: { set: vi.fn() } } })
  for (const replace of [false, true]) {
    const config = { apiKey: crypto.randomUUID(), projectId: 'demo-local' }
    const started = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    let delay = false
    let uid = 'old'
    const apiTokens: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (url.startsWith('https://api.invalid/')) {
        const token = new Headers(init.headers).get('Authorization')!
        apiTokens.push(token)
        if (token === 'Bearer new') {
          return Response.json({ clientSecret: 'ek_test', model: 'test', expiresAt: Math.floor(Date.now() / 1000) + 60 })
        }
        return new Response(null, { status: 401 })
      }
      if (url.includes('accounts:signUp')) {
        return Response.json({ localId: uid, idToken: uid, refreshToken: 'local', expiresIn: '3600' })
      }
      if (url.includes('accounts:lookup')) {
        const localId = JSON.parse(String(init.body)).idToken
        if (delay && stage === 'lookup' && localId === 'old') {
          started.resolve()
          await release.promise
        }
        return Response.json({ users: [{ localId }] })
      }
      if (url.includes('securetoken.googleapis.com')) {
        started.resolve()
        await release.promise
        return Response.json({ access_token: 'late', refresh_token: 'local', expires_in: '3600' })
      }
      throw Error('Unexpected request')
    })

    const initial = initializeBuddyAuth(config)
    await signInAnonymously(initial)
    expect(initial.currentUser?.uid).toBe('old')
    await deleteApp(initial.app)
    delay = true
    const auth = initializeBuddyAuth(config)
    const controller = new AbortController()
    const session = authSession(auth, {
      invalidate: async () => controller.abort(),
      clear: async () => {},
      authorize: async () => signInAnonymously,
    })
    if (stage === 'refresh') {
      await auth.authStateReady()
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3600_000)
    }
    const pending = session.issue(controller.signal).catch(error => error)
    await started.promise
    uid = 'new'
    const change = replace ? session.login() : session.logout()
    if (stage !== 'lookup') await vi.waitFor(() => expect(controller.signal.aborted).toBe(true))
    release.resolve()
    await change
    const failure = await pending
    if (stage === 'lookup' && replace) expect(failure.message).toBe('login')
    else expect(failure.name).toBe('AbortError')
    vi.restoreAllMocks()
    expect(apiTokens).toEqual(stage === '401' ? ['Bearer old'] : [])
    const expected = replace ? 'new' : ''
    expect(await session.account()).toBe(expected)
    if (replace) {
      await expect(session.issue(new AbortController().signal)).resolves.toMatchObject({ clientSecret: 'ek_test' })
      expect(apiTokens.at(-1)).toBe('Bearer new')
    } else {
      await expect(session.issue(new AbortController().signal)).rejects.toThrow('login')
      expect(apiTokens).toHaveLength(stage === '401' ? 1 : 0)
    }
    await deleteApp(auth.app)
    const restored = initializeBuddyAuth(config)
    await restored.authStateReady()
    expect(restored.currentUser?.uid ?? '').toBe(expected)
    await deleteApp(restored.app)
  }
})

it.each([false, true])('blocks issuance after a failed IndexedDB write and restart (cleanup fails: %s)', async cleanupFails => {
  const config = { apiKey: crypto.randomUUID(), projectId: 'demo-local' }
  const set = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('chrome', { storage: { local: localStorageArea(), session: { set } } })
  vi.stubGlobal('__API__', 'https://api.invalid')
  let uid = 'old'
  const api = vi.fn()
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('accounts:signUp')) {
      return Response.json({ localId: uid, idToken: uid, refreshToken: 'local', expiresIn: '3600' })
    }
    if (url.includes('accounts:lookup')) return Response.json({ users: [{ localId: uid }] })
    return api()
  })
  const auth = initializeBuddyAuth(config)
  await signInAnonymously(auth)
  const session = authSession(auth, {
    invalidate: async () => {}, clear: async () => {}, authorize: async () => signInAnonymously,
  })
  expect(await session.account()).toBe('old')
  uid = 'new'
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('Out of space', 'QuotaExceededError')
  })
  if (cleanupFails) vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => {
    throw new DOMException('Storage unavailable', 'UnknownError')
  })
  await expect(session.login()).rejects.toThrow('persistence')
  expect(put).toHaveBeenCalled()
  vi.restoreAllMocks()
  expect(set).toHaveBeenCalledWith({ buddyAuthRevision: expect.objectContaining({ reason: 'persistence' }) })
  expect(await session.account()).toBe('')
  await expect(session.issue(new AbortController().signal)).rejects.toThrow('login')
  expect(api).not.toHaveBeenCalled()
  await deleteApp(auth.app)
  uid = 'old'
  const restored = initializeBuddyAuth(config)
  const restarted = authSession(restored, {
    invalidate: async () => {}, clear: async () => {}, authorize: async () => signInAnonymously,
  })
  expect(await restarted.account()).toBe('')
  expect(restored.currentUser?.uid).toBe(cleanupFails ? 'old' : undefined)
  await expect(restarted.issue(new AbortController().signal)).rejects.toThrow('login')
  expect(api).not.toHaveBeenCalled()
  uid = 'recovered'
  await restarted.login()
  expect(await restarted.account()).toBe('recovered')
})

it('reports an expired login when Firebase disables a user during a 401 refresh', async () => {
  const set = vi.fn().mockResolvedValue(undefined)
  const invalidate = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('chrome', { storage: { local: localStorageArea(), session: { set } } })
  vi.stubGlobal('__API__', 'https://api.invalid')
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('accounts:signUp')) return Response.json({ localId: 'old', idToken: 'old', refreshToken: 'local', expiresIn: '3600' })
    if (url.includes('accounts:lookup')) return Response.json({ users: [{ localId: 'old' }] })
    if (url.includes('securetoken.googleapis.com')) return Response.json({ error: { message: 'USER_DISABLED' } }, { status: 400 })
    return new Response(null, { status: 401 })
  })
  const auth = initializeBuddyAuth({ apiKey: crypto.randomUUID(), projectId: 'demo-local' })
  await signInAnonymously(auth)
  const session = authSession(auth, { invalidate, clear: async () => {}, authorize: async () => signInAnonymously })
  await expect(session.issue(new AbortController().signal)).rejects.toThrow('login')
  expect(await session.account()).toBe('')
  expect(set).toHaveBeenCalledWith({ buddyAuthRevision: expect.objectContaining({ reason: 'login' }) })
  expect(invalidate).toHaveBeenCalledOnce()
})

it('stops a surviving lesson on worker wake when the persisted user is disabled', async () => {
  const config = { apiKey: crypto.randomUUID(), appId: 'test', projectId: 'demo-local' }
  let disabled = false
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('accounts:signUp')) return Response.json({ localId: 'old', idToken: 'old', refreshToken: 'local', expiresIn: '3600' })
    if (url.includes('accounts:lookup')) return disabled
      ? Response.json({ error: { message: 'USER_DISABLED' } }, { status: 400 })
      : Response.json({ users: [{ localId: 'old' }] })
    throw Error('Unexpected request')
  })
  const initial = initializeBuddyAuth(config)
  await signInAnonymously(initial)
  await deleteApp(initial.app)
  disabled = true
  const event = { addListener: vi.fn() }
  const closeDocument = vi.fn()
  const session = {
    get: async () => ({ target: { id: 'existing', claimed: true, panelDocumentId: 'panel' } }),
    remove: vi.fn(), set: vi.fn(),
  }
  vi.stubGlobal('__FIREBASE__', config)
  vi.stubGlobal('__SYNTHETIC__', false)
  vi.stubGlobal('defineBackground', (fn: () => void) => ({ main: fn }))
  vi.stubGlobal('chrome', {
    storage: { session, local: localStorageArea() },
    action: { onClicked: event }, sidePanel: { onClosed: event }, permissions: { onRemoved: event },
    tabs: { onActivated: event, onUpdated: event, onRemoved: event, onDetached: event, onReplaced: event },
    runtime: {
      onMessage: event, getManifest: () => ({ oauth2: { client_id: 'test' } }),
      ContextType: { OFFSCREEN_DOCUMENT: 'hidden' }, getContexts: async () => [{}],
    },
    offscreen: { closeDocument },
  })
  const worker = await import('../src/entrypoints/background')
  await worker.default.main()
  await vi.waitFor(() => expect(closeDocument).toHaveBeenCalledOnce())
  expect(session.remove).toHaveBeenCalledWith('target')
  expect(session.set).toHaveBeenCalledWith({ buddyAuthRevision: expect.objectContaining({ reason: 'login' }) })
})

it.each([false, true])('rejects a memory-only login after IndexedDB failed during initialization (delete fails: %s)', async deleteFails => {
  const config = { apiKey: crypto.randomUUID(), projectId: 'demo-local' }
  const local = localStorageArea()
  vi.stubGlobal('chrome', { storage: { local, session: { set: vi.fn() } } })
  vi.stubGlobal('__API__', 'https://api.invalid')
  const api = vi.fn()
  let uid = 'old'
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('accounts:signUp')) {
      return Response.json({ localId: uid, idToken: uid, refreshToken: 'local', expiresIn: '3600' })
    }
    if (url.includes('accounts:lookup')) {
      return Response.json({ users: [{ localId: JSON.parse(String(init.body)).idToken }] })
    }
    return api()
  })
  const provider = { invalidate: async () => {}, clear: async () => {}, authorize: async () => signInAnonymously }
  const initial = initializeBuddyAuth(config)
  await signInAnonymously(initial)
  await deleteApp(initial.app)

  const unavailable = () => { throw new DOMException('Storage unavailable', 'UnknownError') }
  vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementation(unavailable)
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(unavailable)
  if (deleteFails) vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(unavailable)
  const auth = initializeBuddyAuth(config)
  const session = authSession(auth, provider)
  expect(await session.account()).toBe('')
  uid = 'new'
  await expect(session.login()).rejects.toThrow('persistence')
  await expect(session.issue(new AbortController().signal)).rejects.toThrow('login')
  if (deleteFails) await expect(session.logout()).rejects.toThrow('persistence')
  else await session.logout()
  await deleteApp(auth.app)
  vi.restoreAllMocks()

  const restored = authSession(initializeBuddyAuth(config), provider)
  expect(await restored.account()).toBe('')
  await expect(restored.issue(new AbortController().signal)).rejects.toThrow('login')
  expect(api).not.toHaveBeenCalled()
  await restored.login()
  expect(await restored.account()).toBe('new')
})

it.each(['login', 'logout', 'reauthorize'] as const)('does not publish %s when the IndexedDB transaction aborts after request success', async action => {
  const config = { apiKey: crypto.randomUUID(), projectId: 'demo-local' }
  const local = localStorageArea()
  const set = vi.fn()
  vi.stubGlobal('chrome', { storage: { local, session: { set } } })
  vi.stubGlobal('__API__', 'https://api.invalid')
  const api = vi.fn()
  let uid = 'old'
  let version = 1
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('accounts:signUp')) {
      return Response.json({ localId: uid, idToken: uid, refreshToken: `test-version-${version}`, expiresIn: '3600' })
    }
    if (url.includes('accounts:lookup')) {
      return Response.json({ users: [{ localId: JSON.parse(String(init.body)).idToken }] })
    }
    return api()
  })
  const provider = { invalidate: async () => {}, clear: async () => {}, authorize: async () => signInAnonymously }
  const auth = initializeBuddyAuth(config)
  const session = authSession(auth, provider)
  await session.login()
  expect(await session.account()).toBe('old')
  if (action !== 'reauthorize') uid = 'new'
  version++

  // Abort the write at commit time. Also abort the fallback deletion so the
  // previous record remains present on disk when the worker restarts.
  const { put, delete: remove } = IDBObjectStore.prototype
  const aborted = new Set<string>()
  vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    const request = put.call(this, value, key)
    request.addEventListener('success', () => { aborted.add('put'); this.transaction.abort() })
    return request
  })
  vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, key) {
    const request = remove.call(this, key)
    request.addEventListener('success', () => { aborted.add('delete'); this.transaction.abort() })
    return request
  })
  await expect(action === 'logout' ? session.logout() : session.login()).rejects.toThrow('persistence')
  vi.restoreAllMocks()
  expect(aborted.has(action === 'logout' ? 'delete' : 'put')).toBe(true)
  expect(set).toHaveBeenLastCalledWith({ buddyAuthRevision: expect.objectContaining({ reason: 'persistence' }) })
  expect(await session.account()).toBe('')
  await expect(session.issue(new AbortController().signal)).rejects.toThrow('login')
  await deleteApp(auth.app)

  const restored = initializeBuddyAuth(config)
  const next = authSession(restored, provider)
  expect(await next.account()).toBe('')
  expect(restored.currentUser?.uid).toBe('old')
  await expect(next.issue(new AbortController().signal)).rejects.toThrow('login')
  expect(api).not.toHaveBeenCalled()
  await next.login()
  expect(await next.account()).toBe(uid)
})
