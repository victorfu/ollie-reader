import type { Auth, User } from 'firebase/auth/web-extension'

// A reauthorization can replace the credentials without changing the UID.
// Compare in memory only. Never return or log the stored record.
function matchesLogin(record: unknown, expected: User) {
  type Snapshot = { uid?: string; stsTokenManager?: { accessToken?: string; refreshToken?: string } }
  const saved = (record as { value?: Snapshot } | undefined)?.value
  const tokens = (expected.toJSON() as Snapshot).stsTokenManager
  return saved?.uid === expected.uid && !!tokens?.refreshToken && !!tokens.accessToken &&
    saved.stsTokenManager?.refreshToken === tokens.refreshToken &&
    saved.stsTokenManager.accessToken === tokens.accessToken
}

// Firebase Auth 12.19 resolves its IndexedDB write on request success, before
// commit. A separate read-only transaction on the same store runs after that
// write has committed or rolled back. Keep this SDK layout dependency isolated
// and fail closed if the store or account record changes shape.
export function verifyCommittedAccount(auth: Auth, expected: User | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(Error('persistence'))
    const open = indexedDB.open('firebaseLocalStorageDb')
    open.onupgradeneeded = () => open.transaction?.abort()
    open.onerror = fail
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('firebaseLocalStorage', 'readonly')
        tx.onabort = fail
        const key = `firebase:authUser:${auth.app.options.apiKey}:${auth.app.name}`
        const store = tx.objectStore('firebaseLocalStorage')
        const request = expected === null ? store.getKey(key) : store.get(key)
        tx.oncomplete = () => {
          const record = request.result
          const matches = expected === null ? record === undefined : matchesLogin(record, expected)
          if (matches) resolve()
          else fail()
        }
      } catch {
        fail()
      } finally {
        db.close()
      }
    }
  })
}
