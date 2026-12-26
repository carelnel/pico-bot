// Finding your calendars on a CalDAV server from nothing but the server and a sign-in, the way a
// phone does it (RFC 6764 and RFC 4791): who am I, where are my calendars, what are they called.
import type { FoundCalendar } from '../../shared/caldav'
import { calendarServices } from '../../shared/caldav'
import { getSettings } from './settings'

const TIMEOUT_MS = 15_000
const MAX_ANSWER = 4 * 1024 * 1024

const refuse = (statusMessage: string, statusCode = 400) => createError({ statusCode, statusMessage })

/** Two servers of the same service: iCloud signs you in at caldav.icloud.com and keeps your calendars at p12-caldav.icloud.com. */
function sameService(a: URL, b: URL): boolean {
  if (a.host === b.host) return true
  const plain = (h: string) => /^[\d.]+$/.test(h) || h.includes(':') || !h.includes('.')
  if (plain(a.hostname) || plain(b.hostname)) return false
  // (Three labels at least, so "example.co.za" is never taken for a service of its own.)
  const inside = (h: string, parent: string) => h.endsWith(`.${parent}`)
  const parentOf = (h: string) => h.split('.').slice(1).join('.')
  const pa = parentOf(a.hostname)
  return pa.includes('.') && !/^(co|com|org|net|gov|ac|web|edu)\.[a-z]{2}$/.test(pa) && (b.hostname === pa || inside(b.hostname, pa))
}

const unescapeXml = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([\da-f]{1,6});/gi, (_, n: string) => fromCode(parseInt(n, 16)))
  .replace(/&#(\d{1,7});/g, (_, n: string) => fromCode(Number(n)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&amp;/g, '&')
const fromCode = (n: number) => (n > 0 && n <= 0x10FFFF ? String.fromCodePoint(n) : '')

/** What is inside each element of this name, whatever prefix the server gives its namespaces. */
function inside(xml: string, name: string): string[] {
  const re = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?(?:/>|>([\\s\\S]*?)</(?:[\\w.-]+:)?${name}\\s*>)`, 'gi')
  return [...xml.matchAll(re)].map((m) => m[1] ?? '')
}
const textOf = (xml: string, name: string): string => unescapeXml((inside(xml, name)[0] ?? '').trim()).trim()
const has = (xml: string, name: string): boolean => new RegExp(`<(?:[\\w.-]+:)?${name}[\\s/>]`, 'i').test(xml)

interface Session { start: URL; authorization: string }

async function propfind(s: Session, url: URL, depth: '0' | '1', props: string): Promise<{ status: number; body: string; url: URL }> {
  let at = url
  for (let hop = 0; hop < 5; hop++) {
    // The password goes to the server that was typed in and its own siblings, and never from https to http.
    if (!sameService(s.start, at) || (s.start.protocol === 'https:' && at.protocol !== 'https:')) throw refuse('That server sent us on to another one, so your password wasn\'t sent there. Type the address of the calendar itself.')
    const response = await fetch(at, {
      method: 'PROPFIND',
      redirect: 'manual',
      headers: { depth, 'content-type': 'application/xml; charset=utf-8', authorization: s.authorization },
      body: `<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop>${props}</d:prop></d:propfind>`,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => null)
    if (!response) throw refuse(`${at.host} didn't answer.`, 502)
    const to = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && to && URL.canParse(to, at)) {
      at = new URL(to, at)
      continue
    }
    if (response.status === 401 || response.status === 403) throw refuse('It refused the name or password. Many services want an app password here, not your normal one.')
    if (Number(response.headers.get('content-length')) > MAX_ANSWER) throw refuse('That server\'s answer is far too long.')
    return { status: response.status, body: (await response.text()).slice(0, MAX_ANSWER), url: at }
  }
  throw refuse('That server keeps sending us round in circles.')
}

/** The address inside an element such as <current-user-principal><href>…</href></…>. */
function hrefIn(answer: { body: string; url: URL }, name: string): URL | null {
  const href = textOf(inside(answer.body, name)[0] ?? '', 'href')
  return href && URL.canParse(href, answer.url) ? new URL(href, answer.url) : null
}

export async function findCalendars(o: { url: string; user: string; password?: string }): Promise<FoundCalendar[]> {
  const typed = o.url.trim()
  const address = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`
  if (!typed || !URL.canParse(address)) throw refuse('Type the address of your calendar service first.')
  const start = new URL(address)
  start.hash = ''
  start.username = start.password = ''
  let password = o.password ?? ''
  if (!password) {
    // The saved password is only for the server it was saved with (or the well-known front door of that service).
    const { day } = getSettings()
    const saved = URL.canParse(day.caldavUrl) ? new URL(day.caldavUrl) : null
    const known = calendarServices.some((c) => c.url === start.origin)
    if (saved && day.caldavPassword && day.caldavUser === o.user && start.protocol === saved.protocol && (start.host === saved.host || (known && sameService(start, saved)))) password = day.caldavPassword
  }
  if (!o.user.trim() || !password) throw refuse('Type your user name and app password first.')
  const s: Session = { start, authorization: `Basic ${Buffer.from(`${o.user}:${password}`).toString('base64')}` }

  const who = '<d:current-user-principal/><c:calendar-home-set/><d:resourcetype/>'
  let principal: URL | null = null
  let home: URL | null = null
  let answered: { body: string; url: URL } | null = null
  // The address as typed, the place where services say how to begin, and where Nextcloud keeps it.
  for (const path of ['', '/.well-known/caldav', '/remote.php/dav/']) {
    const answer = await propfind(s, path ? new URL(path, start) : start, '0', who).catch((error: { statusCode?: number }) => {
      if (path) return null
      throw error
    })
    if (!answer || (answer.status !== 207 && answer.status !== 200)) continue
    answered ??= answer
    home = hrefIn(answer, 'calendar-home-set')
    principal = hrefIn(answer, 'current-user-principal')
    if (home || principal) break
  }
  if (!home && principal) home = hrefIn(await propfind(s, principal, '0', '<c:calendar-home-set/>'), 'calendar-home-set')
  if (!home) throw refuse(answered ? 'That server answers, but doesn\'t say where your calendars are. Type the address of the calendar itself.' : 'No calendar service was found at that address.', 404)

  const list = await propfind(s, home, '1', '<d:displayname/><d:resourcetype/><c:supported-calendar-component-set/><d:current-user-privilege-set/>')
  const found: FoundCalendar[] = []
  for (const r of inside(list.body, 'response')) {
    if (!has(inside(r, 'resourcetype').join(''), 'calendar')) continue
    // A list of tasks looks like a calendar too, but takes no events.
    const kinds = inside(r, 'supported-calendar-component-set').join('')
    if (/name\s*=/.test(kinds) && !/name\s*=\s*["']VEVENT["']/i.test(kinds)) continue
    const rights = inside(r, 'current-user-privilege-set').join('')
    const href = textOf(r, 'href')
    if (!href || !URL.canParse(href, list.url)) continue
    const url = new URL(href, list.url)
    if (!sameService(start, url) || url.href.length > 400) continue
    found.push({ name: (textOf(r, 'displayname') || decode(url.pathname.split('/').filter(Boolean).pop() ?? '') || 'Calendar').slice(0, 100), url: url.href, readOnly: Boolean(rights) && !['write', 'write-content', 'bind', 'all'].some((p) => has(rights, p)) })
  }
  return found.sort((a, b) => Number(a.readOnly) - Number(b.readOnly) || a.name.localeCompare(b.name)).slice(0, 60)
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
