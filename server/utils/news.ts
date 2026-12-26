// Headlines from the sites you picked, by their news feeds (RSS or Atom). Only the titles are read.
import { getSettings } from './settings'

const MAX_BYTES = 3 * 1024 * 1024
const KEEP_MS = 30 * 60_000
export interface Feed { name: string; url: string }

async function read(url: string, ms: number): Promise<{ text: string; url: string }> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'accept': 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5', 'user-agent': 'Mozilla/5.0 (compatible; feed reader)' } })
  if (!r.ok) throw new Error(`answered ${r.status}`)
  const pieces: Uint8Array[] = []
  let size = 0
  for await (const piece of r.body as unknown as AsyncIterable<Uint8Array>) {
    size += piece.length
    if (size > MAX_BYTES) break
    pieces.push(piece)
  }
  const bytes = Buffer.concat(pieces)
  const charset = /charset=["']?([\w-]+)/i.exec(r.headers.get('content-type') ?? '')?.[1] ?? /^<\?xml[^>]*encoding=["']([\w-]+)/i.exec(bytes.subarray(0, 200).toString('latin1'))?.[1] ?? 'utf-8'
  let text: string
  try {
    text = new TextDecoder(charset).decode(bytes)
  } catch {
    text = bytes.toString('utf8')
  }
  return { text, url: r.url || url }
}

const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' }
const unescaped = (s: string) => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
  if (name) return named[name.toLowerCase()] ?? all
  const code = hex ? parseInt(hex, 16) : Number(dec)
  return code > 0 && code <= 0x10FFFF ? String.fromCodePoint(code) : ''
})
const words = (raw: string) => {
  const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(raw)
  return unescaped(unescaped(cdata ? cdata[1]! : raw).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

/** The titles in a feed, newest first as the site lists them, and the feed's own name. Null when it isn't a feed. */
export function readFeed(xml: string): { name: string; titles: string[] } | null {
  if (!/<(?:rss|feed|rdf:RDF)\b/i.test(xml.slice(0, 3000))) return null
  const first = xml.search(/<(?:item|entry)\b/i)
  const title = (part: string) => words(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(part)?.[1] ?? '')
  const titles = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].slice(0, 30).map((m) => title(m[0])).filter((t) => t.length > 3).map((t) => (t.length > 160 ? `${t.slice(0, 157).replace(/\s+\S*$/, '')}...` : t))
  return { name: title(first < 0 ? xml : xml.slice(0, first)).slice(0, 60), titles }
}

/** The feeds a site's page points at. */
export function feedLinks(html: string, page: string): string[] {
  return [...html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).filter((t) => /type=["']?application\/(?:rss|atom)\+xml/i.test(t)).flatMap((t) => {
    const href = /href=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(t)
    try {
      const url = new URL(unescaped(href?.[1] ?? href?.[2] ?? href?.[3] ?? ''), page)
      return /^https?:$/.test(url.protocol) && !/comments/i.test(url.pathname) ? [url.href] : []
    } catch {
      return []
    }
  })
}

/** Finds the news of a site by its address ("example.com"), or takes the address of a feed itself. */
export async function findFeed(address: string): Promise<{ feed: Feed; titles: string[] } | null> {
  const start = new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`)
  if (!/^https?:$/.test(start.protocol)) return null
  const site = start.hostname.replace(/^www\./, '')
  const attempt = async (url: string) => {
    const got = await read(url, 8000)
    const feed = readFeed(got.text)
    return feed?.titles.length ? { feed: { name: feed.name || site, url: got.url }, titles: feed.titles.slice(0, 3) } : got
  }
  const page = await attempt(start.href)
  if ('feed' in page) return page
  // What the page itself says first, then the places where most sites keep it.
  const places = [...new Set([...feedLinks(page.text, page.url).slice(0, 3), ...['/feed', '/rss', '/rss.xml', '/feed.xml', '/atom.xml'].map((p) => new URL(p, page.url).href)])]
  for (const url of places) {
    const got = await attempt(url).catch(() => null)
    if (got && 'feed' in got) return got
  }
  return null
}

const kept = new Map<string, { at: number; titles: string[] }>()
/** The headlines now: a few from each site in turn, so that one busy site doesn't fill the lot. */
export async function headlines(most?: number): Promise<{ site: string; title: string }[]> {
  const { newsFeeds, newsCount } = getSettings().day
  await Promise.all(newsFeeds.map(async (f) => {
    const have = kept.get(f.url)
    if (have && Date.now() - have.at < KEEP_MS) return
    const got = await read(f.url, 5000).then((r) => readFeed(r.text)).catch(() => null)
    if (got?.titles.length) kept.set(f.url, { at: Date.now(), titles: got.titles })
    // A site that doesn't answer: what it said earlier today will do.
    else if (have && Date.now() - have.at > 12 * 3600_000) kept.delete(f.url)
  }))
  const out: { site: string; title: string }[] = []
  const wanted = most ?? newsCount
  for (let i = 0; out.length < wanted && i < 30; i++) {
    for (const f of newsFeeds) {
      const title = kept.get(f.url)?.titles[i]
      if (title && out.length < wanted && !out.some((o) => o.title.toLowerCase() === title.toLowerCase())) out.push({ site: f.name, title })
    }
  }
  return out
}

/** "From Example News: this. That. From Other: ..." */
export async function headlineWords(most?: number): Promise<string> {
  const list = await headlines(most)
  const sites = [...new Set(list.map((h) => h.site))]
  return sites.map((site) => `From ${site}: ${list.filter((h) => h.site === site).map((h) => h.title.replace(/[.\s]+$/, '')).map((t) => (/[?!…]$/.test(t) ? t : `${t}.`)).join(' ')}`).join(' ')
}
export const forgetNews = (): void => kept.clear()
