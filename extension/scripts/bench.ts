import { readFileSync } from 'node:fs'
import { sequence } from '../fixtures/questions.ts'
import { replay } from '../fixtures/replay.ts'
import { createScoreSheet, csvHeader, matchesRun, summarize } from '../fixtures/metrics.ts'
import { turns } from '../src/englishBuddy/turns.ts'

const file = process.argv[2]
function fake(full: boolean) {
  const sheet = createScoreSheet()
  let t = 0
  const accept = turns('mock', event => {
    sheet.update(event)
    if (event.kind === 'cards') sheet.paint(event.turn, event.cards, t)
  }, 1, () => t)
  for (const index of sequence(full)) {
    sheet.update({ kind: 'sample', index, t0: t })
    replay(index, String(sheet.rows.length), e => { t += 10; accept(e) })
    t += 5000
  }
  return sheet.rows
}
if (!file) {
  for (const full of [false, true]) {
    const rows = fake(full)
    console.log('MOCK clock only', full ? { first: summarize(rows.slice(0, 1)), warm: summarize(rows.slice(1)) } : summarize(rows))
  }
} else {
  const [header, ...lines] = readFileSync(file, 'utf8').trim().split(/\r?\n/)
  const rows = lines.map(line => {
    // R1 is the last field and may contain commas. Read only the preceding fields.
    const fields = line.split(',', 12)
    const [index, t0, t1, t2, t3, t4, t5, format, stale, extra] = fields.map(f => f ? Number(f) : undefined)
    if (index == null || !Number.isInteger(index) || t0 == null || !Number.isFinite(t0)) throw Error('Invalid CSV')
    return { index, t0, t1, t2, t3, t4, t5, format, stale, extra, score: fields[10], status: fields[11] }
  })
  if (header !== csvHeader || rows.some(row => row.status !== 'complete') ||
      !(matchesRun(rows, false) || matchesRun(rows, true))) {
    console.error('Incomplete or unverifiable run. Check run_status, sample order and T0. No acceptance metrics generated.')
    process.exitCode = 1
  } else {
    console.log({ first: summarize(rows.slice(0, 1)), warm: summarize(rows.slice(1)), all: summarize(rows) })
  }
}
