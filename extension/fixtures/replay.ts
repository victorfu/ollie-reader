import { samples } from './questions.ts'
import type { RealtimeEvent } from '../src/englishBuddy/turns.ts'

export function replay(index: number, id: string, send: (event: RealtimeEvent) => void) {
  const [, ...options] = samples[index]!
  const text = options.map((line, i) => 'R' + (i + 1) + '|' + line + '\n').join('') || 'SKIP'
  send({ type: 'input_audio_buffer.speech_started', item_id: id })
  send({ type: 'input_audio_buffer.speech_stopped', item_id: id })
  send({ type: 'response.created', response: { id } })
  for (const delta of text.match(/.{1,7}/gs) ?? []) {
    send({ type: 'response.output_text.delta', response_id: id, delta })
  }
  send({ type: 'response.output_text.done', response_id: id, text })
  send({ type: 'response.done', response: { id, status: 'completed', usage: {
    input_token_details: { text_tokens: 80, audio_tokens: 55, cached_tokens_details: { text_tokens: 10, audio_tokens: 0 } },
    output_tokens: 30,
  } } })
}
