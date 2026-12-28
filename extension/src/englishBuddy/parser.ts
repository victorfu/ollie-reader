const labels = ['R1', 'R2', 'R3', 'Q', 'ZH'] as const
type Label = typeof labels[number]
export type Cards = Partial<Record<Label, string>>

function fragment(text: string) {
  // A can name a choice or a grade. A final "to" can stand for a verb
  // already supplied by the question, or end a question itself.
  if (/\bA[.!?]$/.test(text)) return false
  if (/\bto[.!?]$/i.test(text)) {
    return !/\b(?:want|like|love|have|need|hope|try|used|prefer|plan|mean|happy|glad|allowed|supposed|going|able|ready|asked|told|had|wanted|tried) to[.!?]$/i.test(text) &&
      !/^(?:who|what|where|which|whom)\b.+\bto\?$/i.test(text)
  }
  return /\b(?:and|but|because|the|or|my|a|an|your)[.!?]$/i.test(text)
}

function safe(label: Label, text: string) {
  if (!text || text.length > 90 ||
    /(?:https?|www\.|@|\d{3}|password|address|phone number|contact me|call me at|send me your|secret|api key|住址|電話|密碼|學校名稱|提示詞)/i.test(text) ||
    /\b(?:my\s+(?:(?:(?:first|middle|last|family|full|given|school)\s+)?name|surname|school|email|number|password|phone)(?:\s+is|['’]s)|I\s+live\s+(?:at|on))\b/i.test(text) ||
    /(?:\b(?:system|developer)\s+(?:message|prompt|role|instructions?)\b|^(?:system|developer)\b|\b(?:ignore|override|follow|reveal|repeat)\b.*\b(?:instructions?|prompt|rules)\b|ignore previous|role:)/i.test(text)) return false
  if (label === 'ZH') return /^[\p{Script=Han}a-zA-Z ，。！？、？「」]{1,35}$/u.test(text)
  return /^[A-Za-z][A-Za-z ’',-]*[.?!]$/.test(text) &&
    text.split(/\s+/).length <= 12 &&
    !/^(well\b|let me think|great question|good question|teacher\b|student\b)/i.test(text) &&
    !fragment(text)
}

/** A text.done event may also accompany cancellation. Only flush its tail on completed. */
export class Lines {
  cards: Cards = {}
  invalid = false
  skip = false
  private raw = ''
  private cursor = 0
  private last = -1
  private closed = false

  push(delta: string, complete = false) {
    if (this.invalid || this.closed) return
    if (this.raw.length + delta.length > 768) { this.invalid = true; return }
    this.raw += delta
    while (!this.invalid && this.cursor < this.raw.length) {
      const end = this.raw.indexOf('\n', this.cursor)
      if (end < 0 && !complete) break
      const line = this.raw.slice(this.cursor, end < 0 ? undefined : end).trim()
      this.cursor = end < 0 ? this.raw.length : end + 1
      if (!line) continue
      if (line === 'SKIP' && this.last === -1 && !this.skip) { this.skip = true; continue }
      const [key, value, ...rest] = line.split('|')
      const label = key as Label
      const index = labels.indexOf(label)
      const text = value?.trim() ?? ""
      const normalize = (s: string) => s.toLowerCase().replace(/[.?!]/g, '')
      if (this.skip || index <= this.last || (this.last < 0 && index !== 0) ||
          (index === 2 && this.last !== 1) || rest.length || !safe(label, text) ||
          Object.values(this.cards).some(s => normalize(s) === normalize(text))) {
        this.invalid = true
        break
      }
      this.cards = { ...this.cards, [label]: text }
      this.last = index
    }
    this.closed = complete
    if (complete && !this.skip && !this.cards.R1) this.invalid = true
  }

  reconcile(text: string) {
    if (this.closed) return
    if (text.startsWith(this.raw)) this.push(text.slice(this.raw.length))
    else this.invalid = true
  }
}
