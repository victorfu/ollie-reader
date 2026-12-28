// Standalone test extension. No production Firebase config, no access to Buddy.
import { connectAuthEmulator, signInAnonymously, type Auth } from 'firebase/auth/web-extension'
import { authSession, initializeBuddyAuth } from '../../src/englishBuddy/auth'

function local(auth: Auth) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  return auth
}
const auth = local(initializeBuddyAuth({ projectId: 'demo-ollie-buddy', apiKey: 'demo-only' }))
const [login, logout, delayed, finish] = document.querySelectorAll('button')
let wait: ReturnType<typeof Promise.withResolvers<void>> | undefined
const session = authSession(auth, {
  invalidate: async () => {},
  clear: async () => {},
  authorize: async () => async exchange => {
    const result = await signInAnonymously(local(exchange))
    if (wait) {
      finish!.disabled = false
      await wait.promise
    }
    return result
  },
})
await session.ready
session.watch(uid => {
  document.querySelector('output')!.textContent = uid ? 'Signed in' : 'Signed out'
  login!.disabled = !!uid
  logout!.disabled = !uid
})
login!.onclick = session.login
logout!.onclick = session.logout
delayed!.onclick = async () => {
  delayed!.disabled = true
  wait = Promise.withResolvers<void>()
  await session.login()
  wait = undefined
  delayed!.disabled = false
}
finish!.onclick = () => {
  finish!.disabled = true
  wait?.resolve()
}
