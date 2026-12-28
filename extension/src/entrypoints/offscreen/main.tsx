import { internal } from '../../englishBuddy/policy'
import { capture, hasAudio } from '../../englishBuddy/audio'
import { connect } from '../../englishBuddy/realtime'
import { turns, type Update } from '../../englishBuddy/turns'
import { valid, type Secret } from '../../englishBuddy/api'
import { rates } from '../../englishBuddy/cost'
import { replay } from '../../../fixtures/replay'
import { synthetic } from '../../../fixtures/synthetic'

let owner: chrome.runtime.Port | undefined
chrome.runtime.onConnect.addListener(port => {
  if (owner || !internal(port.sender, 'sidepanel.html') || !/^buddy:[a-f\d-]{36}$/.test(port.name)) {
    port.disconnect()
    return
  }
  owner = port
  const id = port.name.slice(6)
  const control = new AbortController()
  const { signal } = control
  const send = (update: Update | { kind: 'error'; reason: string } | { kind: 'sample'; index: number; t0: number } | { kind: 'end' }) => {
    if (update.kind === 'timing' && !__SYNTHETIC__) return
    if (!signal.aborted) port.postMessage({ id, ...update })
  }
  function stop(reason?: string) {
    if (signal.aborted) return
    control.abort()
    if (reason) port.postMessage({ id, kind: 'error', reason })
  }
  port.onDisconnect.addListener(() => {
    if (owner !== port) return
    owner = undefined
    stop()
    // A crashed panel cannot send its own stop. The worker checks the session
    // ID under its lock before closing this document.
    void chrome.runtime.sendMessage({ op: 'stop', id }).catch(() => {})
  })
  if (!__DEMO__) addEventListener('offline', () => stop('network'), { signal })
  addEventListener('pagehide', () => stop(), { signal })
  let started = false
  port.onMessage.addListener(msg => {
    if (msg?.id !== id || signal.aborted) return
    if (msg.op === 'stop') return stop()
    if (msg.op !== 'start' || started) return
    started = true
    void start(msg.secret).catch(e => stop(['expired', 'gesture', 'limit', 'sound'].includes(e?.message) ? e.message : 'network'))
  })
  async function start(secret: Secret) {
    if (__SYNTHETIC__ && (!__ARMED__ || secret?.model !== rates.model)) throw Error('limit')
    if (!__DEMO__ && !valid(secret)) throw Error('expired')
    const streamId = await chrome.runtime.sendMessage({ op: 'capture', id })
    signal.throwIfAborted()
    if (typeof streamId !== 'string' || !streamId) throw Error('gesture')
    const test = __SYNTHETIC__ ? await synthetic(signal, send, () => stop('sound')) : undefined
    const track = test ? test.track : await capture(streamId, signal, () => stop('sound')).catch(() => { throw Error('sound') })
    signal.throwIfAborted()
    const accept = turns(__DEMO__ ? rates.model : secret.model, update => {
      if (update.kind === 'failed') return stop('network')
      send(update)
      if (update.kind === 'usage' && (update.totals.pause || (__SYNTHETIC__ && update.totals.incomplete))) stop('budget')
    }, __SYNTHETIC__ ? __BUDGET__ : rates.pause)
    if (__DEMO__) {
      let index = 0
      const timer = setInterval(() => {
        replay(index % 20, String(index++), accept)
      }, 4800)
      signal.addEventListener('abort', () => clearInterval(timer), { once: true })
    } else {
      await connect(secret, track, signal, accept, () => stop('network'))
    }
    signal.throwIfAborted()
    if (!test && !hasAudio(track)) throw Error('sound')
    send({ kind: 'ready' })
    if (test) await test.play()
  }
})
