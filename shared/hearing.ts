// Making sense of what the microphone and Whisper hand over. A small mic in a plastic body gets
// words that sound right but are spelled wrong ("what's the whether", "set a time or for to
// minutes"), and the robot's own name comes back as Peco, Pekoe or Tico. Nothing here guesses at
// meaning: it only finds the spelling that a built-in command expects for the same sounds.

/**
 * How a word sounds, roughly: its consonants, with the ones people mix up folded together
 * ("weather", "whether" and "wether" are all WTR; "night" and "knight" are NT).
 */
export function soundKey(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z]/g, '')
  if (!w) return ''
  w = w
    .replace(/^kn/, 'n')
    .replace(/^gn/, 'n')
    .replace(/^wr/, 'r')
    .replace(/^ps/, 's')
    .replace(/^x/, 's')
    .replace(/mb$/, 'm')
    .replace(/ough/g, '')
    .replace(/igh/g, '')
    .replace(/eigh/g, '')
    .replace(/augh/g, '')
    .replace(/gh/g, '')
    .replace(/gn/g, 'n')
    .replace(/ph/g, 'f')
    .replace(/tch/g, 'x')
    .replace(/sch/g, 'sk')
    .replace(/ch/g, 'x')
    .replace(/sh/g, 'x')
    .replace(/th/g, 't')
    .replace(/ck/g, 'k')
    .replace(/dg(?=[eiy])/g, 'j')
    .replace(/qu/g, 'kw')
    .replace(/x/g, (_, i: number) => (i === 0 ? 'x' : 'ks'))
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/z/g, 's')
    .replace(/d/g, 't')
    .replace(/v/g, 'f')
    .replace(/h/g, '')
    // A "w" or "y" after a vowel is part of the vowel ("snews", "day").
    .replace(/([aeiou])[wy]/g, '$1')
    .replace(/(?!^)y/g, '')
    .replace(/[aeiou]/g, '')
    .replace(/(.)\1+/g, '$1')
  return w.toUpperCase()
}

/** A whole sentence as one run of sounds, so "to day" and "today" come out the same. */
export const soundOf = (text: string): string => text.split(/[\s-]+/).map(soundKey).join('')

/** How many single-letter changes turn one word into the other. */
export function distance(a: string, b: string, max = 99): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      row.push(v)
      if (v < best) best = v
    }
    if (best > max) return max + 1
    prev = row
  }
  return prev[b.length]!
}

/** True when a word is plausibly this name, misheard: "Peco", "Pekoe", "Piko" and "Tico" for "Pico". */
export function soundsLikeName(word: string, name: string): boolean {
  const w = word.toLowerCase().replace(/[^a-z]/g, '')
  const n = name.toLowerCase().replace(/[^a-z]/g, '')
  if (!w || n.length < 3 || w.length < 3) return false
  if (w === n) return true
  if (Math.abs(w.length - n.length) > 2) return false
  // The same sounds, or one letter out (as long as it still starts or ends the same way).
  if (soundKey(w) === soundKey(n) && distance(w, n) <= 3) return true
  return n.length >= 4 && distance(w, n) === 1 && (w[0] === n[0] || w.slice(1) === n.slice(1))
}

const leadIn = /^(?:(?:hey|hi|hay|hello|okay|ok|oi|yo|eh|a|ah|oh|uh|um|so|and)[,.!]?\s+)*/i

/**
 * Takes a misheard robot name off the front or the end ("Hey Pekoe, what's the time?", "Thanks,
 * Peko") and puts the real one there, so everything after this sees the name it knows.
 */
export function fixName(text: string, robotName: string): string {
  const name = robotName.trim()
  if (!name || name.includes(' ')) return text
  let t = text.trim()
  const lead = leadIn.exec(t)![0]
  const first = /^([\w'-]+)([,.!?]?)(\s+|$)/.exec(t.slice(lead.length))
  // "A Pico, what time is it": a stray sound in front of the name.
  if (first && first[1]!.toLowerCase() === name.toLowerCase() && /^(?:a|ah|eh|hay|uh|oh)[,.!]?\s+$/i.test(lead)) return `${name}, ${t.slice(lead.length + first[0].length)}`.trim()
  // Only a word set apart as a name: followed by a comma, or right after "hey".
  if (first && first[1]!.toLowerCase() !== name.toLowerCase() && soundsLikeName(first[1]!, name) && (first[2] || /\b(hey|hi|hay|okay|ok|oi|yo|a)[,.!]?\s+$/i.test(lead))) {
    t = `${name}${first[2] || ','} ${t.slice(lead.length + first[0].length)}`.trim()
  }
  const last = /(^|[\s,])([\w'-]+)([.!?]*)$/.exec(t)
  if (last && last[2]!.toLowerCase() !== name.toLowerCase() && soundsLikeName(last[2]!, name) && /[,]\s*$/.test(t.slice(0, last.index + last[1]!.length))) {
    t = `${t.slice(0, last.index + last[1]!.length)}${name}${last[3]}`
  }
  return t
}

export interface Correction {
  /** What it keeps hearing: "pekoe", "shiv on". */
  heard: string
  /** What was meant: "Pico", "Siobhan". */
  meant: string
}

/**
 * What went wrong between the sentence as it was heard and as it was said: the smallest run of words
 * that differs. A very short word is taken with a neighbour, because "to" means "two" only sometimes.
 * Null when nothing differs, or too much for a rule about words.
 */
export function mishearing(heard: string, said: string): Correction | null {
  const words = (s: string) => s.trim().split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')).filter(Boolean)
  const h = words(heard)
  const m = words(said)
  const same = (a?: string, b?: string) => a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase()
  let from = 0
  while (from < h.length && from < m.length && same(h[from], m[from])) from++
  let end = 0
  while (end < h.length - from && end < m.length - from && same(h[h.length - 1 - end], m[m.length - 1 - end])) end++
  if (from === h.length && from === m.length) return null
  const part = () => ({ heard: h.slice(from, h.length - end).join(' '), meant: m.slice(from, m.length - end).join(' ') })
  // Something that was left out, or a word of a letter or three: its neighbours come along.
  while (!part().heard || !part().meant || part().heard.length <= 3) {
    if (from > 0) from--
    else if (end > 0) end--
    else break
  }
  const fix = part()
  return fix.heard && fix.meant && fix.heard.length <= 60 && fix.meant.length <= 60 && fix.heard.split(' ').length <= 6 ? fix : null
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The owner's own list of "when you hear X, I said Y", applied to whole words. */
export function applyCorrections(text: string, corrections: Correction[] = []): string {
  let t = text
  for (const c of corrections) {
    const from = c.heard.trim()
    if (!from || !c.meant.trim()) continue
    t = t.replace(new RegExp(`(^|[^\\w'])${escapeRe(from).replace(/\s+/g, '\\s+')}(?=$|[^\\w'])`, 'gi'), (_, before: string) => before + c.meant.trim())
  }
  return t
}

// --- spellings a command expects ------------------------------------------------------------------

/** The words commands are built from. A word that sounds like one of these, but isn't, is put right. */
const structural = [
  'timer', 'timers', 'alarm', 'alarms', 'minute', 'minutes', 'second', 'seconds', 'hour', 'hours', 'remind', 'reminder', 'reminders', 'shopping', 'list',
  'cancel', 'volume', 'percent', 'tomorrow', 'today', 'tonight', 'weather', 'forecast', 'calendar', 'switch', 'count', 'music', 'song', 'mute', 'unmute',
  'snooze', 'sleep', 'louder', 'quieter', 'brighter', 'dimmer', 'joke', 'fact', 'story', 'riddle', 'quiz', 'dice', 'coin', 'stopwatch', 'focus', 'normal',
  'disturb', 'past', 'quarter', 'again', 'sunset', 'sunrise', 'umbrella', 'remember', 'night', 'morning', 'bright', 'loud', 'breathe', 'pause', 'next',
  'time', 'date', 'left', 'mind', 'hello', 'robot', 'flip', 'roll', 'play', 'brief', 'day', 'litre', 'ten', 'three', 'eight', 'nine', 'seven', 'eleven', 'twelve',
  'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'half', 'tell', 'one', 'two', 'four', 'five', 'six', 'fifteen', 'ninety', 'hundred', 'sing', 'goodbye', 'thanks', 'personality', 'briefing', 'reminded',
]
const structuralSet = new Set(structural)
const bySound = new Map<string, string>()
for (const w of structural) if (!bySound.has(soundKey(w))) bySound.set(soundKey(w), w)

/** Mishearings that sounds alone don't explain. */
const confusions: Record<string, string> = {
  yolk: 'joke', choke: 'joke', yoke: 'joke', ewe: 'you', newt: 'mute', moot: 'mute', paws: 'pause', kwiz: 'quiz', lowder: 'louder', watts: 'what\'s', watch: 'what',
  plain: 'playing', effect: 'a fact', ajoke: 'a joke', liter: 'litre', briefly: 'brief me', storey: 'story', fax: 'fact', dies: 'dice', die: 'dice',
  remembers: 'remember', lists: 'list', mourning: 'morning', buy: 'bye', necks: 'next', son: 'song', some: 'song', bride: 'bright', hullo: 'hello', hallo: 'hello',
  till: 'until', whats: 'what\'s', nevermind: 'never mind', goodnight: 'good night', coyne: 'coin', role: 'roll', disturbed: 'disturb', breath: 'breathe',
  mined: 'mind', remained: 'remind', remainders: 'reminders', council: 'cancel', lift: 'left', snews: 'snooze', knight: 'night', quite: 'quiet', times: 'time is',
  wether: 'weather', whether: 'weather', thyme: 'time', reign: 'rain', rein: 'rain', light: 'like', passed: 'past', chopping: 'shopping', lest: 'list', they: 'day',
}

const numberSound: Record<string, string> = { to: 'two', too: 'two', for: 'four', fore: 'four', ate: 'eight', won: 'one', tin: 'ten', free: 'three', tree: 'three', fife: 'five', sicks: 'six', nein: 'nine' }
const NUM = '(?:\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|forty five|fifty|sixty|ninety|half|quarter)'

/** Fixes that depend on the words around: "for to minutes", "count two ten", "at milk to the list". */
const inContext: [RegExp, string][] = [
  [new RegExp(`\\b(${Object.keys(numberSound).join('|')})(?= (?:and a half )?(?:minutes?|seconds?|hours?|mins?|percent|per cent|o'?clock|a ?m|p ?m)\\b)`, 'g'), '#num'],
  [new RegExp(`\\b(at|for|until|till|volume|brightness|from) (${Object.keys(numberSound).filter((w) => w !== 'for' && w !== 'to').join('|')})$`, 'g'), '$1 #num2'],
  [new RegExp(`\\bfour(?= ${NUM}\\b)`, 'g'), 'for'],
  [/\b(count|switch|go|back|listen|change|add \w+|put \w+) (two|too)\b(?! (minutes?|seconds?|hours?))/g, '$1 to'],
  [/\b(too|two) the\b/g, 'to the'],
  [/\b(remind me|i need|i have|i want|don'?t forget|time) too\b/g, '$1 to'],
  [/^(?:at|ad|and|had|ed|add it) (?=.+ (?:to|on) (?:the |my |our )?(?:shopping |to ?do |todo )?list$)/, 'add '],
  [/\b(shopping|to ?do|todo) lists$/, '$1 list'],
  [/^(set|start) (?:at|in|and|on) (?=(?:timer|alarm))/, '$1 a '],
  [/^(?:said|sat|sit|sent|sad|seth) (?=(?:a|an|the|my) )/, 'set '],
  [/^(?:which|witch|swish|switched) (?=(?:to|two|too) )/, 'switch '],
  [/\b(?<!is |was |does |did )it (?=(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|quarter)(?: (?:a ?m|p ?m|o'?clock|thirty|fifteen|forty five))?$)/, 'at '],
  [/^plain (?=music|some |the |my )/, 'play '],
  [/\bstore (?:he|e|y)\b/g, 'story'],
  [/^(?:brief|breed|breeze) with me$/, 'breathe with me'],
  [/\b(count (?:up |down )?(?:to|from)) (tin|won|ate|free|tree|fife|nein)$/, '$1 #n'],
  [/\bper cent\b/g, 'percent'],
  [/(\d) ?%/g, '$1 percent'],
  [/^(to|two) (loud|bright|dark|quiet)$/, 'too $2'],
  [/^(on|and|an) mute$/, 'unmute'],
  [/^by(?= |$)/, 'bye'],
  [/^good buy$/, 'goodbye'],
  [/\ba (larm|gain)\b/g, 'a$1'],
  [/\bwhat time is (?:at|in|it it)$/, 'what time is it'],
]

const neverJoin = new Set(['to do', 'to the', 'to a', 'for a', 'for the', 'a time', 'a day', 'a list', 'a song', 'a story', 'a fact', 'a joke', 'a coin', 'a dice', 'a quiz', 'a riddle', 'a timer', 'a second', 'a minute', 'an hour', 'the time', 'the date', 'the list', 'the day', 'to play', 'to count', 'to switch', 'to sleep', 'to mute', 'to cancel', 'i left', 'no time', 'my time', 'my day', 'my list', 'one day', 'to night'])

/** Words that were written with a capital in the middle of the sentence: names, which are left alone. */
function namesIn(original: string): Set<string> {
  const out = new Set<string>()
  original.split(/\s+/).forEach((raw, i) => {
    const w = raw.replace(/^[^\w']+|[^\w']+$/g, '')
    if (i > 0 && /^[A-Z][a-z]/.test(w)) out.add(w.toLowerCase())
  })
  return out
}

export interface Respelled {
  text: string
  /** Words that were changed, new to old, so a reminder's own words can be put back as they were said. */
  changed: Map<string, string>
}

/**
 * Other ways the same sounds could have been meant, most careful first. `t` is the lowercase,
 * punctuation-free sentence; `original` is what Whisper wrote, for telling names from words.
 */
export function respellings(t: string, original = t): Respelled[] {
  const names = namesIn(original)
  const out: Respelled[] = []
  const seen = new Set<string>([t])
  const offer = (text: string, changed: Map<string, string>) => {
    const tidy = text.replace(/\s+/g, ' ').trim()
    if (tidy && !seen.has(tidy)) {
      seen.add(tidy)
      out.push({ text: tidy, changed: new Map(changed) })
    }
  }

  // 0. The polite wrapping taken off: "do you know what time it is", "can you tell me what the date is".
  const bare = t
    .replace(/^(?:(?:do you know|can you tell me|could you tell me|would you tell me|tell me|i'?d like to know|i want to know|i wonder|any idea|do you happen to know|you can|go ahead and|i'?d like you to|i want you to|just|quickly|actually|right|now|okay so|and)\s+)+/, '')
    .replace(/\s+(?:a bit|a little|a little bit|a notch|a touch|a tad|slightly|again|then|already|for me|if you can|if you would|would you|will you|can you|could you|real quick|quickly)$/, '')
  const straight = bare.replace(/^(what|when|where|who|which \w+|what \w+|how \w+) (.+) (is|are|was)$/, (all, q: string, mid: string, verb: string) => (/^(?:is|are|was)\b/.test(mid) ? all : `${q} ${verb} ${mid}`))
  if (bare !== t) offer(bare, new Map())
  if (straight !== bare) offer(straight, new Map())

  // 1. A stutter, or a stray word in front: "what what time is it", "and what time is it".
  let base = t.replace(/\b(\w+)( \1\b)+/g, '$1').replace(/-/g, ' ').replace(/\s+/g, ' ').trim()
  const changed = new Map<string, string>()
  offer(base, changed)
  offer(t.replace(/-/g, ''), changed)

  // 2. Fixes that the words around make safe.
  const contextual = (s: string) => {
    let r = s
    for (const [re, to] of inContext) {
      r = r.replace(re, (...m: string[]) => {
        if (to === '#num') return numberSound[m[1]!]!
        if (to === '#num2' || to === '$1 #n') return `${m[1]} ${numberSound[m[2]!]!}`
        return to.replace(/\$(\d)/g, (_, n: string) => m[Number(n)] ?? '')
      })
    }
    return r
  }
  offer(contextual(base), changed)

  // 3. Word by word: a word that sounds like a command word becomes it; two words that together
  //    sound like one ("time or", "to day", "son set") are joined.
  const words = contextual(base).split(' ')
  const fixed: string[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!
    const next = words[i + 1]
    if (next && !neverJoin.has(`${w} ${next}`) && !names.has(w) && !names.has(next)) {
      // A little word joins only into the few words that really do get split that way.
      const little = /^(?:at|to|for|on|in|the|a|an|my|of|is|it|me|i|we|and|or)$/.test(w)
      const found = bySound.get(soundKey(w + next))
      const joined = little && !['today', 'tomorrow', 'tonight', 'again', 'alarm', 'forecast'].includes(found ?? '') ? undefined : found
      if (joined && joined.length >= 5 && soundKey(w) && soundKey(next) && distance(w + next, joined) <= 2 && !(structuralSet.has(w) && structuralSet.has(next))) {
        fixed.push(joined)
        changed.set(joined, `${w} ${next}`)
        i++
        continue
      }
    }
    if (structuralSet.has(w) || /^\d/.test(w)) {
      fixed.push(w)
      continue
    }
    const confused = confusions[w]
    const sound = w.length >= 3 && !names.has(w) ? bySound.get(soundKey(w)) : undefined
    // The same sounds, and close in letters too: "minuets" is "minutes", but "tame" is not "time".
    const to = confused ?? (sound && distance(w, sound) <= 2 && Math.abs(w.length - sound.length) <= 2 ? sound : undefined)
    if (to && to !== w) {
      fixed.push(to)
      changed.set(to.split(' ').at(-1)!, w)
    } else fixed.push(w)
  }
  base = contextual(fixed.join(' '))
  offer(base, changed)
  // "loud her", "quiet her", "bright her", "dim her": the ending split off.
  offer(base.replace(/\b(loud|quiet|bright|dim|soft|dark) (?:her|a|ah|er)$/, (_, w: string) => (w === 'dim' ? 'dimmer' : `${w}er`)), changed)
  return out
}

/** Puts a reminder's own words back the way they were said, where a respelling touched them. */
export function restore(text: string, changed: Map<string, string>): string {
  if (!changed.size) return text
  return text.split(' ').map((w) => changed.get(w) ?? w).join(' ')
}

// --- every way of saying a fixed phrase -----------------------------------------------------------

/** Every sentence a simple pattern accepts (alternatives and optional parts written out). */
export function expand(source: string, cap = 6000): string[] {
  let i = 0
  const alt = (): string[] => {
    let out: string[] = []
    out = out.concat(seq())
    while (source[i] === '|') {
      i++
      out = out.concat(seq())
    }
    return out.slice(0, cap)
  }
  const seq = (): string[] => {
    let out = ['']
    while (i < source.length && source[i] !== '|' && source[i] !== ')') {
      let piece: string[]
      const c = source[i]!
      if (c === '(') {
        i++
        if (source.startsWith('?:', i)) i += 2
        else if (source[i] === '?') throw new Error('lookaround')
        piece = alt()
        i++
      } else if (c === '[') {
        const end = source.indexOf(']', i)
        piece = source.slice(i + 1, end).split('')
        i = end + 1
      } else if (c === '^' || c === '$') {
        i++
        continue
      } else if (c === '\\') {
        piece = [source[i + 1]!]
        if (/[a-zA-Z]/.test(piece[0]!)) throw new Error('class')
        i += 2
      } else if (c === '.') {
        throw new Error('wildcard')
      } else {
        piece = [c]
        i++
      }
      const q = source[i]
      if (q === '?' || q === '*') {
        piece = ['', ...piece]
        i++
      } else if (q === '+') i++
      const next: string[] = []
      for (const a of out) {
        for (const b of piece) {
          next.push(a + b)
          if (next.length >= cap) break
        }
        if (next.length >= cap) break
      }
      out = next
    }
    return out
  }
  try {
    return [...new Set(alt().map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))]
  } catch {
    return []
  }
}
