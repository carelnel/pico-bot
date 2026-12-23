// Other people's birthdays and the one countdown that is pinned to the chest.
import { zonedDate } from '../../shared/clock'
import { kvGet } from './db'
import { timeZone } from './settings'

export interface Birthday { name: string; month: number; day: number }
export const birthdays = (): Birthday[] => kvGet<Birthday[]>('birthdays', [])

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthName = (m: number): string => months[m] ?? ''
export function ordinal(n: number): string {
  const words = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth']
  if (n <= 20) return words[n] ?? String(n)
  if (n === 30) return 'thirtieth'
  return `${n < 30 ? 'twenty' : 'thirty'}-${words[n % 10]}`
}

/** Whole days from today (by the robot's wall clock) until a wall-clock date. */
export function daysUntil(at: Date): number {
  const now = zonedDate(timeZone())
  return Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)
}

export function birthdaysToday(): Birthday[] {
  const now = zonedDate(timeZone())
  const leap = new Date(now.getFullYear(), 1, 29).getDate() === 29
  // Somebody born on the 29th of February has their day on the 28th in the years without one.
  return birthdays().filter((b) => b.month === now.getMonth() + 1 && (b.day === now.getDate() || (!leap && b.month === 2 && b.day === 29 && now.getDate() === 28)))
}

/** The pinned countdown, with the days left (null when none is pinned or it is over). */
export function pinnedCountdown(): { label: string; days: number } | null {
  const c = kvGet<{ label: string; date: string } | null>('countdown', null)
  if (!c) return null
  const [y, m, d] = c.date.split('-').map(Number)
  const days = daysUntil(new Date(y!, m! - 1, d!))
  return days < 0 ? null : { label: c.label, days }
}
