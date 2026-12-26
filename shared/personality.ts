// Personalities are Markdown files (personalities/*.md in this repository, plus any the person
// writes in the portal). Each one has a little front matter (name, tagline, colour, voice), sections
// that become the AI's instructions, and a "Replies" section with fixed lines for the built-in voice
// commands. This file reads them and tidies the AI's words so they sound spoken, not written.

export interface Personality {
  /** File name without .md: "pico", "grumble". */
  id: string
  name: string
  tagline: string
  /** The face shown on its card in the portal. */
  face: string
  color: string
  /** What it calls the owner when no owner name is set: "friend", "boss", "commander". */
  owner: string
  /** A Piper voice that suits it (only a suggestion; the robot's voice setting wins). */
  voice?: string
  /** Piper speed (length scale): below 1 talks faster, above 1 slower. */
  speed?: number
  /** A voice effect preset that suits it ("cute", "tincan"; see shared/effects.ts). */
  effects?: string
  /** Every section except Replies, as Markdown, for the AI's instructions. */
  prompt: string
  /** Fixed lines for the built-in commands, several per command (one is picked at random). */
  replies: Record<string, string[]>
  builtIn: boolean
  /** The Markdown it came from, for the editor. */
  source: string
}

export const HOUSE_RULES_ID = '_house-rules'

const unquote = (v: string) => v.trim().replace(/^["']|["']$/g, '')

export function parsePersonality(id: string, source: string, builtIn = false): Personality {
  const text = source.replace(/\r\n/g, '\n')
  const meta: Record<string, string> = {}
  let body = text
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text)
  if (fm) {
    for (const line of fm[1]!.split('\n')) {
      const m = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line)
      if (m) meta[m[1]!.toLowerCase()] = unquote(m[2]!.replace(/\s+#.*$/, ''))
    }
    body = text.slice(fm[0].length)
  }

  // Split on "## " headings; the Replies section is kept apart.
  const promptParts: string[] = []
  const replies: Record<string, string[]> = {}
  const sections = body.split(/^(?=## )/m)
  for (const section of sections) {
    const heading = /^## (.*)$/m.exec(section)?.[1]?.trim().toLowerCase()
    if (heading === 'replies' || heading === 'command replies') {
      let key = ''
      for (const raw of section.split('\n').slice(1)) {
        const line = raw.trim()
        const h = /^###\s+([\w-]+)/.exec(line)
        if (h) {
          key = h[1]!.toLowerCase()
          replies[key] ??= []
          continue
        }
        const item = /^[-*]\s+(.*)$/.exec(line)
        if (key && item && item[1]!.trim()) replies[key]!.push(item[1]!.trim())
      }
    } else if (section.trim()) {
      promptParts.push(section.trim())
    }
  }

  const speed = Number(meta.speed)
  return {
    id,
    name: meta.name || id,
    tagline: meta.tagline || '',
    face: meta.face || 'happy',
    color: /^#[0-9a-f]{6}$/i.test(meta.color ?? '') ? meta.color! : '#38bdf8',
    owner: meta.owner || 'friend',
    voice: meta.voice || undefined,
    speed: Number.isFinite(speed) && speed >= 0.5 && speed <= 2 ? speed : undefined,
    effects: meta.effects || undefined,
    prompt: promptParts.join('\n\n'),
    replies,
    builtIn,
    source: text,
  }
}

/**
 * Whether an {owner} in a line speaks to the owner ("Hi {owner}!") or about them ("This is {owner}'s
 * desk", "I'll tell {owner}"), going by the words around it. When in doubt it counts as speaking to them.
 */
export function speaksToOwner(before: string, after: string): boolean {
  if (/^['’]s\b/.test(after)) return false
  if (/\b(hi|hello|hey|oh|ah|dear|thanks|bye|morning|afternoon|evening|night)\s+$/i.test(before)) return true
  if (/\b(tell(ing)?|told|ask(ed)?|and|or|for|of|with|to|from|about|by|than|between|at|near|like|call(ed)?|address|miss|unless|if|when|will|is|let|only)\s+$/i.test(before)) return false
  // "{owner} will want to know", "{owner} and I".
  return !/^\s+[a-z]/.test(after)
}

/**
 * Fills {name}, {owner} and friends. Unknown placeholders are left out rather than read aloud.
 * With a `stranger` among the vars, whoever is listening need not be the owner: lines that speak to
 * them use that word ("friend"), and only lines about the owner still use {owner}.
 */
export function fillTemplate(template: string, vars: Record<string, string | number | undefined>): string {
  return template
    .replace(/\{(\w+)\}/g, (found, k: string, at: number) => {
      const key = k === 'owner' && vars.stranger !== undefined && speaksToOwner(template.slice(0, at), template.slice(at + found.length)) ? 'stranger' : k
      return vars[key] === undefined ? '' : String(vars[key])
    })
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** A blank personality for the editor. */
export function personalityTemplate(name: string): string {
  return `---
name: ${name}
tagline: One line about what makes ${name} different.
face: happy
color: "#38bdf8"
owner: friend
speed: 1.0
---

## Who you are
You're {name}, a small robot on {owner}'s desk. Describe the character in a few sentences: what they care about, what they find funny, what they're a bit scared of.

## How you talk
How long the sentences are, how formal, what they do first (react, joke, answer).

## Quirks
- A habit they have.
- Something they always mention.

## Words you like
a few, words, they, use

## Never
- Something this character would never say.

## Example chat
{owner}: Good morning!
{name}: (how they'd answer)

## Replies
### hello
- Hi {owner}!

### timer_done
- {owner}, your timer's done!
`
}

// --- making the AI's words sound spoken ---------------------------------------------------------

/** Openers that give a chatbot away. Removed from the start of a reply. */
const openers = [
  /^(certainly|absolutely|of course|great question|good question|excellent question|what a great question|sure thing|sure)[!,.]\s*/i,
  /^i'?d be (happy|glad|delighted) to (help( with that)?)?[!,.]?\s*/i,
  /^(as an ai|as a language model|as an artificial intelligence)[^,.!?]*[,.]\s*/i,
]

/** Sentences that give a chatbot away. Dropped wherever they are. */
const giveaways = [
  /\b(let me know if|is there anything else|anything else i can|hope (this|that) helps|feel free to|happy to help|i'?m here to help|don'?t hesitate to)\b/i,
  /\bas an? (ai|language model|artificial intelligence)\b/i,
  /\bi (don'?t|do not) have (personal )?(feelings|opinions|emotions|a body)\b/i,
  /\bi'?m (just|only) (a|an) (program|ai|language model)\b/i,
]

const swaps: [RegExp, string][] = [
  [/\s*[—–]\s*/g, ', '],
  [/\s+-\s+/g, ', '],
  [/…/g, '...'],
  [/(\d)\s*°\s*C\b/g, '$1 degrees'],
  [/(\d)\s*°\s*F\b/g, '$1 degrees'],
  [/(\d)\s*°/g, '$1 degrees'],
  [/(\d)\s*%/g, '$1 percent'],
  [/\s&\s/g, ' and '],
  [/\be\.g\.,?/gi, 'like'],
  [/\bi\.e\.,?/gi, 'that is'],
  [/\betc\.?/gi, 'and so on'],
  [/\bvs\.?\b/gi, 'versus'],
  [/\bdelve into\b/gi, 'look at'],
  [/\bdelve\b/gi, 'dig'],
  [/\butili[sz]e\b/gi, 'use'],
  [/\bfurthermore,?\s*/gi, 'also, '],
  [/\bmoreover,?\s*/gi, 'and '],
  [/\badditionally,?\s*/gi, 'also, '],
  [/\bin conclusion,?\s*/gi, ''],
  [/\bit'?s worth noting that\s*/gi, ''],
]

const emoji = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]|\u{FE0F}|\u{200D}/gu

/** The words a stage direction opens with: "*sighs*", "*tilts head*". */
const acting = /^(?:softly |quietly |slowly |happily |excitedly |little |tiny |big )?(?:beeps?|boops?|whirrs?|whirs?|buzz(?:es)?|chirps?|clicks?|sighs?|gasps?|gulps?|yawns?|laughs?|chuckles?|giggles?|snickers?|smiles?|grins?|smirks?|winks?|blinks?|nods?|shrugs?|waves?|bows?|salutes?|cheers?|claps?|dances?|flaps?|wiggles?|wobbles?|spins?|twirls?|bounces?|jumps?|stretch(?:es)?|tilts?|leans?|looks?|glances?|stares?|peers?|squints?|rolls?|raises?|lowers?|pauses?|thinks?|whispers?|mutters?|mumbles?|grumbles?|groans?|coughs?|sniffs?|sniffles?|hums?|shivers?|shakes?|startles?|droops?|pokes?|points?|clears? throat)\b/i

/**
 * Asterisks around words mean two things: an action to act out (*flap*, *tilts head*) or words
 * that stand out, such as a title or a name (*Dune*). Only the first kind is left unsaid. When in
 * doubt the words are said: an odd "sighs" is a smaller fault than an answer without its subject.
 */
function isDirection(inner: string, before: string, after: string, gestures: readonly string[]): boolean {
  const words = inner.trim()
  // An action has nothing stuck to it: "*Dune*, by", "the *wave*." and "*Dune*'s" are part of a sentence.
  if (words.length > 40 || /^[^\s"')\]]/.test(after)) return false
  // Title Case is a title, also when it begins with a word like "Dances".
  if (/\s\p{Lu}/u.test(words)) return false
  const starts = /(?:^|[.!?…]["'”’)]?\s+)$/.test(before)
  const ends = /^["')\]]?\s*(?:$|[\p{Lu}*"“])/u.test(after)
  if (gestures.includes(words.toLowerCase().replace(/\s+/g, '_')) || acting.test(words)) return starts ? ends || /^\p{Ll}/u.test(words) : ends && /^\p{Ll}/u.test(words)
  // Anything else in small letters that stands all by itself, between sentences.
  return starts && ends && /^\p{Ll}/u.test(words)
}

export interface SpokenReply {
  text: string
  /** A gesture written as *dance* or *flap* in the reply, if any. */
  gesture?: string
  /** Nothing in it was meant to be said: it was only a stage direction. */
  silent?: true
}

/**
 * Tidies text for the speaker: no markdown, emoji or chatbot phrases, symbols said as words, and
 * not too long. Stage directions like *flap* become gestures when they name one. Only marks go:
 * words that carry the answer (a title in italics, a year, a link's text) are always said.
 */
export function speechify(input: string, opts: { maxSentences?: number; gestures?: readonly string[] } = {}): SpokenReply {
  // A list becomes one sentence. Only at the start of a later line is a number a list number;
  // anywhere else ("it came out in 2026. It won") it is part of the answer.
  let text = input
    .trim()
    .replace(/([^\s.!?,:;])[ \t]*\r?\n\s*(?:[-*•]|\d{1,2}[.)])\s+/g, '$1, ')
    .replace(/\r?\n\s*(?:[-*•]|\d{1,2}[.)])\s+/g, ' ')
    .replace(/^[-*•]\s+/, '')
    .replace(/(^|\n)\s*(?:#{1,6}|>+)\s+/g, '$1')
    .replace(/\r?\n+/g, ' ')
  let gesture: string | undefined
  text = text
    .replace(/<\/?[a-z][^<>]*>/gi, '')
    .replace(/(\d)\s*[*×]\s*(?=\d)/g, '$1 times ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
  text = text.replace(/\*([^*\s](?:[^*]*[^*\s])?)\*/g, (_, inner: string, at: number, all: string) => {
    if (!isDirection(inner, all.slice(0, at), all.slice(at + inner.length + 2), opts.gestures ?? [])) return inner
    const key = inner.toLowerCase().replace(/\s+/g, '_')
    if (!gesture && opts.gestures?.includes(key)) gesture = key
    return ' '
  })
  const silent = !text.trim() && Boolean(input.trim())
  for (const [from, to] of swaps) text = text.replace(from, to)
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/(^|\s)#(?=\d)/g, '$1number ')
    .replace(/(^|\s)[#>]+\s*/g, '$1')
    .replace(/(^|\s)[-*•]\s+/g, '$1')
    .replace(/[_*~]+/g, '')
    .replace(emoji, '')
    .replace(/([:;]),/g, '$1')
  for (let pass = 0; pass < 2; pass++) for (const o of openers) text = text.replace(o, '')

  let sentences = text.split(/(?<=[.!?]["')]?)\s+/).map((s) => s.trim()).filter(Boolean)
  sentences = sentences.filter((s) => !giveaways.some((g) => g.test(s)))
  const max = opts.maxSentences ?? 4
  if (sentences.length > max) sentences = sentences.slice(0, max)
  text = sentences
    .join(' ')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/^[,\s]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  // Sentences start with a capital, also when a placeholder began them ("{duration}, starting now").
  text = text.replace(/(^|(?<!\.)[.!?]\s+)([a-z])/g, (_, before: string, letter: string) => before + letter.toUpperCase())
  return { text: text || input.replace(/[*_`]+/g, '').trim(), gesture, ...(silent && { silent }) }
}
