// Standalone Auth Emulator worker. No production config or classroom access.
import { connectAuthEmulator, signInAnonymously, type Auth } from 'firebase/auth/web-extension'
import { authSession, initializeBuddyAuth } from '../../src/englishBuddy/auth'
import { internal } from '../../src/englishBuddy/policy'

function local(auth: Auth) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  return auth
}
let wait: ReturnType<typeof Promise.withResolvers<void>> | undefined
const session = authSession(local(initializeBuddyAuth({ projectId: 'demo-ollie-buddy', apiKey: 'demo-only' })), {
  invalidate: async () => {},
  clear: async () => {},
  authorize: async () => async exchange => {
    const result = await signInAnonymously(local(exchange))
    if (wait) {
      await chrome.runtime.sendMessage({ op: 'waiting' })
      await wait.promise
    }
    return result
  },
})

chrome.runtime.onMessage.addListener(({ op }, sender, reply) => {
  if (!internal(sender, 'index.html')) return
  if (op === 'finish') { wait?.resolve(); reply(true); return }
  async function dispatch() {
    if (op === 'delay') {
      wait = Promise.withResolvers<void>()
      try { await session.login() } finally { wait = undefined }
    }
    if (op === 'login') await session.login()
    if (op === 'logout') await session.logout()
    return { account: await session.account() }
  }
  void dispatch().then(reply, () => reply({ error: 'network' }))
  return true
})
