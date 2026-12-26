// Calendars as iCal (ICS) links: Google Calendar's "Secret address in iCal format", an Outlook
// "published" calendar, an iCloud public calendar, Nextcloud, and so on. Read-only, no sign-in.
import ical from 'node-ical'
import type { VEvent } from 'node-ical'
import { randomUUID } from 'node:crypto'
import { kvGet, kvSet, now, useDb } from './db'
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
  /** The calendar's own name for this event, for finding it again. */
  uid?: string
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
            uid: event.uid ? String(event.uid) : undefined,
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

/** The feeds and the robot's own calendar together. An event it also wrote to a calendar it reads comes back in the feed: that is one event, not two. */
const merge = (fed: CalendarEvent[], own: CalendarEvent[]) => {
  const mine = new Set(own.map((e) => e.uid))
  return [...fed.filter((e) => !e.uid || !mine.has(e.uid)), ...own].sort((x, y) => x.start.localeCompare(y.start))
}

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

export interface LocalRow { id: number; uid: string; title: string; start_at: string; end_at: string; all_day: number; location: string | null; source: string; created_at: string }

export const OWN_CALENDAR = 'Pico-Bot'

/** What is in the robot's own calendar between two moments. */
export function localEvents(from: Date, to: Date): CalendarEvent[] {
  const rows = useDb().prepare('SELECT * FROM local_events WHERE end_at >= ? AND start_at <= ? ORDER BY start_at').all(from.toISOString(), to.toISOString()) as unknown as LocalRow[]
  return rows.map((r) => ({ calendar: OWN_CALENDAR, title: r.title, ...ownSpan(r), allDay: Boolean(r.all_day), location: r.location ?? undefined, localId: r.id, uid: r.uid }))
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
    ...(r.all_day ? [`DTSTART;VALUE=DATE:${day(r.start_at)}`, `DTEND;VALUE=DATE:${day(new Date(Math.max(Date.parse(r.end_at), Date.parse(r.start_at) + 86400_000)).toISOString())}`] : [`DTSTART:${icsStamp(r.start_at)}`, `DTEND:${icsStamp(r.end_at)}`]),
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
  const event: CalendarEvent = { calendar: OWN_CALENDAR, title: row.title, start: row.start_at, end: row.end_at, allDay: Boolean(row.all_day), location: row.location ?? undefined, localId: Number(result.lastInsertRowid), uid: row.uid }
  let caldav: 'off' | 'ok' | string = 'off'
  const { day } = getSettings()
  if (day.newEvents === 'caldav' && day.caldavUrl) caldav = await caldavPut(row.uid, vcalendar(vevent(row))).catch((error: Error) => error.message)
  return { event, caldav }
}

// --- the CalDAV calendar ---------------------------------------------------------------------------

const caldavBase = () => getSettings().day.caldavUrl.replace(/\/?$/, '/')
const caldavOn = () => Boolean(getSettings().day.caldavUrl)

/** One request to the CalDAV server. Throws a few plain words when it says no. */
async function caldav(method: string, url: string, headers: Record<string, string> = {}, body?: string, fine: number[] = []): Promise<Response> {
  const { day } = getSettings()
  const response = await fetch(url, {
    method,
    headers: { ...headers, authorization: `Basic ${Buffer.from(`${day.caldavUser}:${day.caldavPassword}`).toString('base64')}` },
    body,
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null)
  if (!response) throw new Error('the calendar server didn\'t answer')
  if (fine.includes(response.status)) return response
  if (response.status === 401 || response.status === 403) throw new Error('the calendar server refused the name or password')
  if (!response.ok) throw new Error(`the calendar server answered ${response.status}`)
  return response
}

const ICS = { 'content-type': 'text/calendar; charset=utf-8' }

/** Writes one event to the CalDAV calendar: a PUT of its iCal text into the collection. `over` replaces what is there. */
async function caldavPut(uid: string, ics: string, over = false): Promise<'ok'> {
  await caldav('PUT', `${caldavBase()}${encodeURIComponent(uid)}.ics`, { ...ICS, ...(over ? {} : { 'if-none-match': '*' }) }, ics)
  return 'ok'
}

const xmlText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const unXml = (s: string) => s.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_, hex, dec) => String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&')

/** Where an event that was made somewhere else is kept on the CalDAV server, and its iCal text. Null when that calendar doesn't have it. */
async function caldavFind(uid: string): Promise<{ href: string; etag: string; ics: string } | null> {
  const query = `<?xml version="1.0" encoding="utf-8"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:prop-filter name="UID"><c:text-match collation="i;octet">${xmlText(uid)}</c:text-match></c:prop-filter></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`
  const xml = await (await caldav('REPORT', caldavBase(), { depth: '1', 'content-type': 'application/xml; charset=utf-8' }, query)).text()
  for (const [, part] of xml.matchAll(/<(?:[\w-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?response>/g)) {
    const inside = (tag: string) => unXml(new RegExp(`<(?:[\\w-]+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}>`).exec(part!)?.[1] ?? '').trim()
    const ics = inside('calendar-data')
    // (The search is for "contains"; only the very event will do.)
    if (!new RegExp(`^UID:${uid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm').test(ics.replace(/\r?\n[ \t]/g, ''))) continue
    const href = new URL(inside('href'), caldavBase())
    // The name and password only ever go to the server they were set for.
    if (href.origin !== new URL(caldavBase()).origin) continue
    return { href: href.href, etag: inside('getetag'), ics }
  }
  return null
}

/** An event's iCal text with another time in it; everything else (guests, notes, alarms) stays. */
export function moveIcs(ics: string, to: { start: Date; end: Date; allDay: boolean }): string {
  const out: string[] = []
  let inEvent = 0
  let skipping = false
  const times = vevent({ uid: '', title: '', start_at: to.start.toISOString(), end_at: to.end.toISOString(), all_day: to.allDay ? 1 : 0, location: null, created_at: now() })
  for (const l of ics.split(/\r?\n/)) {
    if (skipping && /^[ \t]/.test(l)) continue
    skipping = false
    if (/^BEGIN:/i.test(l)) inEvent = /^BEGIN:VEVENT/i.test(l) ? 1 : inEvent ? inEvent + 1 : 0
    // (An alarm inside the event has a DURATION of its own.)
    if (inEvent === 1 && /^(?:DTSTART|DTEND|DURATION|DTSTAMP|SEQUENCE)[;:]/i.test(l)) {
      skipping = true
      if (/^SEQUENCE/i.test(l)) out.push(`SEQUENCE:${(Number(l.split(':')[1]) || 0) + 1}`)
      continue
    }
    if (/^END:VEVENT/i.test(l)) out.push(...times.filter((x) => /^DT(?:START|END|STAMP)/.test(x)))
    if (/^END:/i.test(l) && inEvent) inEvent -= 1
    out.push(l)
  }
  return out.join('\r\n')
}

// --- cancelling and moving --------------------------------------------------------------------------

/**
 * How a change went: 'ok'; 'half' when the robot's own calendar has it and the CalDAV one didn't take
 * it; 'readonly' for a calendar that is only a link to read; 'repeats' for one of a series; 'failed'.
 */
export type Changed = 'ok' | 'half' | 'readonly' | 'repeats' | 'failed'

/** What the last change was, so that it can be undone. */
interface Undo { at: number; row?: LocalRow; there?: { href: string; ics: string }; title: string }
const UNDO_MS = 24 * 3600_000

const localRow = (id: number) => useDb().prepare('SELECT * FROM local_events WHERE id = ?').get(id) as unknown as LocalRow | undefined

/** The feeds are read every five minutes; what was changed a moment ago shouldn't wait for that. */
function changeCached(uid: string | undefined, to: { start: Date; end: Date; allDay: boolean } | null): void {
  if (!cache || !uid) return
  cache.events = to
    ? cache.events.map((e) => (e.uid === uid ? { ...e, start: to.start.toISOString(), end: to.end.toISOString(), allDay: to.allDay } : e)).sort((a, b) => a.start.localeCompare(b.start))
    : cache.events.filter((e) => e.uid !== uid)
}

/** Cancels an event (`to` is null) or moves it, wherever it is kept. */
export async function changeEvent(e: CalendarEvent, to: { start: Date; end: Date; allDay: boolean } | null): Promise<Changed> {
  if (e.localId !== undefined) {
    const row = localRow(e.localId)
    if (!row) return 'failed'
    kvSet('event-undo', { at: Date.now(), row, title: row.title } satisfies Undo)
    if (!to) useDb().prepare('DELETE FROM local_events WHERE id = ?').run(row.id)
    else useDb().prepare('UPDATE local_events SET start_at = ?, end_at = ?, all_day = ? WHERE id = ?').run(to.start.toISOString(), to.end.toISOString(), to.allDay ? 1 : 0, row.id)
    changeCached(row.uid, null)
    return copyToCaldav(row.uid)
  }
  if (!e.uid || !caldavOn()) return 'readonly'
  try {
    const there = await caldavFind(e.uid)
    if (!there) return 'readonly'
    // Changing one of a series means splitting it up; that is left to a real calendar app.
    if (/^(?:RRULE|RDATE|RECURRENCE-ID)[;:]/im.test(there.ics)) return 'repeats'
    const match: Record<string, string> = there.etag ? { 'if-match': there.etag } : {}
    if (to) await caldav('PUT', there.href, { ...ICS, ...match }, moveIcs(there.ics, to))
    else await caldav('DELETE', there.href, match)
    kvSet('event-undo', { at: Date.now(), there: { href: there.href, ics: there.ics }, title: e.title } satisfies Undo)
    changeCached(e.uid, to)
    return 'ok'
  } catch (error) {
    console.error('[calendar]', (error as Error).message)
    return 'failed'
  }
}

/** Makes the CalDAV copy of one of the robot's own events the same again: written over, or taken away. */
async function copyToCaldav(uid: string): Promise<Changed> {
  if (!caldavOn()) return 'ok'
  const row = useDb().prepare('SELECT * FROM local_events WHERE uid = ?').get(uid) as unknown as LocalRow | undefined
  try {
    // (One that was never written there is no reason to complain.)
    if (!row) await caldav('DELETE', `${caldavBase()}${encodeURIComponent(uid)}.ics`, {}, undefined, [404, 410])
    else if (getSettings().day.newEvents === 'caldav') await caldavPut(uid, vcalendar(vevent(row)), true)
    return 'ok'
  } catch (error) {
    console.error('[calendar]', (error as Error).message)
    return 'half'
  }
}

/** Puts the last cancelled or moved event back as it was. Null when there is nothing to undo. */
export async function undoEventChange(): Promise<{ title: string; result: Changed } | null> {
  const last = kvGet<Undo | null>('event-undo', null)
  if (!last || Date.now() - last.at > UNDO_MS) return null
  if (last.row) {
    const r = last.row
    useDb().prepare('INSERT OR REPLACE INTO local_events (id, uid, title, start_at, end_at, all_day, location, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(r.id, r.uid, r.title, r.start_at, r.end_at, r.all_day, r.location, r.source, r.created_at)
    kvSet('event-undo', null)
    return { title: last.title, result: await copyToCaldav(r.uid) }
  }
  if (!last.there || !caldavOn() || !last.there.href.startsWith(new URL(caldavBase()).origin)) return null
  try {
    await caldav('PUT', last.there.href, ICS, last.there.ics)
  } catch (error) {
    console.error('[calendar]', (error as Error).message)
    return { title: last.title, result: 'failed' }
  }
  kvSet('event-undo', null)
  // Read again next time: what the feed held before the change is gone from here.
  cache = undefined
  return { title: last.title, result: 'ok' }
}

/** Everything that can still be cancelled or moved: what the feeds hold and all of the robot's own, however far ahead. */
export async function changeableEvents(): Promise<CalendarEvent[]> {
  const fed = (await upcomingEvents().catch(() => ({ events: knownEvents() }))).events.filter((e) => e.localId === undefined)
  return merge(fed, localEvents(new Date(), new Date(Date.now() + 3 * 365 * 86400_000)))
}

/** What the events are called that are known right now, so that "cancel padel" is recognised. */
export const eventTitles = (): string[] => [...new Set([...knownEvents(), ...localEvents(new Date(), new Date(Date.now() + 3 * 365 * 86400_000))].map((e) => e.title))]

/** Changes one of the robot's own events from the portal: its name, its place, its time. */
export async function editLocalEvent(id: number, change: { title?: string; location?: string; start?: Date; end?: Date; allDay?: boolean }): Promise<Changed | null> {
  const row = localRow(id)
  if (!row) return null
  const start = change.start ?? new Date(row.start_at)
  const allDay = change.allDay ?? Boolean(row.all_day)
  const length = change.allDay !== undefined && change.allDay !== Boolean(row.all_day) ? (allDay ? 86400_000 : 3600_000) : Date.parse(row.end_at) - Date.parse(row.start_at)
  const end = change.end && change.end > start ? change.end : new Date(start.getTime() + length)
  kvSet('event-undo', { at: Date.now(), row, title: row.title } satisfies Undo)
  useDb().prepare('UPDATE local_events SET title = ?, location = ?, start_at = ?, end_at = ?, all_day = ? WHERE id = ?').run(change.title?.trim().slice(0, 120) || row.title, change.location === undefined ? row.location : change.location.trim() || null, start.toISOString(), end.toISOString(), allDay ? 1 : 0, id)
  return copyToCaldav(row.uid)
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
