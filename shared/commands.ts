// Built-in voice commands: things the robot answers straight away, without asking the AI. They're
// quick (no waiting for Claude or OpenAI), they work with the AI switched off, and each personality
// answers them in its own words (the "Replies" section of its file).
//
// Matching is deliberately strict: the whole sentence has to be the command ("what time is it"),
// so "what time is it in Tokyo" still goes to the AI, which can answer it properly.

export interface VoiceCommand {
  key: string
  title: string
  group: 'Everyday' | 'Timers' | 'The robot' | 'Fun' | 'Chat'
  /** Things to say. The first is shown big on the cheat sheet. */
  examples: string[]
  /** What happens, in a sentence. */
  does: string
  /** Reply keys in the personality files this command uses. */
  replies: string[]
  /** How the robot looks while answering. */
  expression: string
  chest: string
  gesture?: string
  needs?: string
}

export const voiceCommands: VoiceCommand[] = [
  { key: 'time', title: 'The time', group: 'Everyday', examples: ['What time is it?', 'What\'s the time?'], does: 'Says the time the way people do ("twenty past three"), then shows the clock face for a few seconds.', replies: ['time'], expression: 'neutral', chest: 'speaking' },
  { key: 'date', title: 'The date', group: 'Everyday', examples: ['What\'s the date?', 'What day is it?'], does: 'Says the day and date.', replies: ['date'], expression: 'neutral', chest: 'speaking' },
  { key: 'weather', title: 'The weather', group: 'Everyday', examples: ['What\'s the weather like?', 'Is it going to rain?', 'How cold is it?'], does: 'Now and later today, and shows a weather icon on the chest.', replies: ['weather', 'weather_off'], expression: 'happy', chest: 'sun', needs: 'A place set on the Weather & calendar page' },
  { key: 'timer_set', title: 'Start a timer', group: 'Timers', examples: ['Set a timer for 5 minutes', 'Ten minute timer', 'Timer for an hour and a half'], does: 'Counts down on the server and calls out when it ends. One timer per robot; a new one replaces the old.', replies: ['timer_set', 'timer_done'], expression: 'happy', chest: 'notification' },
  { key: 'timer_left', title: 'Time left', group: 'Timers', examples: ['How long is left?', 'How much time is left on the timer?'], does: 'Says how long the timer has to go.', replies: ['timer_left', 'timer_none'], expression: 'neutral', chest: 'speaking' },
  { key: 'timer_cancel', title: 'Cancel the timer', group: 'Timers', examples: ['Cancel the timer', 'Stop the timer'], does: 'Stops the countdown.', replies: ['timer_cancel', 'timer_none'], expression: 'neutral', chest: 'speaking' },
  { key: 'volume_up', title: 'Louder', group: 'The robot', examples: ['Louder', 'Volume up', 'Speak up'], does: 'Turns the speaker up a notch (for every robot).', replies: ['volume_up'], expression: 'happy', chest: 'speaking', needs: 'A speaker' },
  { key: 'volume_down', title: 'Quieter', group: 'The robot', examples: ['Quieter', 'Volume down', 'Too loud'], does: 'Turns the speaker down a notch (for every robot).', replies: ['volume_down'], expression: 'neutral', chest: 'speaking', needs: 'A speaker' },
  { key: 'sleep', title: 'Go to sleep', group: 'The robot', examples: ['Go to sleep', 'Good night'], does: 'Sleepy face, dimmed screen, sleeping chest. The wake word or a tap wakes it.', replies: ['sleep'], expression: 'sleepy', chest: 'sleeping' },
  { key: 'stop', title: 'Never mind', group: 'The robot', examples: ['Never mind', 'Stop', 'Be quiet'], does: 'A short "okay" and back to idle.', replies: ['stop'], expression: 'neutral', chest: 'off' },
  { key: 'repeat', title: 'Say it again', group: 'The robot', examples: ['Say that again', 'What did you say?'], does: 'Repeats its last answer.', replies: ['repeat', 'repeat_none'], expression: 'neutral', chest: 'speaking' },
  { key: 'switch', title: 'Change personality', group: 'The robot', examples: ['Switch to Grumble', 'Change personality to Reginald', 'Next personality'], does: 'Swaps this robot to another personality. The new one says hello.', replies: ['switch', 'switch_unknown'], expression: 'surprised', chest: 'notification', gesture: 'flap' },
  { key: 'help', title: 'What can you do?', group: 'The robot', examples: ['What can you do?', 'Help'], does: 'Lists a few of these commands out loud.', replies: ['help'], expression: 'happy', chest: 'speaking' },
  { key: 'joke', title: 'Tell a joke', group: 'Fun', examples: ['Tell me a joke', 'Make me laugh'], does: 'A joke from its personality file (no AI needed).', replies: ['joke'], expression: 'wink', chest: 'happy', gesture: 'flap' },
  { key: 'coin', title: 'Flip a coin', group: 'Fun', examples: ['Flip a coin', 'Heads or tails?'], does: 'Heads or tails, fair and square.', replies: ['coin'], expression: 'surprised', chest: 'happy' },
  { key: 'dice', title: 'Roll a dice', group: 'Fun', examples: ['Roll a dice', 'Roll the die'], does: 'A number from one to six.', replies: ['dice'], expression: 'surprised', chest: 'happy' },
  { key: 'dance', title: 'Dance', group: 'Fun', examples: ['Dance!', 'Show me your moves'], does: 'A dance with its arms and neck, and a happy chest.', replies: ['dance'], expression: 'happy', chest: 'happy', gesture: 'dance' },
  { key: 'hello', title: 'Say hello', group: 'Chat', examples: ['Hello', 'Good morning'], does: 'A greeting in character.', replies: ['hello'], expression: 'happy', chest: 'heartbeat', gesture: 'wave' },
  { key: 'how_are_you', title: 'How are you?', group: 'Chat', examples: ['How are you?', 'How\'s it going?'], does: 'How it\'s feeling today.', replies: ['how_are_you'], expression: 'happy', chest: 'heartbeat' },
  { key: 'who_are_you', title: 'Who are you?', group: 'Chat', examples: ['Who are you?', 'What\'s your name?'], does: 'Introduces itself.', replies: ['who_are_you'], expression: 'happy', chest: 'heartbeat', gesture: 'wave' },
  { key: 'thanks', title: 'Thank you', group: 'Chat', examples: ['Thanks', 'Thank you'], does: 'A short "you\'re welcome", in character.', replies: ['thanks'], expression: 'happy', chest: 'heartbeat' },
  { key: 'praise', title: 'Good robot', group: 'Chat', examples: ['Good robot', 'Well done', 'You\'re the best'], does: 'It takes the compliment.', replies: ['praise'], expression: 'love', chest: 'happy', gesture: 'flap' },
  { key: 'love', title: 'I love you', group: 'Chat', examples: ['I love you'], does: 'Heart eyes, heart chest.', replies: ['love'], expression: 'love', chest: 'heartbeat' },
]

/** Lines the robot says that aren't answers to a command. Personalities can word these too. */
export const situationReplies = [
  { key: 'didnt_catch', title: 'Didn\'t hear anything', does: 'The recording was silent or Whisper found no words.' },
  { key: 'brain_off', title: 'AI switched off', does: 'Someone asked a real question but the AI is set to "none".' },
  { key: 'error', title: 'AI failed', does: 'Claude or OpenAI didn\'t answer.' },
]

/** Names for the reply keys that aren't a command's main answer. */
export const replyTitles: Record<string, string> = {
  weather_off: 'Weather, no place set',
  timer_done: 'Timer goes off',
  timer_none: 'No timer running',
  repeat_none: 'Nothing to repeat',
  switch_unknown: 'Unknown personality',
}

/** Every reply key a personality file can have, in cheat-sheet order. */
export const replyKeys = [...new Set([...voiceCommands.flatMap((c) => c.replies), ...situationReplies.map((s) => s.key)])]

/** Placeholders a reply line can use. */
export const replyPlaceholders: Record<string, string> = {
  name: 'the robot\'s name',
  owner: 'the owner\'s name (or the personality\'s word for them, like "boss")',
  greeting: 'good morning, good afternoon or good evening',
  time: 'the time, in words',
  date: 'the day and date, in words',
  weather: 'a sentence or two about the weather',
  duration: 'how long a new timer runs',
  left: 'how long the timer has left',
  result: 'heads, tails or the dice number',
  last: 'the robot\'s last answer',
  persona: 'the personality being switched to',
  personas: 'all personality names',
  commands: 'a few example commands',
}

// --- numbers and times in words -----------------------------------------------------------------

const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

export function numberWords(n: number): string {
  n = Math.round(n)
  if (n < 0) return `minus ${numberWords(-n)}`
  if (n < 20) return ones[n]!
  if (n < 100) return tens[Math.floor(n / 10)]! + (n % 10 ? `-${ones[n % 10]}` : '')
  if (n < 1000) return `${ones[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberWords(n % 100)}` : ''}`
  return String(n)
}

const ordinalWords: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
export function ordinal(n: number): string {
  const words = numberWords(n)
  const parts = words.split('-')
  const last = parts.pop()!
  const ord = ordinalWords[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`)
  return [...parts, ord].join('-')
}

/** "twenty past three", "quarter to four", "three o'clock", "seven oh five". */
export function spokenTime(d: Date): string {
  const h24 = d.getHours()
  const m = d.getMinutes()
  const hourWord = (h: number) => {
    const h12 = h % 12 === 0 ? 12 : h % 12
    if (h % 24 === 0) return 'midnight'
    if (h % 24 === 12) return 'midday'
    return numberWords(h12)
  }
  const next = (h24 + 1) % 24
  if (m === 0) return h24 % 12 === 0 ? hourWord(h24) : `${hourWord(h24)} o'clock`
  if (m === 15) return `quarter past ${hourWord(h24)}`
  if (m === 30) return `half past ${hourWord(h24)}`
  if (m === 45) return `quarter to ${hourWord(next)}`
  if (m % 5 === 0) return m < 30 ? `${numberWords(m)} past ${hourWord(h24)}` : `${numberWords(60 - m)} to ${hourWord(next)}`
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return `${numberWords(h12)} ${m < 10 ? `oh ${numberWords(m)}` : numberWords(m)}`
}

/** "Saturday the twelfth of December". */
export function spokenDate(d: Date): string {
  const day = d.toLocaleDateString('en-GB', { weekday: 'long' })
  const month = d.toLocaleDateString('en-GB', { month: 'long' })
  return `${day} the ${ordinal(d.getDate())} of ${month}`
}

export function greetingFor(d: Date): string {
  const h = d.getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

/** "five minutes", "an hour and ten minutes", "thirty seconds". */
export function spokenDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const unit = (n: number, word: string) => (n === 1 ? `${word === 'hour' ? 'an' : 'a'} ${word}` : `${numberWords(n)} ${word}s`)
  const parts: string[] = []
  if (h && m === 30 && !sec) return `${unit(h, 'hour')} and a half`
  if (h) parts.push(unit(h, 'hour'))
  if (m) parts.push(unit(m, 'minute'))
  if (sec && h === 0 && (m < 5 || parts.length === 0)) parts.push(unit(sec, 'second'))
  if (!parts.length) return 'no time at all'
  return parts.length === 1 ? parts[0]! : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

// --- understanding what was said ----------------------------------------------------------------

const wordNumbers: Record<string, number> = Object.fromEntries([
  ...ones.map((w, i) => [w, i] as const),
  ...tens.slice(2).map((w, i) => [w, (i + 2) * 10] as const),
  ['a', 1],
  ['an', 1],
  ['a couple of', 2],
  ['couple of', 2],
  ['a few', 3],
])

function parseNumber(text: string): number | null {
  const t = text.trim().replace(/-/g, ' ')
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t)
  if (t in wordNumbers) return wordNumbers[t]!
  const m = /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (one|two|three|four|five|six|seven|eight|nine)$/.exec(t)
  if (m) return wordNumbers[m[1]!]! + wordNumbers[m[2]!]!
  return null
}

const unitSeconds: Record<string, number> = { second: 1, sec: 1, minute: 60, min: 60, hour: 3600, hr: 3600 }

/** Seconds in "5 minutes", "an hour and a half", "half an hour", "1 hour 30 minutes". Null if it isn't a duration. */
export function parseDuration(text: string): number | null {
  let t = ` ${text.toLowerCase().replace(/[,]/g, ' ').replace(/\s+/g, ' ').trim()} `
  let total = 0
  let found = false
  t = t.replace(/ half an? hour /g, () => {
    total += 1800
    found = true
    return ' '
  })
  t = t.replace(/ (?:a )?quarter of an hour /g, () => {
    total += 900
    found = true
    return ' '
  })
  const re = /([\w.\- ]+?) (second|sec|minute|min|hour|hr)s?( and a half)?(?= |$)/g
  let consumed = t
  for (const m of t.matchAll(re)) {
    const words = m[1]!.trim().split(' ')
    // The number is the last one to three words before the unit ("twenty five", "a couple of").
    let n: number | null = null
    for (let take = Math.min(3, words.length); take >= 1 && n === null; take--) n = parseNumber(words.slice(-take).join(' '))
    if (n === null) continue
    const seconds = unitSeconds[m[2]!]!
    total += n * seconds + (m[3] ? seconds / 2 : 0)
    found = true
    consumed = consumed.replace(m[0], ' ')
  }
  if (/ and a half /.test(consumed) && found && total % 3600 === 0) total += 1800
  return found && total > 0 ? Math.round(total) : null
}

/** Lowercase, no punctuation, without "hey Pico" in front or "please" at the end. */
export function normalizeHeard(text: string, robotName = '', otherNames: string[] = [], stripTrailingName = true): string {
  let t = text
    .toLowerCase()
    .replace(/[’‘]/g, '\'')
    .replace(/[^\w\s'.-]/g, ' ')
    .replace(/(\D)\.|\.(\D|$)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
  const name = robotName.toLowerCase().trim()
  const names = [name, ...otherNames.map((n) => n.toLowerCase().trim())].map((n) => n.replace(/[^\w ]/g, '')).filter(Boolean)
  const lead = new RegExp(`^(?:(?:hey|hi|okay|ok|oi|so|um|uh|erm|right|${names.map((n) => `${n}|`).join('')}please|can you|could you|would you|will you|can you please|could you please)\\s+)+`)
  const stripped = t.replace(lead, '')
  if (stripped) t = stripped
  t = t.replace(/\s+(please|for me|now|right now|thanks|thank you|mate|buddy)$/, (all, _w, offset: number) => (offset > 0 ? '' : all)).trim()
  if (name && stripTrailingName) t = t.replace(new RegExp(`\\s+${name.replace(/[^\w ]/g, '')}$`), '').trim()
  return t
}

export interface CommandMatch {
  key: string
  /** For timer_set: seconds. For switch: the personality asked for (may be unknown, or "next"). */
  seconds?: number
  target?: string
}

const rules: [string, RegExp][] = [
  ['time', /^(what'?s the time|what is the time|what time is it|what time's it|the time|time|do you know the time|have you got the time|got the time|tell me the time|what's the time now)$/],
  ['date', /^(what'?s the date|what is the date|what'?s today'?s date|what is today'?s date|what'?s the date today|what day is it|what day is it today|what day is today|what'?s today|which day is it|today'?s date|tell me the date)$/],
  ['weather', /^((what'?s|what is|how'?s|how is) the weather( like)?( today| outside| now| out there)?|weather|the weather|weather report|(is it|will it|is it going to|it's going to) (rain|be cold|be hot|be sunny|be warm|snow)( today| later)?|how (hot|cold|warm) is it( outside| today)?|what'?s it like outside|(do i need|should i take|will i need) an umbrella( today)?)$/],
  ['timer_left', /^(how (long|much time)('?s| is)? (left|remaining|to go)( on the timer)?|how'?s the timer( doing)?|time left|how long to go|check the timer|timer status|how long until the timer( goes off)?)$/],
  ['timer_cancel', /^(cancel|stop|delete|clear|kill|turn off|end|remove) (the |my |that )?timer$/],
  ['volume_up', /^(louder|a bit louder|volume up|turn (it |the volume |yourself )?up|turn up (the |your )?volume|speak up|increase (the |your )?volume|(i )?can'?t hear you)( a bit)?$/],
  ['volume_down', /^(quieter|a bit quieter|softer|volume down|turn (it |the volume |yourself )?down|turn down (the |your )?volume|lower (the |your )?volume|decrease (the |your )?volume|not so loud|too loud|you'?re too loud)( a bit)?$/],
  ['sleep', /^(go to sleep|sleep|go to bed|good ?night|night night|nighty night|nap time|take a nap|time for bed|bed ?time|time to sleep)$/],
  ['stop', /^(stop|stop it|stop talking|never ?mind|cancel|be quiet|quiet|shush|sh+|hush|forget it|nothing|that'?s all|that'?s it|no thanks|silence|shut up)$/],
  ['repeat', /^(say (that|it) again|repeat( that| yourself| it)?|what did you (just )?say|pardon( me)?|come again|sorry what|what was that|say again)$/],
  ['help', /^(help|what can you do|what can i say|what can i ask( you)?|what commands (do you know|are there|can you do)|what do you know how to do|what are your commands)$/],
  ['joke', /^((tell me|say|do you know|got|have you got|know|give me|tell us) )?(a |another |any |one more )?(good |funny )?jokes?$|^(make me laugh|say something funny|tell me something funny|cheer me up)$/],
  ['coin', /^((flip|toss) (a|the|me a) coin|heads or tails|coin (flip|toss))$/],
  ['dice', /^((roll|throw) (a|the|me a|some) (dice|die)|dice roll|roll( the)? dice)$/],
  ['dance', /^(dance|do a (little )?dance|let'?s dance|show me (your|some) (moves|dance)|bust a move|dance for me|can you dance|do the robot)$/],
  ['hello', /^(hi|hello|hey|hiya|howdy|yo|hey there|hi there|hello there|good (morning|afternoon|evening|day)|morning|afternoon|evening|g'?day|hallo|howzit)$/],
  ['how_are_you', /^(how are you( doing| today| feeling)?|how'?s it going|how are things|you ok(ay)?|are you ok(ay)?|how do you feel|how'?re you|how you doing|what'?s up)$/],
  ['who_are_you', /^(who are you|what'?s your name|what is your name|introduce yourself|what are you|tell me about yourself)$/],
  ['thanks', /^(thank you|thanks|cheers|ta|thank you (very|so) much|thanks a lot|thanks a bunch|much appreciated|thank you kindly)$/],
  ['love', /^(i love you|love you|i like you|i love you too)$/],
  ['praise', /^(good (robot|boy|girl|job|bot|work)|well done|nice (one|work)|you'?re (the best|awesome|amazing|great|clever|smart|brilliant|so cute|cute)|clever (robot|boy|girl|bot)|you rock|great job)$/],
]

/**
 * Which built-in command a sentence is, if any. `personalityNames` lets "switch to Reginald" work
 * with personalities the person wrote themselves.
 */
export function matchCommand(heard: string, robotName = '', personalityNames: string[] = []): CommandMatch | null {
  const t = normalizeHeard(heard, robotName, personalityNames)
  if (!t || t.split(' ').length > 12) return null
  // "Switch to Pico" when the robot is called Pico: keep the name at the end for this one.
  const full = normalizeHeard(heard, robotName, personalityNames, false)

  // Timers first: "set a timer for five minutes", "five minute timer", "remind me in ten minutes".
  const timer = /^(?:set |start |make |put on |give me )?(?:a |an |the )?(?:timer (?:for|of|on) (.+)|(.+?) timer|countdown (?:for|of) (.+))$/.exec(t) ?? /^(?:remind me|wake me|tell me|let me know) in (.+)$/.exec(t)
  if (timer) {
    const what = (timer[1] ?? timer[2] ?? timer[3] ?? '').replace(/\b(\w+)-(minute|second|hour)\b/g, '$1 $2').replace(/\b(minute|second|hour)\b(?!s)/g, '$1')
    const seconds = parseDuration(what)
    if (seconds && seconds <= 24 * 3600) return { key: 'timer_set', seconds }
  }

  // Personalities: "switch to grumble", "change personality to captain nova", "next personality", "be reginald".
  const sw = /^(?:switch|change|swap|turn)(?: (?:your|the))?(?: personality| voice| character| mode)?(?: (?:to|into|over to)) (.+)$/.exec(full) ?? /^(?:be|become|talk like|switch personalities?|change personalities?|change (?:your )?personality|switch (?:your )?personality)(?: (.+))?$/.exec(full) ?? /^(next|another|different|new|random) personality$/.exec(t)
  if (sw) {
    const raw = (sw[1] ?? '').replace(/^(?:the |a )/, '').replace(/ (?:personality|one|please|mode)$/, '').trim()
    const target = raw || 'next'
    const known = target === 'next' || ['next', 'another', 'different', 'new', 'random'].includes(target) || personalityNames.some((n) => samePersonality(n, target))
    // "be quiet" and friends aren't personalities: only take "be X" when X is one.
    if (known || !/^(?:be|become|talk like)\b/.test(full)) return { key: 'switch', target: ['another', 'different', 'new', 'random'].includes(target) ? 'next' : target }
  }

  for (const [key, re] of rules) if (re.test(t)) return { key }
  return null
}

/** "Captain Nova" matches "nova" and "captain nova"; "Reginald" matches "reggie" and "reginald". */
export function samePersonality(name: string, said: string): boolean {
  const a = name.toLowerCase().replace(/[^a-z ]/g, '').trim()
  const b = said.toLowerCase().replace(/[^a-z ]/g, '').trim()
  if (!a || !b) return false
  if (a === b) return true
  const words = a.split(' ')
  if (words.includes(b) && b.length >= 3) return true
  return b.length >= 4 && (a.startsWith(b) || a.split(' ').some((w) => w.startsWith(b.slice(0, 4))))
}
