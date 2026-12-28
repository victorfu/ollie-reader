// USD per million tokens. https://developers.openai.com/api/docs/pricing
export const rates = {
  asOf: '2026-12-28', model: 'gpt-realtime-2.1-mini',
  text: 0.60, audio: 10, cachedText: 0.06, cachedAudio: 0.30, output: 2.40,
  // Illustrative conversion, not a live bank quote.
  twd: 32, warn: 0.50, pause: 1,
}
export interface Usage {
  input_token_details?: {
    text_tokens?: number; audio_tokens?: number; cached_tokens?: number
    cached_tokens_details?: { text_tokens?: number; audio_tokens?: number }
  }
  output_tokens?: number
  output_token_details?: { text_tokens?: number; audio_tokens?: number; reasoning_tokens?: number }
}

function outputTokens(usage?: Usage) {
  // The aggregate already includes reasoning. Only reconstruct a missing
  // aggregate when both components are known, including an explicit zero.
  if (usage?.output_tokens != null) return usage.output_tokens
  const { text_tokens: text, reasoning_tokens: reasoning } = usage?.output_token_details ?? {}
  if (text == null || reasoning == null || !Number.isSafeInteger(text) || text < 0 ||
      !Number.isSafeInteger(reasoning) || reasoning < 0) return undefined
  return text + reasoning
}

export function meter(model: string, pause = rates.pause) {
  const seen = new Set<string>()
  // One dollar per million tokens is 1,000 nanodollars per token. Accumulate
  // integer charges so ten $0.10 responses reach the $1 threshold exactly.
  const nanos = (price: number) => Math.round(price * 1000)
  let spent = 0
  const totals = { count: 0, text: 0, audio: 0, cachedText: 0, cachedAudio: 0, output: 0,
    usd: 0, incomplete: model !== rates.model, warn: false, pause: false }
  return {
    totals,
    add(id: string, usage?: Usage) {
      if (!id || seen.has(id)) return false
      seen.add(id)
      totals.count++
      const input = usage?.input_token_details
      const cache = input?.cached_tokens_details ?? (input?.cached_tokens === 0 ? { text_tokens: 0, audio_tokens: 0 } : undefined)
      const output = outputTokens(usage)
      const [t, a, ct, ca, o] = [input?.text_tokens, input?.audio_tokens,
        cache?.text_tokens, cache?.audio_tokens, output].map(n => n ?? NaN) as [number, number, number, number, number]
      if (![t, a, ct, ca, o].every(n => Number.isSafeInteger(n) && n >= 0) ||
        ct > t || ca > a || (input?.cached_tokens != null && input.cached_tokens !== ct + ca) ||
        usage?.output_token_details?.audio_tokens) {
        totals.incomplete = true
        return true
      }
      totals.text += t
      totals.audio += a
      totals.cachedText += ct
      totals.cachedAudio += ca
      totals.output += o
      if (model === rates.model) {
        spent += (t - ct) * nanos(rates.text) + (a - ca) * nanos(rates.audio) +
          ct * nanos(rates.cachedText) + ca * nanos(rates.cachedAudio) + o * nanos(rates.output)
        totals.usd = spent / 1e9
        totals.warn = totals.usd >= rates.warn
        totals.pause = totals.usd >= pause
      }
      return true
    },
  }
}
export type Totals = ReturnType<typeof meter>['totals']
