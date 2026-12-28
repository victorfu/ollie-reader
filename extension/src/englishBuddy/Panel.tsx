import { useEffect, useState, useLayoutEffect } from 'react'
import { Activity, Square, Play, RotateCw, Settings, Ear } from 'lucide-react'
import { clock } from './turns'
import { rates, type Totals } from './cost'
import type { Cards } from './parser'
import type { Phase, Notice } from './lesson'
import { explanation, m } from '../i18n/messages/buddy'
import '../style.css'

export type View = {
  phase: Phase
  timing?: number
  reason?: string
  previous?: boolean
  totals?: Totals
  unsettled?: boolean
  answer?: Extract<Notice, { kind: 'cards' }>
}

// Later cards in the same turn must not cancel the first card's paint.
function createPaintQueue() {
  const frames = new Set<number>()
  function next(callback: () => void) {
    const id = requestAnimationFrame(() => {
      if (frames.delete(id)) callback()
    })
    frames.add(id)
  }
  return {
    schedule(callback: () => void) { next(() => next(callback)) },
    cancel() {
      for (const id of frames) cancelAnimationFrame(id)
      frames.clear()
    },
  }
}

export function useView(paint?: (turn: number, cards: Cards, t: number) => void) {
  const [view, set] = useState<View>({ phase: 'idle' })
  const [timing, setTiming] = useState<{ turn: number; ms: number }>()
  const [paints] = useState(createPaintQueue)
  useEffect(() => {
    const { answer, previous } = view
    if (!answer) return
    const timer = setTimeout(() => {
      set(v => v.answer === answer && v.previous === previous ? { ...v, answer: undefined, previous: false } : v)
    }, previous ? 3500 : 30000)
    return () => clearTimeout(timer)
  }, [view.answer, view.previous])
  useLayoutEffect(() => paints.cancel, [paints, view.answer?.turn, view.previous])
  useLayoutEffect(() => {
    const answer = view.answer
    if (!answer || view.previous) return
    // Two adjacent frames give the committed DOM a paint opportunity.
    paints.schedule(() => {
      const time = clock()
      paint?.(answer.turn, answer.cards, time)
      const start = answer.stamp.t1
      if (start != null) setTiming(old => old?.turn === answer.turn ? old : { turn: answer.turn, ms: Math.round(time - start) })
    })
  }, [paints, paint, view.answer, view.previous])
  return {
    view: { ...view, timing: timing?.turn === view.answer?.turn && !view.previous ? timing?.ms : undefined },
    state(phase: Phase, reason?: string) {
      const clear = ['stopping', 'error', 'idle'].includes(phase)
      if (clear) paints.cancel()
      set(v => {
        if (!clear) return { ...v, phase, reason }
        const totals = v.unsettled && v.totals ? { ...v.totals, incomplete: true } : v.totals
        return { totals, phase, reason }
      })
    },
    reset() { paints.cancel(); setTiming(undefined); set({ phase: 'idle' }) },
    update(e: Notice) {
      if (e.kind === 'usage') set(v => ({ ...v, totals: e.totals, unsettled: e.unsettled }))
      if (e.kind === 'previous') {
        paints.cancel()
        set(v => v.answer && !v.previous ? { ...v, previous: true } : v)
      }
      if (e.kind === 'cards') set(v => ({ ...v, previous: false, answer: e }))
    },
  }
}

export function Panel({ view, stop, retry, retrying, options }: {
  view: View; stop(): void; retry?: () => void; retrying?: boolean; options(): void
}) {
  const { phase, answer, totals, previous, reason } = view
  const c = answer?.cards
  const active = phase !== 'idle' && phase !== 'error'
  const hint = __SYNTHETIC__ ? m.fixture : m.active
  return <main>
    <header>
      <strong role="status" className={phase}><Activity size={19}/>{m[phase]}</strong>
      {active && <button className="stop" onClick={stop}><Square size={15} fill="currentColor"/>{m.stop}</button>}
    </header>
    {c && <section className={previous ? 'old' : ''} aria-live="polite">
      {previous && <small>{m.previous}</small>}
      <article lang="en">{c.R1}</article>
      {c.R2 && <article lang="en">{c.R2}</article>}
      {c.R3 && <article lang="en">{c.R3}</article>}
      {c.Q && <p lang="en">{c.Q}</p>}{c.ZH && <p lang="zh-Hant">{c.ZH}</p>}
    </section>}
    {!active && <section>
      <p role="alert">{reason ? explanation(reason) : !retry ? hint : ''}</p>
      {retry && <button onClick={retry} disabled={retrying}>{reason && reason !== 'gesture' ? <><RotateCw size={17}/>{m.retry}</> : <><Play size={16}/>{m.start}</>}</button>}
      <button className="quiet" onClick={options}><Settings size={16}/>{m.options}</button>
    </section>}
    <footer>
      {__SYNTHETIC__ && <small>{m.test}</small>}
      <aside lang="en"><Ear size={18}/>Could you say that again?</aside>
      {totals && <>
        <details><summary>{m.summary}</summary>
          {totals.incomplete && <p>{m.incomplete}</p>}
          <p>{m.count} {totals.count}</p>
          {!totals.incomplete && <p>{m.estimate} US$ {totals.usd.toFixed(4)} ≈ NT$ {(totals.usd * rates.twd).toFixed(2)}</p>}
          {(!totals.incomplete || totals.text + totals.audio > 0) && <p>{m.text} {totals.text} ({m.cached} {totals.cachedText})<br/>
            {m.audio} {totals.audio} ({m.cached} {totals.cachedAudio})<br/>
            {m.output} {totals.output}</p>}
          {view.timing != null && <p>T4 − T1 ≈ {view.timing} ms</p>}
          <small>OpenAI · {rates.asOf} · USD/TWD {rates.twd}</small>
        </details>
      </>}
    </footer>
  </main>
}
