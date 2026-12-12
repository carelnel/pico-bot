// Calendars as iCal (ICS) links: Google Calendar's "Secret address in iCal format", an Outlook
// "published" calendar, an iCloud public calendar, Nextcloud, and so on. Read-only, no sign-in.
import ical from 'node-ical'
import type { VEvent } from 'node-ical'
import { getSettings } from './settings'

export interface CalendarEvent {
  calendar: string
  title: string
  start: string
  end: string
  allDay: boolean
  location?: string
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value : value && typeof value === 'object' && 'val' in value ? String((value as { val: unknown }).val) : ''

let cache: { key: string; at: number; events: CalendarEvent[]; errors: string[] } | undefined

export async function upcomingEvents(force = false): Promise<{ events: CalendarEvent[]; errors: string[] }> {
  const { calendar } = getSettings()
  if (!calendar.enabled || !calendar.feeds.length) return { events: [], errors: [] }
  const key = JSON.stringify(calendar)
  if (!force && cache && cache.key === key && Date.now() - cache.at < 5 * 60_000) return cache
  const from = new Date()
  from.setHours(0, 0, 0, 0)
  const to = new Date(from.getTime() + calendar.lookAheadDays * 86400_000)
  const events: CalendarEvent[] = []
  const errors: string[] = []
  for (const feed of calendar.feeds) {
    try {
      const response = await fetch(feed.url.replace(/^webcal:/i, 'https:'), { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) throw new Error(`answered ${response.status}`)
      const parsed = ical.sync.parseICS(await response.text())
      for (const component of Object.values(parsed)) {
        if (!component || component.type !== 'VEVENT') continue
        const event = component as VEvent
        for (const instance of ical.expandRecurringEvent(event, { from, to, expandOngoing: true })) {
          events.push({
            calendar: feed.name || 'Calendar',
            title: text(instance.summary) || 'Busy',
            start: new Date(instance.start).toISOString(),
            end: new Date(instance.end ?? instance.start).toISOString(),
            allDay: instance.isFullDay,
            location: text(event.location) || undefined,
          })
        }
      }
    } catch (error) {
      errors.push(`${feed.name || feed.url}: ${(error as Error).message}`)
    }
  }
  events.sort((a, b) => a.start.localeCompare(b.start))
  cache = { key, at: Date.now(), events, errors }
  return cache
}

/** A short agenda for the AI: the next few things, with times in the server's time zone. */
export function agendaForPrompt(events: CalendarEvent[]): string {
  if (!events.length) return 'The owner\'s calendar has nothing coming up in the next few days.'
  const fmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  const lines = events.slice(0, 12).map((e) => `- ${e.allDay ? `${day.format(new Date(e.start))} (all day)` : fmt.format(new Date(e.start))}: ${e.title}${e.location ? ` at ${e.location}` : ''}`)
  return `The owner's upcoming calendar:\n${lines.join('\n')}`
}
