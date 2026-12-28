import { Lines, type Cards } from './parser.ts'
import { meter, type Usage, type Totals } from './cost.ts'

export const clock = () => performance.timeOrigin + performance.now()
export type Stamp = { t1?: number; t2?: number; t3?: number; t4?: number; t5?: number }
export type Update =
  | { kind: 'cards'; turn: number; cards: Cards; stamp: Stamp }
  | { kind: 'timing'; turn: number; stamp: { t1: number } | { t2: number } }
  | { kind: 'previous'; turn: number; audioStartMs?: number }
  | { kind: 'stale'; turn?: number }
  | { kind: 'format'; turn: number }
  | { kind: 'thinking' | 'ready' | 'failed' }
  | { kind: 'usage'; totals: Totals; unsettled: boolean }

export interface RealtimeEvent {
  type: string
  item_id?: string
  audio_start_ms?: number
  response_id?: string
  response?: { id: string; status?: string; usage?: Usage }
  delta?: string
  text?: string
}

/** Single ordered channel with automatic VAD. Consume stopped items FIFO even
 * when their response.created arrives after the next speech_started. */
export function turns(model: string, emit: (update: Update) => void, now = clock) {
  const costs = meter(model)
  const unsettled = new Set<string>()
  const waiting: { turn: number; t1: number }[] = []
  function publishUsage() {
    emit({ kind: 'usage', totals: { ...costs.totals }, unsettled: waiting.length > 0 || unsettled.size > 0 })
  }
  const created = new Map<string, number | undefined>()
  const started = new Map<string, number>()
  let epoch = 0
  // A superseded response can still deliver diagnostic events until done.
  // Only the current epoch may change the visible answer or lesson state.
  const pending = new Map<string, { turn: number; lines: Lines; stamp: Stamp }>()
  return (event: RealtimeEvent) => {
    const { type, response, item_id: item } = event
    if (type === 'error') return emit({ kind: 'failed' })
    if (type === 'input_audio_buffer.speech_started' && item && !started.has(item)) {
      started.set(item, ++epoch)
      emit({ kind: 'previous', turn: epoch, audioStartMs: event.audio_start_ms })
    }
    if (type === 'input_audio_buffer.speech_stopped' && item) {
      const turn = started.get(item)
      if (!turn) return
      started.set(item, 0)
      const t1 = now()
      waiting.push({ turn, t1 })
      publishUsage()
      emit({ kind: 'timing', turn, stamp: { t1 } })
      if (turn === epoch) emit({ kind: 'thinking' })
    }
    if (type === 'response.created' && response?.id && !created.has(response.id)) {
      const next = waiting.shift()
      created.set(response.id, next?.turn)
      if (next) pending.set(response.id, { turn: next.turn, lines: new Lines(), stamp: { t1: next.t1 } })
      // Transfer the waiting turn to its response without a settled gap.
      unsettled.add(response.id)
      if (!next) publishUsage()
    }
    const done = type === 'response.done' && response
    if (done && costs.add(done.id, done.usage)) {
      unsettled.delete(done.id)
      publishUsage()
    }
    const id = done ? done.id : event.response_id
    const target = id ? pending.get(id) : undefined
    const visible = target?.turn === epoch
    if (!visible && type === 'response.output_text.delta') {
      emit({ kind: 'stale', turn: id ? created.get(id) : undefined })
    }
    if (!target || !id) return
    const { turn, lines, stamp } = target
    const before = lines.cards
    const wasInvalid = lines.invalid
    if (type === 'response.output_text.delta' && event.delta) {
      if (stamp.t2 == null && event.delta.trim()) {
        stamp.t2 = now()
        emit({ kind: 'timing', turn, stamp: { t2: stamp.t2 } })
      }
      lines.push(event.delta)
    } else if (type === 'response.output_text.done' && event.text) {
      lines.reconcile(event.text)
    } else if (done) {
      pending.delete(id)
      if (done.status === 'completed') lines.push('', true)
    }
    if (!wasInvalid && lines.invalid) emit({ kind: 'format', turn })
    if (!visible) return
    if (done) {
      if (done.status === 'failed') return emit({ kind: 'failed' })
      emit({ kind: 'ready' })
    }
    if (lines.cards !== before && lines.cards.R1) {
      stamp.t3 ??= now()
      emit({ kind: 'cards', cards: lines.cards, turn: epoch, stamp: { ...stamp } })
    }
  }
}
