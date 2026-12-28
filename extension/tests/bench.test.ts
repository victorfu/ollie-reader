import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createScoreSheet, csv, expected } from '../fixtures/metrics'
import { sequence } from '../fixtures/questions'
import { synthetic } from '../fixtures/synthetic'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

function bench(contents: string) {
  const dir = mkdtempDisposableSync(join(tmpdir(), 'buddy-bench-'))
  try {
    const file = join(dir.path, 'scores.csv')
    writeFileSync(file, contents)
    return spawnSync(process.execPath, ['scripts/bench.ts', file], { encoding: 'utf8' })
  } finally { dir.remove() }
}

function run(full: boolean, count = sequence(full).length) {
  const sheet = createScoreSheet()
  for (const [i, index] of sequence(full).slice(0, count).entries()) {
    const t0 = 10000 + 9000 * i
    sheet.update({ kind: 'sample', index, t0 })
    const row = sheet.rows[i]!
    if (expected(row)) Object.assign(row, { t4: t0 + 800, r1: 'Yes, I do.', score: 'yes' })
  }
  return sheet
}

function incomplete(contents: string) {
  const result = bench(contents)
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('Incomplete')
  expect(result.stdout).not.toContain('usableWithin1500')
  expect(result.stdout).not.toContain('p95')
}

it('rejects a legacy report where the only unplayed sample is a SKIP', () => {
  const sheet = run(true, 40)
  const legacy = csv([...sheet.rows, { index: 19, t0: 0 }])
    .replace(',run_status,r1', ',r1').replaceAll(',incomplete,"', ',"')
  incomplete(legacy)
})

it('marks early exports incomplete and keeps the unplayed rows for diagnostics', () => {
  const sheet = run(true, 40)
  const report = sheet.exportCsv(true)
  expect(report.split('\n')).toHaveLength(42)
  expect(report.split('\n').at(-1)).toMatch(/^19,0,.*incomplete/)
  incomplete(report)
})

it.each([true, false])('requires a normal end even if all samples are already scheduled (full=%s)', full => {
  const sheet = run(full)
  incomplete(sheet.exportCsv(full))
  sheet.update({ kind: 'end' })
  const complete = sheet.exportCsv(full)
  const result = bench(complete)
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('usableWithin1500: 1')
  expect(result.stdout).toContain(full ? 'skip: 10' : 'skip: 0')
  sheet.reset()
  sheet.update({ kind: 'sample', index: 0, t0: 8000 })
  expect(sheet.exportCsv(full)).toContain(',incomplete,')
})

it('rejects missing rows, wrong order, missing timestamps and mixed completion markers', () => {
  const sheet = run(true)
  sheet.update({ kind: 'end' })
  const report = sheet.exportCsv(true)
  incomplete(report.split('\n').slice(0, -1).join('\n'))
  incomplete(report.replace('\n10,10000,', '\n11,10000,'))
  incomplete(report.replace('\n19,370000,', '\n19,0,'))
  incomplete(report.replace(',complete,"', ',incomplete,"'))
})

it('counts legitimate misses in an otherwise complete run', () => {
  const sheet = run(false)
  Object.assign(sheet.rows[1]!, { t4: undefined, r1: undefined, score: 'no' })
  sheet.update({ kind: 'end' })
  const result = bench(sheet.exportCsv(false))
  expect(result.status).toBe(0)
  expect(result.stdout).toContain('missed: 1')
  expect(result.stdout).toContain('usableWithin1500: 0.8')
})

async function audioFixture() {
  vi.useFakeTimers()
  vi.stubGlobal('__FULL__', false)
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } })
  vi.stubGlobal('fetch', async () => new Response('audio'))
  const track = { readyState: 'live', muted: false, stop: vi.fn(), onended: vi.fn(), onmute: vi.fn() }
  const ctx = {
    state: 'running',
    currentTime: 0,
    onstatechange: vi.fn(),
    createMediaStreamDestination: () => ({ stream: { getAudioTracks: () => [track] } }),
    createBufferSource: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), onended: vi.fn() })),
    decodeAudioData: () => ({ duration: 1 }),
    getOutputTimestamp: () => ({}),
    resume: vi.fn(),
    close: vi.fn(),
  }
  vi.stubGlobal('AudioContext', class { constructor() { return ctx } })
  const controller = new AbortController()
  const sheet = createScoreSheet()
  const onFailure = vi.fn()
  const player = await synthetic(controller.signal, sheet.update, onFailure)
  // Observe rejections immediately, including those fired inside fake timers.
  const result = player.play().then(() => 'complete', (e: Error) => e.name === 'AbortError' ? e.name : e.message)
  await vi.advanceTimersByTimeAsync(0)
  async function finishAudio() {
    const node = ctx.createBufferSource.mock.results.at(-1)!.value
    const start = node.start.mock.calls[0][0]
    ctx.currentTime = start + 1
    node.onended()
    await vi.advanceTimersByTimeAsync(0)
  }
  async function finishWindow() {
    ctx.currentTime += 5
    await vi.advanceTimersByTimeAsync(5000)
  }
  return { ctx, track, sheet, controller, result, finishAudio, finishWindow, onFailure }
}

it('does not emit end when aborted in the last response window', async () => {
  const f = await audioFixture()
  for (let i = 0; i < 4; i++) { await f.finishAudio(); await f.finishWindow() }
  await f.finishAudio()
  expect(f.sheet.rows).toHaveLength(5)
  f.controller.abort()
  expect(await f.result).toBe('AbortError')
  expect(f.onFailure).not.toHaveBeenCalled()
  expect(f.sheet.exportCsv(false)).toContain(',incomplete,')
})

it('requires playback completion and a response window for every sample', async () => {
  const f = await audioFixture()
  for (let i = 1; i <= 5; i++) {
    expect(f.sheet.rows).toHaveLength(i)
    await f.finishAudio()
    expect(f.sheet.exportCsv(false)).toContain(',incomplete,')
    await f.finishWindow()
  }
  expect(await f.result).toBe('complete')
  expect(f.sheet.exportCsv(false)).toContain(',complete,')
  expect(vi.getTimerCount()).toBe(0)
  f.controller.abort()
})

it.each(['suspended', 'interrupted', 'closed'])('rejects context state %s even if the wall clock advances', async state => {
  const f = await audioFixture()
  f.ctx.state = state
  f.ctx.onstatechange()
  await vi.advanceTimersByTimeAsync(60000)
  expect(await f.result).toBe('sound')
  expect(f.sheet.rows).toHaveLength(1)
  expect(f.sheet.exportCsv(false)).toContain(',incomplete,')
  expect(f.track.stop).toHaveBeenCalledOnce()
  expect(f.ctx.close).toHaveBeenCalledOnce()
  expect(f.onFailure).toHaveBeenCalledOnce()
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['onmute', 'onended'] as const)('invalidates the run on track %s', async event => {
  const f = await audioFixture()
  f.track[event]()
  expect(await f.result).toBe('sound')
  expect(f.onFailure).toHaveBeenCalledOnce()
  expect(f.sheet.exportCsv(false)).toContain(',incomplete,')
  expect(vi.getTimerCount()).toBe(0)
})

it('cannot finish after a brief suspension during the final response window', async () => {
  const f = await audioFixture()
  for (let i = 0; i < 4; i++) { await f.finishAudio(); await f.finishWindow() }
  await f.finishAudio()
  f.ctx.state = 'suspended'
  f.ctx.onstatechange()
  f.ctx.state = 'running'
  await f.finishWindow()
  expect(await f.result).toBe('sound')
  incomplete(f.sheet.exportCsv(false))
})

it('times out instead of progressing when the audio source never ends', async () => {
  const f = await audioFixture()
  await vi.advanceTimersByTimeAsync(60000)
  expect(f.sheet.rows).toHaveLength(1)
  expect(await f.result).toBe('sound')
  expect(f.sheet.exportCsv(false)).toContain(',incomplete,')
})

it('does not count a frozen audio clock after source completion', async () => {
  const f = await audioFixture()
  await f.finishAudio()
  await vi.advanceTimersByTimeAsync(60000)
  expect(await f.result).toBe('sound')
  expect(f.sheet.rows).toHaveLength(1)
  expect(f.sheet.exportCsv(false)).toContain(',incomplete,')
})

it.each([
  ['t1', 'NaN'], ['t2', 'Infinity'], ['t3', '-Infinity'], ['t4', 'invalid'], ['t5', ' '],
  ['format', '-1'], ['stale', '1.5'], ['extra', 'NaN'],
])('rejects invalid %s values in a complete CSV', (column, value) => {
  const sheet = run(false)
  sheet.update({ kind: 'end' })
  const lines = sheet.exportCsv(false).split('\n')
  const fields = lines[1]!.split(',')
  fields[lines[0]!.split(',').indexOf(column)] = value
  lines[1] = fields.join(',')
  incomplete(lines.join('\n'))
})

it('keeps the playback clock origin across samples for a delayed VAD event', async () => {
  const f = await audioFixture()
  await f.finishAudio()
  await f.finishWindow()
  expect(f.sheet.rows).toHaveLength(2)
  f.sheet.update({ kind: 'previous', turn: 1, audioStartMs: 0 })
  f.sheet.update({ kind: 'format', turn: 1 })
  f.sheet.update({ kind: 'previous', turn: 2, audioStartMs: 6000 })
  f.sheet.update({ kind: 'stale', turn: 2 })
  expect(f.sheet.rows[0]?.format).toBe(1)
  expect(f.sheet.rows[1]?.format).toBeUndefined()
  expect(f.sheet.rows[1]?.stale).toBe(1)
  f.controller.abort()
  await f.result
})

it('rejects swapped repeats even when the expected question indices still match', () => {
  const sheet = run(true)
  sheet.rows[0]!.t4 = sheet.rows[0]!.t0 + 5000
  sheet.update({ kind: 'end' })
  const lines = sheet.exportCsv(true).split('\n')
  expect(lines[1]!.split(',')[0]).toBe(lines[12]!.split(',')[0])
  const first = lines[1]!
  lines[1] = lines[12]!
  lines[12] = first
  incomplete(lines.join('\n'))
})

it('rejects identical T0 timestamps on both export and import', () => {
  const sheet = run(false)
  sheet.rows[1]!.t0 = sheet.rows[0]!.t0
  sheet.update({ kind: 'end' })
  expect(sheet.exportCsv(false)).toContain(',incomplete,')
  incomplete(csv(sheet.rows, true))
})
