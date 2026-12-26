// Calendars as iCal (ICS) links: Google Calendar's "Secret address in iCal format", an Outlook
// "published" calendar, an iCloud public calendar, Nextcloud, and so on. Read-only, no sign-in.
import ical from 'node-ical'
import type { VEvent } from 'node-ical'
import { randomUUID } from 'node:crypto'
import { now, useDb } from './db'
import { fromWallClock, toWallClock } from './reminders'
import { getSettings, timeZone } from './settings'

export interface CalendarEvent {
  calendar: string
  title: string
  start: string
  end: string
  allDay: boolean
  location?: string
  /** Set for events in the robot's own calendar, which can be changed here. */
  localId?: number
}

const text = (value: unknown): string =>
  typeof value === 'string' ? value : value && typeof value === 'object' && 'val' in value ? String((value as { val: unknown }).val) : ''

/**
 * An all-day event as real moments: from midnight to midnight on the robots' own clock. `date` holds
 * the calendar date in its local fields. Without this an all-day event read on a server in another
 * time zone straddles two days, and the robot announces a birthday a day early or a day late too.
 */
function wholeDays(date: Date, days = 1): { start: string; end: string } {
  const y = date.getFullYear()
  const m = date.getMonth()
  const d = date.getDate()
  return { start: fromWallClock(new Date(y, m, d)).toISOString(), end: fromWallClock(new Date(y, m, d + Math.max(1, days))).toISOString() }
}

/** The start of today on the robots' clock. */
function dayStart(): Date {
  const wall = toWallClock(new Date())
  return fromWallClock(new Date(wall.getFullYear(), wall.getMonth(), wall.getDate()))
}

const MAX_FEED_BYTES = 8 * 1024 * 1024

/** A feed's text, given up on when it is far bigger than any calendar. */
async function feedText(response: Response): Promise<string> {
  if (Number(response.headers.get('content-length')) > MAX_FEED_BYTES) throw new Error('is too big to be a calendar')
  if (!response.body) return response.text()
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length
    if (size > MAX_FEED_BYTES) throw new Error('is too big to be a calendar')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const cacheKey = () => JSON.stringify([getSettings().calendar, timeZone() ?? ''])

let cache: { key: string; at: number; events: CalendarEvent[]; errors: string[] } | undefined

export async function upcomingEvents(force = false): Promise<{ events: CalendarEvent[]; errors: string[] }> {
  const { calendar } = getSettings()
  const from = dayStart()
  const to = new Date(from.getTime() + calendar.lookAheadDays * 86400_000)
  const own = localEvents(from, to)
  if (!calendar.enabled || !calendar.feeds.length) {
    cache = undefined
    return { events: own, errors: [] }
  }
  const key = cacheKey()
  if (!force && cache && cache.key === key && Date.now() - cache.at < 5 * 60_000) return { events: merge(cache.events, own), errors: cache.errors }
  const events: CalendarEvent[] = []
  const errors: string[] = []
  for (const feed of calendar.feeds) {
    try {
      const response = await fetch(feed.url.replace(/^webcal:/i, 'https:'), { signal: AbortSignal.timeout(15_000) })
      if (!response.ok) throw new Error(`answered ${response.status}`)
      const parsed = ical.sync.parseICS(await feedText(response))
      for (const component of Object.values(parsed)) {
        if (!component || component.type !== 'VEVENT') continue
        const event = component as VEvent
        for (const instance of ical.expandRecurringEvent(event, { from, to, expandOngoing: true })) {
          const start = new Date(instance.start)
          const end = new Date(instance.end ?? instance.start)
          events.push({
            calendar: feed.name || 'Calendar',
            title: (text(instance.summary) || 'Busy').slice(0, 200),
            ...(instance.isFullDay ? wholeDays(start, Math.round((end.getTime() - start.getTime()) / 86400_000)) : { start: start.toISOString(), end: end.toISOString() }),
            allDay: instance.isFullDay,
            location: text(event.location).slice(0, 200) || undefined,
          })
        }
      }
    } catch (error) {
      errors.push(`${feed.name || feed.url}: ${(error as Error).message}`)
    }
  }
  events.sort((a, b) => a.start.localeCompare(b.start))
  cache = { key, at: Date.now(), events, errors }
  return { events: merge(events, own), errors }
}

const merge = (a: CalendarEvent[], b: CalendarEvent[]) => [...a, ...b].sort((x, y) => x.start.localeCompare(y.start))

/** What the feeds held the last time they were read, plus the robot's own calendar: never waits on the network. */
export function knownEvents(): CalendarEvent[] {
  const from = dayStart()
  const own = localEvents(from, new Date(from.getTime() + 30 * 86400_000))
  // Links that were taken out or switched off since the last read are not announced any more.
  const { calendar } = getSettings()
  const fed = cache && calendar.enabled && cache.key === cacheKey() ? cache.events : []
  return merge(fed, own)
}

// --- the robot's own calendar ---------------------------------------------------------------------
// "Add lunch with Sam to my calendar tomorrow at one" lands here. It can be subscribed to from a
// phone or Google Calendar as an iCal link (/api/calendar/feed.ics), and with a CalDAV calendar set
// up on the Reminders & calendar page, new events are written there as well.

interface LocalRow { id: number; uid: string; title: string; start_at: string; end_at: string; all_day: number; location: string | null; source: string; created_at: string }

export const OWN_CALENDAR = 'Pico-Bot'

/** What is in the robot's own calendar between two moments. */
export function localEvents(from: Date, to: Date): CalendarEvent[] {
  const rows = useDb().prepare('SELECT * FROM local_events WHERE end_at >= ? AND start_at <= ? ORDER BY start_at').all(from.toISOString(), to.toISOString()) as unknown as LocalRow[]
  return rows.map((r) => ({ calendar: OWN_CALENDAR, title: r.title, ...ownSpan(r), allDay: Boolean(r.all_day), location: r.location ?? undefined, localId: r.id }))
}

/** "On Friday" with no time is kept as nine that morning; as an all-day event it is that one day, whole. */
function ownSpan(r: LocalRow): { start: string; end: string } {
  if (!r.all_day) return { start: r.start_at, end: r.end_at }
  return wholeDays(toWallClock(new Date(r.start_at)), Math.round((Date.parse(r.end_at) - Date.parse(r.start_at)) / 86400_000))
}

export function allLocalEvents(): LocalRow[] {
  return useDb().prepare('SELECT * FROM local_events ORDER BY start_at').all() as unknown as LocalRow[]
}

const icsStamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
const icsText = (t: string) => t.replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n')

function vevent(r: { uid: string; title: string; start_at: string; end_at: string; all_day: number; location: string | null; created_at: string }): string[] {
  const day = (iso: string) => {
    const d = new Intl.DateTimeFormat('en-CA', { timeZone: timeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
    return d.replace(/-/g, '')
  }
  return [
    'BEGIN:VEVENT',
    `UID:${r.uid}`,
    `DTSTAMP:${icsStamp(r.created_at)}`,
    ...(r.all_day ? [`DTSTART;VALUE=DATE:${day(r.start_at)}`, `DTEND;VALUE=DATE:${day(new Date(Date.parse(r.start_at) + 86400_000).toISOString())}`] : [`DTSTART:${icsStamp(r.start_at)}`, `DTEND:${icsStamp(r.end_at)}`]),
    `SUMMARY:${icsText(r.title)}`,
    ...(r.location ? [`LOCATION:${icsText(r.location)}`] : []),
    'END:VEVENT',
  ]
}

const vcalendar = (lines: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//pico-bot//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${OWN_CALENDAR}`, ...lines, 'END:VCALENDAR', ''].join('\r\n')

/** The robot's own calendar as an iCal file. */
export function ownCalendarIcs(): string {
  return vcalendar(allLocalEvents().flatMap(vevent))
}

export async function addLocalEvent(e: { title: string; start: Date; end?: Date; allDay?: boolean; location?: string; source?: string }): Promise<{ event: CalendarEvent; caldav: 'off' | 'ok' | string }> {
  const end = e.end ?? new Date(e.start.getTime() + (e.allDay ? 86400_000 : 3600_000))
  const row = { uid: `${randomUUID()}@pico-bot`, title: e.title.trim().slice(0, 120) || 'Something', start_at: e.start.toISOString(), end_at: end.toISOString(), all_day: e.allDay ? 1 : 0, location: e.location?.trim() || null, created_at: now() }
  const result = useDb()
    .prepare('INSERT INTO local_events (uid, title, start_at, end_at, all_day, location, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(row.uid, row.title, row.start_at, row.end_at, row.all_day, row.location, e.source ?? 'voice', row.created_at)
  const event: CalendarEvent = { calendar: OWN_CALENDAR, title: row.title, start: row.start_at, end: row.end_at, allDay: Boolean(row.all_day), location: row.location ?? undefined, localId: Number(result.lastInsertRowid) }
  let caldav: 'off' | 'ok' | string = 'off'
  const { day } = getSettings()
  if (day.newEvents === 'caldav' && day.caldavUrl) caldav = await caldavPut(row.uid, vcalendar(vevent(row))).catch((error: Error) => error.message)
  return { event, caldav }
}

export function removeLocalEvent(id: number): void {
  useDb().prepare('DELETE FROM local_events WHERE id = ?').run(id)
}

/** Writes one event to the CalDAV calendar: a PUT of its iCal text into the collection. */
async function caldavPut(uid: string, ics: string): Promise<'ok'> {
  const { day } = getSettings()
  const base = day.caldavUrl.replace(/\/?$/, '/')
  const response = await fetch(`${base}${encodeURIComponent(uid)}.ics`, {
    method: 'PUT',
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'if-none-match': '*', authorization: `Basic ${Buffer.from(`${day.caldavUser}:${day.caldavPassword}`).toString('base64')}` },
    body: ics,
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null)
  if (!response) throw new Error('the calendar server didn\'t answer')
  if (response.status === 401 || response.status === 403) throw new Error('the calendar server refused the name or password')
  if (!response.ok) throw new Error(`the calendar server answered ${response.status}`)
  return 'ok'
}

/** Checks the CalDAV address and sign-in without writing anything. */
export async function caldavTest(): Promise<{ ok: boolean; message: string }> {
  const { day } = getSettings()
  if (!day.caldavUrl) return { ok: false, message: 'No calendar address yet.' }
  const response = await fetch(day.caldavUrl, {
    method: 'PROPFIND',
    headers: { depth: '0', 'content-type': 'application/xml', authorization: `Basic ${Buffer.from(`${day.caldavUser}:${day.caldavPassword}`).toString('base64')}` },
    body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/></d:prop></d:propfind>',
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null)
  if (!response) return { ok: false, message: 'That address didn\'t answer.' }
  if (response.status === 401 || response.status === 403) return { ok: false, message: 'It refused the name or password. Many services want an app password here, not your normal one.' }
  if (response.status !== 207 && !response.ok) return { ok: false, message: `It answered ${response.status}. The address should be the calendar itself, ending in a slash.` }
  const body = await response.text()
  const name = /<[^>]*displayname[^>]*>([^<]+)</i.exec(body)?.[1]
  if (!/calendar/i.test(body)) return { ok: false, message: 'That address answers, but it doesn\'t look like a calendar. Use the address of one calendar, not of the whole account.' }
  return { ok: true, message: name ? `Connected to "${name}".` : 'Connected.' }
}

/** A short agenda for the AI: the next few things, with times in the server's time zone. */
export function agendaForPrompt(events: CalendarEvent[]): string {
  if (!events.length) return 'The owner\'s calendar has nothing coming up in the next few days.'
  const fmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timeZone() })
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: timeZone() })
  const lines = events.slice(0, 12).map((e) => `- ${e.allDay ? `${day.format(new Date(e.start))} (all day)` : fmt.format(new Date(e.start))}: ${e.title}${e.location ? ` at ${e.location}` : ''}`)
  return `The owner's upcoming calendar:\n${lines.join('\n')}`
}
