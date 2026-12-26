// The habits you keep: asking about them, taking the answer, and the streak.
import { randomBytes } from 'node:crypto'
import type { Habit } from '../../shared/habits'
import { bestOf, dayOf, habitIn, isMilestone, streakOf } from '../../shared/habits'
import { numberWords } from '../../shared/commands'
import { speechify } from '../../shared/personality'
import { zonedDate } from '../../shared/clock'
import { baseVars, line, personalityFor } from './character'
import { kvGet, kvSet, now } from './db'
import { teller } from './follow'
import { alert } from './notify'
import { queueCommand, robotsToTell } from './robots'
import { settingsFor, timeZone } from './settings'

export const HABIT_LIMIT = 20
const wallNow = () => zonedDate(timeZone())
const minutesOf = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3, 5))

export const allHabits = (): Habit[] => kvGet<Habit[]>('habits', [])
const save = (habits: Habit[]) => kvSet('habits', habits)
function change(id: string, to: (h: Habit) => Habit): Habit | null {
  const habits = allHabits()
  const at = habits.findIndex((h) => h.id === id)
  if (at < 0) return null
  habits[at] = to(habits[at]!)
  save(habits)
  return habits[at]!
}

type HabitFields = Pick<Habit, 'text' | 'days' | 'at'>
export function addHabit(h: HabitFields): Habit | null {
  const habits = allHabits()
  const same = habits.find((x) => x.text.toLowerCase() === h.text.toLowerCase())
  if (same) return change(same.id, (x) => ({ ...x, ...h, paused: false }))
  if (habits.length >= HABIT_LIMIT) return null
  const habit: Habit = { id: randomBytes(4).toString('hex'), text: h.text, days: h.days, at: h.at, createdOn: dayOf(wallNow()), paused: false, log: {}, asked: null }
  save([...habits, habit])
  return habit
}
export const editHabit = (id: string, patch: Partial<HabitFields & { paused: boolean }>): Habit | null => change(id, (h) => ({ ...h, ...patch }))
export function removeHabit(id: string): boolean {
  const habits = allHabits()
  save(habits.filter((h) => h.id !== id))
  return habits.some((h) => h.id === id)
}

/** Writes down an answer; null takes it back. Only the last two years or so are kept. */
export const answerHabit = (id: string, done: boolean | null, on = dayOf(wallNow())): Habit | null => change(id, (h) => {
  const { [on]: _, ...rest } = h.log
  const log = done === null ? rest : { ...rest, [on]: done }
  return { ...h, log: Object.fromEntries(Object.entries(log).sort(([a], [b]) => a.localeCompare(b)).slice(-800)) }
})

/** A habit with its numbers, for the portal: the streak, the best one, and the last two weeks. */
export function habitView(h: Habit) {
  const today = wallNow()
  const { log, asked: _, ...rest } = h
  const last = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 13 + i)
    return { on: dayOf(d), due: h.days.includes(d.getDay()) && dayOf(d) >= h.createdOn, done: log[dayOf(d)] ?? null }
  })
  return { ...rest, streak: streakOf(h, today), best: bestOf(h, today), last }
}

/** Those for today that haven't been answered yet. */
export function habitsLeft(): Habit[] {
  const today = wallNow()
  return allHabits().filter((h) => !h.paused && h.days.includes(today.getDay()) && h.log[dayOf(today)] === undefined)
}

export const streakWords = (n: number): string => (n === 1 ? 'one day' : `${numberWords(n)} days`)

// --- asking ------------------------------------------------------------------------------------------

/** What each robot asked about last, for the "yes" that comes back. */
const asking = new Map<string, { id: string; on: string; until: number }>()
const ANSWER_MS = 3 * 60_000

export function askedHabit(robotId: string | null): { habit: Habit; on: string } | null {
  const a = robotId ? asking.get(robotId) : undefined
  if (!a || Date.now() > a.until) return null
  const habit = allHabits().find((h) => h.id === a.id)
  return habit && habit.log[a.on] === undefined ? { habit, on: a.on } : null
}
export const doneAsking = (robotId: string | null): void => void (robotId && asking.delete(robotId))

/** Called every few seconds. One robot asks, one habit at a time, and once more later when there was no answer. */
export async function tickHabits(): Promise<void> {
  const wall = wallNow()
  const today = dayOf(wall)
  const minutes = wall.getHours() * 60 + wall.getMinutes()
  const due = habitsLeft().filter((h) => {
    if (minutes < minutesOf(h.at)) return false
    // Set up only now, for an hour that has been: tomorrow, then.
    if (h.createdOn === today && !h.asked && minutes - minutesOf(h.at) > 10) return false
    const asked = h.asked?.on === today ? h.asked : null
    return !asked || (asked.tries < 2 && Date.now() - Date.parse(asked.at) > 45 * 60_000)
  })
  if (!due.length) return
  const robots = robotsToTell().filter((r) => r.online)
  if (robots.some((r) => askedHabit(r.id))) return
  const robot = teller(robots, 'reminders')
  if (!robot) return
  const quiet = robot.lastActive ? Date.now() - Date.parse(robot.lastActive) : Infinity
  if (quiet < 20_000) return
  const habit = due[0]!
  // Late at night, or a second time, only when somebody is about.
  if ((habit.asked?.on === today || minutes >= 22 * 60) && !robot.state.present && quiet > 30 * 60_000) return
  change(habit.id, (h) => ({ ...h, asked: { on: today, tries: (h.asked?.on === today ? h.asked.tries : 0) + 1, at: now(), robotId: robot.id } }))
  const p = await personalityFor(robot.id)
  const text = speechify(await line(p, 'habit_ask', { ...baseVars(p, robot.id), what: habit.text })).text
  asking.set(robot.id, { id: habit.id, on: today, until: Date.now() + ANSWER_MS })
  const [how] = await alert({ kind: 'reminder', text, scroll: `Did you ${habit.text}?`, expression: 'happy', chest: 'check', gesture: 'wave', robotId: robot.id, phone: { key: `habit-${habit.id}-${today}`, title: `Did you ${habit.text}?`, body: 'Tap Yes to keep count.', actions: [{ title: 'Yes', url: `/api/habits/${habit.id}/day` }] } })
  // The microphone opens for the answer, as after any question it asks.
  if ((how === 'speak' || how === 'soft') && settingsFor(robot.id).chat.listenAfterQuestion) queueCommand(robot.id, { type: 'listen' }, 'system')
}

/** Which one is meant by "I did my exercises". */
export const habitSaid = (said: string): Habit | null => habitIn(said, allHabits().filter((h) => !h.paused))

/** The streak after a yes, and whether it is one to celebrate. */
export function afterYes(h: Habit): { streak: number; party: boolean } {
  const streak = streakOf(h, wallNow())
  return { streak, party: isMilestone(streak) }
}
