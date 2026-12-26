import type { FactDate, Topic } from '~~/shared/facts'
import { dateIn, monthLabel } from '~~/shared/facts'

/** A fact in the robot's memory, as the server lists it. */
export interface Fact {
  id: number
  text: string
  kind: 'told' | 'learned'
  createdAt: string
  topic: Topic
  date: FactDate | null
  remind: boolean
  told: { on: string; stage: 'week' | 'before' | 'day'; at: string; robotId: string; tries: number; seen: string | null }[]
  /** The day it comes round next (YYYY-MM-DD) and how far off that is. */
  next: { on: string; days: number } | null
}

/** The sentence in three pieces, with the date in the middle. Null when the date was filled in by hand. */
export function aroundDate(fact: Fact): [string, string, string] | null {
  const d = fact.date && dateIn(fact.text, new Date(fact.createdAt))
  if (!d || d.month !== fact.date!.month || d.day !== fact.date!.day) return null
  return [fact.text.slice(0, d.from), fact.text.slice(d.from, d.to), fact.text.slice(d.to)]
}

const day = (on: string, year = false) => new Date(`${on}T12:00:00`).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) })

/** "today", "tomorrow", "in 12 days, Sat 14 Aug". */
export function nextWords(fact: Fact): string {
  if (!fact.next) return ''
  const { on, days } = fact.next
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  return `in ${days} days, ${day(on, days > 300)}`
}

/** The date by itself: "14 August, every year", "12 March 2027", "August". */
export function dateWords(date: FactDate): string {
  const words = [date.day, monthLabel(date.month), date.repeat === 'yearly' && date.year ? `(${date.year})` : date.year].filter(Boolean).join(' ')
  return date.repeat === 'yearly' ? `${words}, every year` : words
}

export interface Step { key: string; label: string; state: 'seen' | 'said' | 'waiting' | 'skipped'; title: string }

/**
 * The little checklist under a date: what the robot said about it this time round, and whether
 * anybody answered. Null when it has not brought it up lately.
 */
export function toldSteps(fact: Fact, on: { week: boolean; before: boolean; day: boolean }, now = Date.now()): Step[] | null {
  const last = fact.told.at(-1)
  if (!last || now - Date.parse(last.on) > 14 * 86_400_000) return null
  // Until its day has been, the steps still to come are shown as well.
  const daysTo = fact.next?.on === last.on ? fact.next.days : -1
  return ([['week', 'A week before', 2], ['before', 'The day before', 1], ['day', 'On the day', 0]] as const).flatMap(([key, label, from]): Step[] => {
    const t = fact.told.find((x) => x.on === last.on && x.stage === key)
    if (t) return [{ key, label, state: t.seen ? 'seen' : 'said', title: `${t.robotId ? 'Said' : 'Sent to your phone'} ${new Date(t.at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${t.tries > 1 ? ' (twice)' : ''}${t.seen ? ', and you were there for it' : ', no answer yet'}` }]
    if (!on[key]) return []
    return fact.remind && daysTo >= from ? [{ key, label, state: 'waiting', title: 'Still to come' }] : [{ key, label, state: 'skipped', title: 'Not said' }]
  })
}

/** The day it comes round next for a date typed in by hand that has no year yet. */
export function comingYear(month: number, dayOfMonth: number, today = new Date()): number {
  const y = today.getFullYear()
  return new Date(y, month - 1, dayOfMonth) < new Date(y, today.getMonth(), today.getDate()) ? y + 1 : y
}
