// Habits: small things you want to do on certain days. The robot asks at a set time ("Did you do
// your exercises?"), keeps the answers, and counts how many of those days in a row it was a yes.
import { parseWhen } from './when'

export interface Habit {
  id: string
  /** What follows "Did you ...?": "do your exercises". */
  text: string
  /** The days it is for: 0 is Sunday. */
  days: number[]
  /** When it asks, on the robots' clock. */
  at: string
  createdOn: string
  /** Not asked, and not counted, until it is switched on again. */
  paused: boolean
  /** What was answered, per day (YYYY-MM-DD). */
  log: Record<string, boolean>
  /** The last day it asked, how often that day, when, and which robot did. */
  asked: { on: string; tries: number; at: string; robotId: string } | null
}

export const dayOf = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const back = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n)

/**
 * How many of its days in a row were a yes, up to today. A day that isn't one of its days doesn't
 * count either way, and today only breaks it once it has been answered with a no.
 */
export function streakOf(habit: Pick<Habit, 'days' | 'log'>, today: Date): number {
  let n = 0
  for (let i = 0; i < 1500; i++) {
    const day = back(today, i)
    const answer = habit.log[dayOf(day)]
    if (answer) n += 1
    else if (answer === false || (habit.days.includes(day.getDay()) && i > 0)) break
  }
  return n
}

/** The longest run it ever had. */
export function bestOf(habit: Pick<Habit, 'days' | 'log'>, today: Date): number {
  return Object.keys(habit.log).reduce((best, on) => {
    const [y, m, d] = on.split('-').map(Number)
    const day = new Date(y!, m! - 1, d!)
    return habit.log[on] && day <= today ? Math.max(best, streakOf(habit, day)) : best
  }, 0)
}

/** Runs worth making a fuss about. */
export const isMilestone = (streak: number): boolean => [3, 7, 14, 21, 30, 50, 75, 100, 200, 365].includes(streak) || (streak > 365 && streak % 100 === 0)

export function daysLabel(days: number[]): string {
  const key = [...days].sort().join('')
  if (key === '0123456') return 'every day'
  if (key === '12345') return 'weekdays'
  if (key === '06') return 'weekends'
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d)).map((d) => names[d]).join(', ')
}

const present: Record<string, string> = { did: 'do', took: 'take', went: 'go', wrote: 'write', drank: 'drink', drunk: 'drink', ate: 'eat', had: 'have', made: 'make', ran: 'run', got: 'get', slept: 'sleep', practised: 'practise', practiced: 'practice', exercised: 'exercise', meditated: 'meditate', done: 'do', taken: 'take', gone: 'go', written: 'write', eaten: 'eat', brushed: 'brush', watered: 'water', walked: 'walk', called: 'call', studied: 'study', tidied: 'tidy', stretched: 'stretch', cleaned: 'clean', washed: 'wash', played: 'play', learned: 'learn', learnt: 'learn', worked: 'work' }

/** "I did my exercises", "to do my exercises" as it goes after "Did you": "do your exercises". */
export function habitText(said: string): string {
  const words = said.trim().replace(/[?.!]+$/, '').replace(/^(?:(?:if|whether) )?(?:did )?(?:i(?:'ve| have)? |to )?/i, '').split(/\s+/)
  if (words[0]) words[0] = present[words[0].toLowerCase()] ?? words[0]
  return words.join(' ').replace(/\bmy\b/gi, 'your').replace(/\bmyself\b/gi, 'yourself').replace(/\bme\b/gi, 'you').slice(0, 80)
}

/** A new habit in one sentence: "do my exercises every weekday at six". Null without a "what". */
export function parseHabit(said: string, now: Date): Pick<Habit, 'text' | 'days' | 'at'> | null {
  const when = parseWhen(said, now)
  const text = habitText(when?.rest ?? said)
  if (text.length < 3) return null
  const first = when?.at ?? now
  const days = !when || !when.repeat || when.repeat === 'daily' ? [0, 1, 2, 3, 4, 5, 6]
    : when.repeat === 'weekly' ? [first.getDay()]
      : when.repeat === 'weekdays' ? [1, 2, 3, 4, 5] : [0, 6]
  const at = when && !when.assumedTime ? `${String(first.getHours()).padStart(2, '0')}:${String(first.getMinutes()).padStart(2, '0')}` : '18:00'
  return { text, days, at }
}

const plain = new Set(['do', 'your', 'you', 'the', 'a', 'an', 'for', 'some', 'take', 'have', 'go', 'make', 'get', 'of', 'to', 'my', 'today', 'with', 'and', 'in', 'on', 'at'])
const stems = (text: string) => habitText(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !plain.has(w)).map((w) => w.replace(/(?:ing|ed|es|s|e)$/, ''))

/** The habit a sentence is about: "I took my pills" for "take your pills". */
export function habitIn<T extends Pick<Habit, 'text'>>(said: string, habits: T[]): T | null {
  const words = stems(said)
  if (!words.length) return null
  const scored = habits.map((h) => {
    const own = stems(h.text)
    const shared = own.filter((w) => words.includes(w)).length
    return { h, score: own.length ? shared / own.length : 0, all: words.every((w) => own.includes(w)) }
  }).filter((x) => x.score >= 0.5 && x.all).sort((a, b) => b.score - a.score)
  return scored[0]?.h ?? null
}

/** A yes or a no to "did you?". Null for anything else. */
export function yesOrNo(said: string): boolean | null {
  const t = said.toLowerCase().replace(/[^a-z' ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (/^(?:no|nope|nah|not (?:yet|today|really)|no (?:not (?:yet|today)|i (?:didn'?t|did not|haven'?t)|sorry)|i (?:didn'?t|did not|haven'?t|have not|forgot|skipped it)(?: yet| today)?|i'?m afraid not|sorry no)$/.test(t)) return false
  if (/^(?:yes|yep|yeah|yup|yah|ja|sure(?: did)?|of course|i (?:did|have)|done|all done|just (?:now|did)|(?:yes|yeah|yep) (?:i (?:did|have)|done|all done|of course|sir|just now)|i did it|i'?ve done it|did it)(?: already| today| this morning| thanks| thank you)?$/.test(t)) return true
  return null
}
