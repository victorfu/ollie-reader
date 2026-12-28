import type { Login, Secret } from './api'
import type { Target } from './policy'
import type { Update } from './turns'

export type Notice = Update | { kind: 'error'; reason: string } |
  { kind: 'sample'; index: number; t0: number } | { kind: 'end' }
export type Phase = 'idle' | 'starting' | 'listening' | 'responding' | 'stopping' | 'error'
type Auth = {
  ready: Promise<void>
  current(): Login | null
  watch(fn: (uid?: string) => void): () => void
}

export class Lesson {
  private generation = 0
  private run?: { target: Target; abort: AbortController; port?: chrome.runtime.Port; timer?: ReturnType<typeof setTimeout> }
  private lastUid?: string
  private unwatch?: () => void
  constructor(private deps: {
    auth?: Auth
    demo: boolean
    mint(user: Login, current: () => boolean, signal: AbortSignal): Promise<Secret>
    worker(op: string, id: string): Promise<boolean>
    open(id: string): chrome.runtime.Port
    state(phase: Phase, error?: string): void
    update(e: Notice): void
    reset(): void
  }) {
    this.unwatch = deps.auth?.watch(uid => {
      if (this.lastUid !== undefined && this.lastUid !== uid) {
        this.generation++
        this.stop('login')
        deps.reset()
        if (!uid) deps.state('error', 'login')
      }
      this.lastUid = uid
    })
  }

  stop(reason?: string) {
    const run = this.run
    if (!run) return
    this.run = undefined
    this.generation++
    run.abort.abort()
    clearTimeout(run.timer)
    run.port?.disconnect()
    this.deps.state('stopping')
    void this.deps.worker('stop', run.target.id).catch(() => false)
    this.deps.state(reason ? 'error' : 'idle', reason)
  }

  dispose() { this.stop(); this.unwatch?.() }

  async start(target: Target) {
    if (this.run?.target.id === target.id) return
    this.stop()
    const { auth, state, demo, worker } = this.deps
    const run: NonNullable<Lesson['run']> = { target, abort: new AbortController() }
    this.run = run
    const generation = ++this.generation
    const current = () => generation === this.generation && this.run === run
    const { signal } = run.abort
    this.deps.reset()
    state('starting')
    run.timer = setTimeout(() => { if (current()) this.stop('network') }, 35_000)
    try {
      if (!target.allowed) throw Error(demo ? 'fixture' : 'site')
      if (!demo && !auth) throw Error('config')
      await auth?.ready
      if (!current()) return
      const user = auth?.current()
      if (!demo && !user) throw Error('login')
      this.lastUid = user?.uid
      const sameUser = () => current() && (demo || (!!user && auth?.current()?.uid === user.uid))
      const prepared = await worker('prepare', target.id)
      if (!sameUser()) throw Error('login')
      if (!prepared) throw Error('gesture')
      // Issuance consumes a per-user quota even if no connection is made.
      const secret = demo ? undefined : await this.deps.mint(user!, sameUser, signal)
      if (!sameUser()) throw Error('login')
      const port = this.deps.open(target.id)
      run.port = port
      port.onDisconnect.addListener(() => { if (current()) this.stop('network') })
      port.onMessage.addListener((e: Notice & { id: string }) => {
        if (!current() || e.id !== target.id) return
        if (!sameUser()) return this.stop('login')
        if (e.kind === 'error') return this.stop(e.reason)
        if (e.kind === 'end') { this.deps.update(e); return this.stop() }
        if (e.kind === 'ready') { clearTimeout(run.timer); state('listening') }
        if (e.kind === 'thinking') state('responding')
        if (e.kind === 'previous' || e.kind === 'cards') state('listening')
        this.deps.update(e)
      })
      port.postMessage({ op: 'start', id: target.id, secret })
    } catch (e) {
      if (current()) this.stop(e instanceof Error ? e.message : 'network')
    }
  }
}
