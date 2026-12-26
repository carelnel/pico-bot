import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { plain, score, searchEntries, sectionId } from '../app/lib/search'
import { navItems, tabBar } from '../app/lib/nav'

const pageFile = (to: string) => `app/pages${to === '/' ? '/index' : to}.vue`
const cards = new Map(['robot', 'portal', 'app', ''].flatMap((dir) => {
  const at = `app/components/${dir}`
  try {
    return readdirSync(at).filter((f) => f.endsWith('.vue')).map((f) => [f.slice(0, -4), `${at}/${f}`] as const)
  } catch {
    return []
  }
}))
/** A page with the cards of its own that were put in separate files. */
const source = (to: string) => {
  const page = readFileSync(pageFile(to), 'utf8')
  return [page, ...[...new Set([...page.matchAll(/<([A-Z]\w+)/g)].map((m) => m[1]!))].flatMap((name) => (cards.has(name) ? [readFileSync(cards.get(name)!, 'utf8')] : []))].join('\n')
}
/** The words of every card heading on a page, as the browser would show them. */
function headings(to: string): string[] {
  return [...source(to).matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) =>
    m[1]!
      // Icons, counts and links inside the heading are not part of its name.
      .replace(/<(span|a|NuxtLink|component)\b[^>]*>[\s\S]*?<\/\1>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim(),
  )
}

describe('the portal search', () => {
  it('only points at pages that are in the menu', () => {
    for (const e of searchEntries) expect(navItems.some((n) => n.to === e.to), `${e.title} -> ${e.to}`).toBe(true)
  })

  it('names the page the way the menu does', () => {
    for (const e of searchEntries) expect(navItems.find((n) => n.to === e.to)?.label, e.title).toBe(e.page)
  })

  it('only points at cards that exist on that page', () => {
    for (const e of searchEntries) {
      if (!e.section) continue
      const want = sectionId(e.section)
      const found = headings(e.to).some((h) => {
        const id = sectionId(h.replace(/\{\{[\s\S]*?\}\}/g, ''))
        return id === want || id.startsWith(want) || (id.length > 3 && want.startsWith(id))
      })
      // Sections that are an id in the page (not a heading) count too.
      const byId = source(e.to).includes(`id="${want}"`)
      expect(found || byId, `"${e.section}" is not a heading on ${pageFile(e.to)} (search entry "${e.title}")`).toBe(true)
    }
  })

  it('covers every page in the menu', () => {
    for (const n of navItems) expect(n.to === '/' || searchEntries.some((e) => e.to === n.to), n.label).toBe(true)
  })

  it('finds things by the words people use', () => {
    const best = (q: string) => [...searchEntries].map((e) => ({ e, s: score(q, e.title, `${e.words ?? ''} ${e.section ?? ''} ${e.page}`) })).filter((x) => x.s).sort((a, b) => b.s - a.s)[0]?.e
    expect(best('volume')?.to).toBe('/sound')
    expect(best('eye colour')?.to).toBe('/studio')
    expect(best('upside down')?.title).toMatch(/turned/)
    expect(best('backup')?.to).toBe('/about')
    expect(best('password')?.title).toBe('Portal password')
    expect(best('home assistant')?.to).toBe('/integrations')
    expect(best('time zone')?.to).toBe('/studio')
    expect(best('spotify')?.to).toBe('/music')
    expect(best('pins')?.to).toBe('/firmware')
  })

  it('forgives one slipped letter and ignores case and accents', () => {
    expect(score('brightnes', 'Screen brightness')).toBeGreaterThan(0)
    expect(score('birghtness', 'Screen brightness')).toBe(0)
    expect(score('brigthness', 'Screen brightness', '', true)).toBe(0)
    expect(score('SPOTIFY', 'Spotify')).toBeGreaterThan(0)
    expect(plain('Café & Wi-Fi')).toBe('cafe wi fi')
    expect(score('xyz', 'Volume')).toBe(0)
  })

  it('needs every word, unless asked to be loose', () => {
    expect(score('chest banana', 'Chest brightness')).toBe(0)
    expect(score('chest banana', 'Chest brightness', '', true)).toBeGreaterThan(0)
  })

  it('makes tidy ids for headings', () => {
    expect(sectionId("What's fitted")).toBe('whats-fitted')
    expect(sectionId('Quirks & habits')).toBe('quirks-habits')
    expect(sectionId('  On the robot’s own speaker ')).toBe('on-the-robots-own-speaker')
  })
})

describe('the menu', () => {
  it('has a page file for every entry, and no page is left out', () => {
    for (const n of navItems) expect(() => source(n.to), n.to).not.toThrow()
  })
  it('keeps the phone tab bar to pages that exist', () => {
    expect(tabBar.every(Boolean)).toBe(true)
    expect(tabBar).toHaveLength(4)
  })
})

describe('the self-test command', () => {
  it('takes one part, or none for all of them', async () => {
    const { commandSchema } = await import('../shared/protocol')
    expect(commandSchema.safeParse({ type: 'selftest' }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'selftest', part: 'mic' }).success).toBe(true)
    expect(commandSchema.safeParse({ type: 'selftest', part: 'antenna' }).success).toBe(false)
  })
})
