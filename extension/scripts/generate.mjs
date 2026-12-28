import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { samples } from '../fixtures/questions.ts'

mkdirSync('public/audio', { recursive: true })
for (const [i, [text]] of samples.entries()) {
  const path = `public/audio/${i}.wav`
  execFileSync('say', ['-v', ['Samantha', 'Daniel', 'Karen'][i % 3], '-r', String([145, 165, 185][i % 3]),
    '-o', path, '--data-format=LEI16@24000', text])
  const wav = readFileSync(path)
  const data = wav.indexOf('data')
  if (data < 0) throw Error('Expected WAVE data')
  let end = data + 8 + wav.readUInt32LE(data + 4)
  while (end > data + 8 && Math.abs(wav.readInt16LE(end - 2)) < 100) end -= 2
  if (end < data + 4800) throw Error(`No speech in fixture ${i}`)
  wav.writeUInt32LE(end - 8, 4)
  wav.writeUInt32LE(end - data - 8, data + 4)
  writeFileSync(path, wav.subarray(0, end))
}
