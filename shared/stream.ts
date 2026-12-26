// Reading the AI's answer while it is still being written. The answer is JSON ({"expression": ...,
// "say": "..."}); the words in "say" are handed on a sentence at a time, so the robot can start
// talking after the first sentence instead of after the last.

/** Where a sentence ends: after . ! or ? (and a closing quote), before a space. */
const sentenceEnd = /([.!?]+["')\]]?)\s+/g

/**
 * Collects text as it arrives and gives back whole sentences. Very short ones ("Oh.", "Right.")
 * are kept with the sentence after them, so the voice doesn't stop and start.
 */
export class SentenceCutter {
  private pending = ''
  private readonly min: number
  constructor(min = 24) {
    this.min = min
  }

  /** More text: the sentences that are now complete. */
  push(text: string): string[] {
    this.pending += text
    const out: string[] = []
    let from = 0
    sentenceEnd.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = sentenceEnd.exec(this.pending))) {
      const end = m.index + m[1]!.length
      const sentence = this.pending.slice(from, end).trim()
      // "3.5 degrees" and "e.g. this" are not ends; neither is a sentence that is too short to stand alone.
      const number = /\d\.$/.test(sentence) && /^\d/.test(this.pending.slice(sentenceEnd.lastIndex))
      const short = /\b(?:mr|mrs|ms|dr|st|vs|etc|e\.g|i\.e)\.$/i.test(sentence)
      // "Three to try:\n1. Dune": the number belongs to what comes after it.
      const listed = /\n\s*\d{1,2}\.$/.test(sentence)
      if (sentence.length < this.min || number || short || listed) continue
      out.push(sentence)
      from = sentenceEnd.lastIndex
    }
    this.pending = this.pending.slice(from)
    return out
  }

  /** The end: whatever is left is the last sentence. */
  flush(): string[] {
    const rest = this.pending.trim()
    this.pending = ''
    return rest ? [rest] : []
  }
}

/** A finished text as the pieces it would be spoken in. */
export function spokenPieces(text: string, min = 24): string[] {
  const cutter = new SentenceCutter(min)
  return [...cutter.push(`${text} `), ...cutter.flush()]
}

const escapes: Record<string, string> = { n: '\n', t: '\t', r: '', b: '', f: '', '"': '"', '\\': '\\', '/': '/' }

export interface ReplyParts {
  expression?: string
  chest?: string
  gesture?: string
  /** What to put on its screen (one of its facts, or a figure). */
  screen?: string
  /** The "actions" array, once all of it has arrived. */
  actions?: unknown[]
}

/**
 * Follows a JSON object as it streams in, and reports its short fields as they complete and the
 * text of "say" as it grows. It copes with the fields in any order.
 */
export class ReplyReader {
  private buffer = ''
  private sayFrom = -1
  private sayRead = 0
  private sayDone = false
  private said = ''
  parts: ReplyParts = {}

  /** More of the answer: the new words of "say", if any arrived. */
  push(delta: string): string {
    this.buffer += delta
    this.readParts()
    if (this.sayFrom < 0) {
      const m = /"say"\s*:\s*"/.exec(this.buffer)
      if (!m) return ''
      this.sayFrom = m.index + m[0].length
      this.sayRead = this.sayFrom
    }
    if (this.sayDone) return ''
    let out = ''
    let i = this.sayRead
    const b = this.buffer
    while (i < b.length) {
      const c = b[i]!
      if (c === '"') {
        this.sayDone = true
        i++
        break
      }
      if (c !== '\\') {
        out += c
        i++
        continue
      }
      // An escape that hasn't fully arrived waits for the next piece.
      if (i + 1 >= b.length) break
      const e = b[i + 1]!
      if (e === 'u') {
        if (i + 6 > b.length) break
        const code = Number.parseInt(b.slice(i + 2, i + 6), 16)
        out += Number.isNaN(code) ? '' : String.fromCharCode(code)
        i += 6
      } else {
        out += escapes[e] ?? e
        i += 2
      }
    }
    this.sayRead = i
    this.said += out
    return out
  }

  private readParts() {
    for (const key of ['expression', 'chest', 'gesture'] as const) {
      if (this.parts[key] !== undefined) continue
      const m = new RegExp(`"${key}"\\s*:\\s*"([\\w-]*)"`).exec(this.buffer)
      if (m) this.parts[key] = m[1]
    }
    if (this.parts.screen === undefined) {
      const m = /"screen"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(this.buffer)
      if (m) {
        try {
          this.parts.screen = JSON.parse(m[1]!) as string
        } catch {
          this.parts.screen = ''
        }
      }
    }
    if (this.parts.actions === undefined) {
      const start = /"actions"\s*:\s*\[/.exec(this.buffer)
      if (start) {
        const from = start.index + start[0].length - 1
        const end = closing(this.buffer, from)
        if (end > 0) {
          try {
            this.parts.actions = JSON.parse(this.buffer.slice(from, end + 1)) as unknown[]
          } catch {
            this.parts.actions = []
          }
        }
      }
    }
  }

  /** True once the words have started: everything written before them has arrived. */
  get started(): boolean {
    return this.sayFrom >= 0
  }

  /** Everything said so far. */
  get say(): string {
    return this.said
  }

  /** The whole answer as it was sent, for the fallback parser. */
  get raw(): string {
    return this.buffer
  }
}

/** The index of the bracket that closes the one at `from`, or -1 while it hasn't arrived. */
function closing(text: string, from: number): number {
  let depth = 0
  let inString = false
  for (let i = from; i < text.length; i++) {
    const c = text[i]!
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '[' || c === '{') depth++
    else if (c === ']' || c === '}') {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}
