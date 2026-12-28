import type { Notice } from '../src/englishBuddy/lesson.ts'
import type { Cards } from '../src/englishBuddy/parser.ts'
import type { Stamp } from '../src/englishBuddy/turns.ts'
import { samples, sequence } from './questions.ts'

export type Row = Stamp & { index: number; t0: number; r1?: string; format?: number; stale?: number; extra?: number; score?: string }
export const expected = (r: Row) => samples[r.index]!.length > 1
export const latency = (r: Row) => r.t4 == null ? Infinity : r.t4 - r.t0
export function summarize(rows: Row[]) {
  const questions = rows.filter(expected)
  const values = questions.map(latency)
  const valid = values.filter(n => n >= 0 && Number.isFinite(n)).sort((a, b) => a - b)
  const percentile = (p: number) => valid[Math.ceil(valid.length * p) - 1] ?? null
  const success = (r: Row) => latency(r) >= 0 && latency(r) <= 1500
  const count = (key: 'format' | 'stale' | 'extra') => rows.reduce((n, row) => n + (row[key] ?? 0), 0)
  const total = questions.length
  return {
    total, skip: rows.length - total, valid: valid.length,
    p50: percentile(0.5), p95: percentile(0.95), max: percentile(1),
    timeouts: values.filter(n => n > 4000).length, missed: values.filter(n => !Number.isFinite(n)).length,
    falseTriggers: rows.filter(r => !expected(r) && r.t4 != null).length + count('extra'),
    early: values.filter(n => n < 0).length, stale: count('stale'), format: count('format'),
    within1500: total ? questions.filter(success).length / total : null,
    usableWithin1500: questions.some(r => !['yes', 'no'].includes(r.score ?? '')) ? 'pending' :
      total ? questions.filter(r => success(r) && r.score === 'yes').length / total : null,
  }
}
export function matchesRun(rows: Row[], full: boolean) {
  const planned = sequence(full)
  return rows.length === planned.length && rows.every((row, i) =>
    row.index === planned[i] && Number.isFinite(row.t0) && row.t0 > (i === 0 ? 0 : rows[i - 1]!.t0))
}

export const csvHeader = 'index,t0,t1,t2,t3,t4,t5,format,stale,extra,score,run_status,r1'
export function csv(rows: Row[], complete = false) {
  const status = complete ? 'complete' : 'incomplete'
  return [csvHeader, ...rows.map(r =>
    [r.index, r.t0, r.t1, r.t2, r.t3, r.t4, r.t5, r.format, r.stale, r.extra, r.score ?? 'pending', status, '"' + (r.r1 ?? '') + '"'].join(',')
  )].join('\n')
}

export function createScoreSheet() {
  const rows: Row[] = []
  const playback: { row: Row; startMs: number; endMs: number }[] = []
  let reliable = true
  let status: 'active' | 'stopped' | 'ended' = 'active'
  const byTurn = new Map<number, { row: Row; timed?: boolean; scored?: boolean; cards?: WeakMap<Cards, Stamp> }>()
  return {
    rows,
    exportCsv(full: boolean) {
      // The last sample is announced before playback. Only the subsequent
      // end event confirms that its full response window actually elapsed.
      const complete = status === 'ended' && reliable && matchesRun(rows, full)
      const all = sequence(full).map((index, i) => rows[i] ?? { index, t0: 0 })
      return csv(all, complete)
    },
    reset() {
      status = 'active'
      reliable = true
      playback.length = 0
      rows.length = 0
      byTurn.clear()
    },
    stop() {
      if (status === 'active') status = 'stopped'
      byTurn.clear()
    },
    update(e: Notice) {
      if (status !== 'active') return
      if (e.kind === 'end') {
        status = 'ended'
        byTurn.clear()
        return
      }
      if (e.kind === 'sample') {
        const row = { index: e.index, t0: e.t0 }
        rows.push(row)
        if (e.audio) playback.push({ row, ...e.audio })
        return
      }
      if (!('turn' in e) || e.turn == null) return
      if (e.kind === 'previous') {
        // Only the synchronous mock replay has no audio timeline. Live
        // speech_started can arrive after another sample has been scheduled.
        const start = e.audioStartMs
        let row = rows.at(-1)
        if (playback.length) {
          // Server VAD includes up to 300 ms of prefix. Allow 250 ms
          // clock/transport skew, much less than the 4.8 s between samples.
          const matches = start != null && Number.isSafeInteger(start) && start >= 0
            ? playback.filter(p => start >= p.startMs - 300 - 250 && start <= p.endMs + 250)
            : []
          row = matches.length === 1 ? matches[0]!.row : undefined
        }
        if (!row) reliable = false
        else byTurn.set(e.turn, { row })
        return
      }
      const entry = byTurn.get(e.turn)
      if (!entry) return
      const { row } = entry
      // Keep the first turn's milestones even when no R1 ever arrives. If
      // another turn produces the first valid card, use its entire timeline.
      if (e.kind === 'timing' && row.t3 == null) {
        entry.timed ??= row.t1 == null
        if (entry.timed) Object.assign(row, e.stamp)
      }
      if (e.kind === 'cards') {
        // Until a card paints, keep the first parse for diagnostics only.
        // Each committed snapshot carries its own timeline across both frames.
        entry.cards ??= new WeakMap()
        entry.cards.set(e.cards, e.stamp)
        if (row.t3 == null) {
          row.t1 = e.stamp.t1
          row.t2 = e.stamp.t2
          row.t3 = e.stamp.t3
        }
      }
      if (e.kind === 'format' || e.kind === 'stale') row[e.kind] = (row[e.kind] ?? 0) + 1
    },
    paint(turn: number, cards: Cards, time: number) {
      const entry = byTurn.get(turn)
      const stamp = entry?.cards?.get(cards)
      if (!entry || !stamp) return
      const { row } = entry
      if (entry.scored == null) {
        entry.scored = row.t4 == null
        if (!entry.scored) row.extra = (row.extra ?? 0) + 1
      }
      if (!entry.scored) return
      if (row.t4 == null) {
        row.t1 = stamp.t1
        row.t2 = stamp.t2
        row.t3 = stamp.t3
        row.t4 = time
      }
      row.t5 = time
      row.r1 = cards.R1
    },
  }
}
