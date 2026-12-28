import { accountAction } from '../../src/englishBuddy/authClient'

const [login, logout, delayed, finish] = document.querySelectorAll('button')
async function sync() {
  const account = await accountAction('account')
  document.querySelector('output')!.textContent = account ? 'Signed in' : 'Signed out'
  login!.disabled = !!account
  logout!.disabled = !account
}
chrome.storage.session.onChanged.addListener(() => void sync())
chrome.runtime.onMessage.addListener(({ op }, _, reply) => {
  if (op === 'waiting' && delayed!.disabled) { finish!.disabled = false; reply(true) }
})
login!.onclick = () => accountAction('login')
logout!.onclick = () => accountAction('logout')
delayed!.onclick = async () => {
  delayed!.disabled = true
  await chrome.runtime.sendMessage({ op: 'delay' })
  delayed!.disabled = false
}
finish!.onclick = () => {
  finish!.disabled = true
  void chrome.runtime.sendMessage({ op: 'finish' })
}
await sync()
