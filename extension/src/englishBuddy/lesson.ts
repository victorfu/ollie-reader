import type { Secret } from './api'
import type { Target } from './policy'
import type { Update } from './turns'

export type PlaybackEvent =
  | { kind: 'sample'; index: number; t0: number; audio?: { startMs: number; endMs: number } }
  | { kind: 'end' }
export type Notice = Update | { kind: 'error'; reason: string } | PlaybackEvent
export type Phase = 'idle' | 'starting' | 'listening' | 'responding' | 'stopping' | 'error'

export class Lesson {
  private run?: { target: Target; port?: chrome.runtime.Port; timer?: ReturnType<typeof setTimeout> }
  constructor(private deps: {
    mint(id: string): Promise<Secret>
    worker(op: string, id: string): Promise<boolean>
    open(id: string): chrome.runtime.Port
    state(phase: Phase, error?: string): void
    update(e: Notice): void
    reset(): void
  }) {}

  invalidate() {
    this.stop()
    this.deps.reset()
  }

  stop(reason?: string) {
    const run = this.run
    if (!run) return
    this.run = undefined
    clearTimeout(run.timer)
    run.port?.disconnect()
    this.deps.state('stopping')
    void this.deps.worker('stop', run.target.id).catch(() => false)
    this.deps.state(reason ? 'error' : 'idle', reason)
  }

  async start(target: Target) {
    if (this.run?.target.id === target.id) return
    this.stop()
    const { state, worker } = this.deps
    const run: NonNullable<Lesson['run']> = { target }
    this.run = run
    const current = () => this.run === run
    this.deps.reset()
    state('starting')
    run.timer = setTimeout(() => { if (current()) this.stop('network') }, 35_000)
    try {
      if (!target.allowed) throw Error('site')
      const prepared = await worker('prepare', target.id)
      if (!current()) return
      if (!prepared) throw Error('gesture')
      const secret = await this.deps.mint(target.id)
      if (!current()) return
      const port = this.deps.open(target.id)
      run.port = port
      port.onDisconnect.addListener(() => { if (current()) this.stop('network') })
      port.onMessage.addListener((e: Notice & { id: string }) => {
        if (!current() || e.id !== target.id) return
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
