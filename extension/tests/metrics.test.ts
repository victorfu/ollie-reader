import { expect, it } from 'vitest'
import { createScoreSheet, csv, summarize } from '../fixtures/metrics'
import { turns } from '../src/englishBuddy/turns'

function fixture() {
  const sheet = createScoreSheet()
  let now = 0
  const send = turns('mock', e => {
    sheet.update(e)
    if (e.kind === 'cards') sheet.paint(e.turn, e.cards, now + 20)
  }, () => now)
  return {
    sheet, send,
    sample(index: number, t0: number) { sheet.update({ kind: 'sample', index, t0 }) },
    start(item_id: string, time: number) {
      now = time
      send({ type: 'input_audio_buffer.speech_started', item_id })
      send({ type: 'input_audio_buffer.speech_stopped', item_id })
      send({ type: 'response.created', response: { id: item_id } })
    },
    line(response_id: string, delta: string, time: number) {
      now = time
      send({ type: 'response.output_text.delta', response_id, delta: delta + '\n' })
    },
  }
}

it.each([true, false])('keeps late cards on the original sample, including a delayed first card (early R1: %s)', early => {
  const { sheet, sample, start, line } = fixture()
  sample(0, 1000)
  start('a', 1400)
  if (early) line('a', 'R1|I like drawing.', 1800)
  sample(1, 7000)
  if (!early) line('a', 'R1|I like drawing.', 5810)
  line('a', 'R2|I enjoy swimming.', 5820)
  start('b', 7400)
  line('a', 'R3|I like music.', 7500)
  line('b', 'R1|Because it makes me feel relaxed.', 7700)
  expect(sheet.rows[0]).toMatchObject({ t1: 1400, t4: early ? 1820 : 5830, t5: 5840, r1: 'I like drawing.', stale: 1 })
  expect(sheet.rows[1]).toEqual({ index: 1, t0: 7000, t1: 7400, t2: 7700, t3: 7700, t4: 7720, t5: 7720,
    r1: 'Because it makes me feel relaxed.' })
  expect(summarize(sheet.rows)).toMatchObject({ early: 0, missed: 0, falseTriggers: 0 })
})

it('counts a second answer once and keeps repeated fixture indices separate', () => {
  const { sheet, sample, start, line } = fixture()
  sample(0, 1000)
  start('a', 1400)
  line('a', 'R1|Yes.', 1800)
  start('b', 2000)
  line('b', 'R1|No.', 2200)
  line('b', 'R2|Maybe.', 2300)
  sample(0, 7000)
  start('c', 7400)
  line('c', 'R1|I like music.', 7800)
  expect(sheet.rows[0]).toMatchObject({ extra: 1, r1: 'Yes.', t5: 1820 })
  expect(sheet.rows[1]).toMatchObject({ r1: 'I like music.', t4: 7820 })
})

it('keeps late format errors on the original row and clears bindings on reset', () => {
  const { sheet, sample, start, line, send } = fixture()
  sample(0, 1000)
  start('a', 1400)
  sample(1, 7000)
  line('a', 'R2|Missing first reply.', 5800)
  send({ type: 'response.done', response: { id: 'a', status: 'completed' } })
  expect(sheet.rows).toEqual([{ index: 0, t0: 1000, t1: 1400, t2: 5800, format: 1 }, { index: 1, t0: 7000 }])
  sheet.reset()
  sample(0, 9000)
  line('a', 'R1|Late.', 9050)
  expect(sheet.rows).toEqual([{ index: 0, t0: 9000 }])
})

it('exports only reached milestones for missing, skipped and interrupted replies', () => {
  const { sheet, sample, start, line, send } = fixture()
  sample(0, 1000)
  start('missing', 1400)
  line('missing', '   ', 1700)
  sample(1, 5000)
  start('skip', 5400)
  line('skip', 'SKIP', 5800)
  send({ type: 'response.done', response: { id: 'skip', status: 'completed' } })
  sample(2, 9000)
  start('partial', 9400)
  line('partial', 'R1|I like', 9600)
  line('partial', 'more', 9700)
  send({ type: 'response.done', response: { id: 'partial', status: 'cancelled' } })
  expect(csv(sheet.rows).split('\n').slice(1).map(row => row.split(',').slice(0, 7))).toEqual([
    ['0', '1000', '1400', '', '', '', ''],
    ['1', '5000', '5400', '5800', '', '', ''],
    ['2', '9000', '9400', '9600', '', '', ''],
  ])
  expect(summarize(sheet.rows)).toMatchObject({ missed: 3, valid: 0, within1500: 0 })
})

it('records speech stop before any response and first nonempty delta before any completed line', () => {
  const { sheet, sample, send, line } = fixture()
  sample(0, 0)
  send({ type: 'input_audio_buffer.speech_started', item_id: 'a' })
  send({ type: 'input_audio_buffer.speech_stopped', item_id: 'a' })
  expect(sheet.rows[0]).toEqual({ index: 0, t0: 0, t1: 0 })
  send({ type: 'response.created', response: { id: 'r' } })
  line('r', '  ', 10)
  send({ type: 'response.output_text.delta', response_id: 'r', delta: 'R1|I' })
  expect(sheet.rows[0]).toEqual({ index: 0, t0: 0, t1: 0, t2: 10 })
  line('r', ' like apples.', 20)
  expect(sheet.rows[0]).toMatchObject({ t1: 0, t2: 10, t3: 20, t4: 40 })
})

it('keeps T1 and T2 on the turn that produced the scored answer after a false start', () => {
  const { sheet, sample, start, line, send } = fixture()
  sample(0, 1000)
  start('first', 1100)
  line('first', 'SKIP', 1300)
  start('second', 1700)
  send({ type: 'response.output_text.done', response_id: 'second', text: 'R1|Yes.\n' })
  expect(sheet.rows[0]).toMatchObject({ t1: 1700, t3: 1700, r1: 'Yes.' })
  expect(sheet.rows[0]?.t2).toBeUndefined()
  expect(csv(sheet.rows)).toContain('0,1000,1700,,1700,1720,1720,')
})

it('seals results on end even if a paint, format or sample event arrives later', () => {
  const sheet = createScoreSheet()
  const cards = { R1: 'Old.' }
  sheet.update({ kind: 'sample', index: 0, t0: 1000 })
  sheet.update({ kind: 'previous', turn: 1 })
  sheet.update({ kind: 'cards', turn: 1, cards, stamp: { t3: 1200 } })
  for (let index = 1; index < 5; index++) sheet.update({ kind: 'sample', index, t0: 1000 + index * 5000 })
  sheet.update({ kind: 'end' })
  const report = sheet.exportCsv(false)
  expect(report).toContain(',complete,')
  sheet.stop()
  sheet.paint(1, cards, 1500)
  sheet.update({ kind: 'format', turn: 1 })
  sheet.update({ kind: 'sample', index: 5, t0: 29000 })
  expect(sheet.exportCsv(false)).toBe(report)
  expect(summarize(sheet.rows)).toMatchObject({ total: 5, missed: 5 })
})

it('keeps a stopped run incomplete even if a late end or paint arrives', () => {
  const sheet = createScoreSheet()
  for (let index = 0; index < 5; index++) sheet.update({ kind: 'sample', index, t0: 1000 + index * 5000 })
  const cards = { R1: 'Yes.' }
  sheet.update({ kind: 'previous', turn: 5 })
  sheet.update({ kind: 'cards', turn: 5, cards, stamp: { t3: 21300 } })
  sheet.stop()
  const before = sheet.exportCsv(false)
  sheet.paint(5, cards, 21400)
  sheet.update({ kind: 'end' })
  expect(before).toContain(',incomplete,')
  expect(sheet.exportCsv(false)).toBe(before)
})

it('rejects old paints after reset even when the new run reuses the turn number and reply', () => {
  const sheet = createScoreSheet()
  function prepare(t0: number) {
    const cards = { R1: 'Yes.' }
    sheet.update({ kind: 'sample', index: 0, t0 })
    sheet.update({ kind: 'previous', turn: 1 })
    sheet.update({ kind: 'cards', turn: 1, cards, stamp: { t3: t0 + 300 } })
    return cards
  }
  const old = prepare(1000)
  const late = sheet.paint
  sheet.reset()
  const current = prepare(5000)
  late(1, old, 5200)
  expect(sheet.rows[0]).toEqual({ index: 0, t0: 5000, t3: 5300 })
  sheet.paint(1, current, 5500)
  late(1, old, 5800)
  expect(sheet.rows[0]).toMatchObject({ t4: 5500, t5: 5500, r1: 'Yes.' })
})

it('gives the first painted answer the whole timeline, ignoring unpainted turns and options', () => {
  const sheet = createScoreSheet()
  sheet.update({ kind: 'sample', index: 0, t0: 1000 })
  function candidate(turn: number, t: number) {
    const cards = { R1: 'Answer ' + turn }
    sheet.update({ kind: 'previous', turn })
    sheet.update({ kind: 'cards', turn, stamp: { t1: t, t2: t + 20, t3: t + 40 }, cards })
    return cards
  }
  candidate(1, 1100)
  const shown = candidate(2, 1300)
  sheet.paint(2, shown, 1370)
  candidate(3, 1500)
  expect(sheet.rows[0]).toEqual({ index: 0, t0: 1000, t1: 1300, t2: 1320, t3: 1340, t4: 1370, t5: 1370, r1: shown.R1 })
  const extra = candidate(4, 1700)
  sheet.paint(4, extra, 1790)
  sheet.paint(4, extra, 1810)
  expect(summarize(sheet.rows)).toMatchObject({ missed: 0, falseTriggers: 1, p50: 370 })
})

it('preserves invalid lines interrupted before done and never displays the stale response', () => {
  const { sheet, sample, start, line, send } = fixture()
  sample(0, 1000)
  start('first', 1200)
  line('first', 'R2|Wrong.', 1300)
  sample(1, 5000)
  start('second', 5100)
  send({ type: 'response.done', response: { id: 'first', status: 'cancelled' } })
  line('second', 'R1|Yes.', 5300)
  expect(sheet.rows[0]).toEqual({ index: 0, t0: 1000, t1: 1200, t2: 1300, format: 1 })
  expect(sheet.rows[1]).toMatchObject({ t2: 5300, r1: 'Yes.' })
})

it('records the first nonempty late delta and its format once for an interrupted turn', () => {
  const { sheet, sample, start, line, send } = fixture()
  sample(0, 1000)
  start('a', 1200)
  sample(1, 5000)
  start('b', 5100)
  line('a', '   ', 5200)
  line('a', 'R2|Wrong.', 5250)
  line('a', 'R1|Never show this.', 5350)
  for (let i = 0; i < 2; i++) send({ type: 'response.done', response: { id: 'a', status: 'completed' } })
  line('b', 'R1|Yes.', 5400)
  expect(sheet.rows[0]).toEqual({ index: 0, t0: 1000, t1: 1200, t2: 5250, format: 1, stale: 3 })
  expect(sheet.rows[1]).toMatchObject({ t1: 5100, t2: 5400, r1: 'Yes.' })
})

it('binds a late speech_started to the audio that produced it, even after the next sample was queued', () => {
  const sheet = createScoreSheet()
  let time = 0
  const send = turns('mock', e => {
    sheet.update(e)
    if (e.kind === 'cards') sheet.paint(e.turn, e.cards, time + 20)
  }, () => time)
  function answer(id: string, audio_start_ms: number, text: string) {
    send({ type: 'input_audio_buffer.speech_started', item_id: id, audio_start_ms })
    send({ type: 'input_audio_buffer.speech_stopped', item_id: id })
    send({ type: 'response.created', response: { id } })
    send({ type: 'response.output_text.delta', response_id: id, delta: 'R1|' + text + '\n' })
    send({ type: 'response.done', response: { id, status: 'completed' } })
  }
  sheet.update({ kind: 'sample', index: 0, t0: 1000, audio: { startMs: 100, endMs: 1000 } })
  sheet.update({ kind: 'sample', index: 1, t0: 7000, audio: { startMs: 5800, endMs: 7000 } })
  time = 5710
  answer('late', 0, 'First.')
  time = 7400
  answer('current', 5500, 'Second.')
  expect(sheet.rows[0]).toMatchObject({ r1: 'First.', t4: 5730 })
  expect(sheet.rows[1]).toMatchObject({ r1: 'Second.', t4: 7420 })
  expect(summarize(sheet.rows)).toMatchObject({ early: 0, missed: 0, falseTriggers: 0, timeouts: 1 })
})

it.each([undefined, NaN, -1, 3000])('rejects a live run with an unassignable speech start %s', audioStartMs => {
  const sheet = createScoreSheet()
  for (let i = 0; i < 5; i++) {
    const t0 = i * 6000 + 1000
    sheet.update({ kind: 'sample', index: i, t0, audio: { startMs: t0 - 900, endMs: t0 } })
  }
  sheet.update({ kind: 'previous', turn: 1, audioStartMs })
  sheet.update({ kind: 'format', turn: 1 })
  sheet.update({ kind: 'end' })
  expect(sheet.rows.every(row => row.format == null)).toBe(true)
  expect(sheet.exportCsv(false)).toContain(',incomplete,')
  sheet.reset()
  for (let i = 0; i < 5; i++) sheet.update({ kind: 'sample', index: i, t0: i * 6000 + 1000 })
  sheet.update({ kind: 'end' })
  expect(sheet.exportCsv(false)).toContain(',complete,')
})
