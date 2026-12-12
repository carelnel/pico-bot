// Personalities: the built-in Markdown files (personalities/ in this repository, carried inside the
// server) and the person's own, kept as .md files in DATA_DIR/personalities. A file there with the
// same name as a built-in one replaces it, so built-ins can be edited and later reset.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { HOUSE_RULES_ID, parsePersonality } from '../../shared/personality'
import type { Personality } from '../../shared/personality'
import { dataDir } from './db'

const customDir = () => join(dataDir(), 'personalities')
const validId = (id: string) => /^[a-z0-9][a-z0-9_-]{0,39}$/.test(id) || id === HOUSE_RULES_ID

let builtInCache: Map<string, string> | undefined

async function builtIns(): Promise<Map<string, string>> {
  if (builtInCache) return builtInCache
  const storage = useStorage('assets:personalities')
  const map = new Map<string, string>()
  for (const key of await storage.getKeys()) {
    if (!key.endsWith('.md')) continue
    const content = await storage.getItem<string>(key)
    if (content !== null) map.set(key.replace(/\.md$/, ''), typeof content === 'string' ? content : String(content))
  }
  builtInCache = map
  return map
}

function customs(): Map<string, string> {
  const map = new Map<string, string>()
  try {
    for (const file of readdirSync(customDir())) {
      if (file.endsWith('.md')) map.set(file.replace(/\.md$/, ''), readFileSync(join(customDir(), file), 'utf8'))
    }
  } catch {
    // No folder yet: nothing written in the portal.
  }
  return map
}

export interface PersonalityListing extends Personality {
  /** A built-in one that the person edited (it can be reset). */
  edited: boolean
}

export async function listPersonalities(includeHouseRules = false): Promise<PersonalityListing[]> {
  const base = await builtIns()
  const mine = customs()
  const ids = new Set([...base.keys(), ...mine.keys()])
  const out: PersonalityListing[] = []
  for (const id of ids) {
    if (id === HOUSE_RULES_ID && !includeHouseRules) continue
    const source = mine.get(id) ?? base.get(id)!
    out.push({ ...parsePersonality(id, source, base.has(id)), edited: base.has(id) && mine.has(id) })
  }
  const order = ['pico', 'grumble', 'sparky', 'reginald', 'nova', 'moss']
  const rank = (p: Personality) => (p.id === HOUSE_RULES_ID ? -1 : order.includes(p.id) ? order.indexOf(p.id) : 100)
  return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

export async function getPersonality(id: string | undefined): Promise<Personality> {
  const all = await listPersonalities(true)
  return all.find((p) => p.id === id) ?? all.find((p) => p.id === 'pico') ?? all.find((p) => p.id !== HOUSE_RULES_ID) ?? parsePersonality('pico', '---\nname: Pico\n---\n')
}

export async function houseRules(): Promise<string> {
  return (await getPersonality(HOUSE_RULES_ID)).prompt
}

export async function savePersonality(id: string, source: string): Promise<PersonalityListing> {
  if (!validId(id)) throw createError({ statusCode: 400, statusMessage: 'A personality id is lowercase letters, numbers and dashes, like "grumpy-gus".' })
  if (source.length > 40_000) throw createError({ statusCode: 400, statusMessage: 'That file is very long. Keep a personality under 40,000 characters.' })
  const parsed = parsePersonality(id, source)
  if (id !== HOUSE_RULES_ID && !parsed.prompt.trim()) throw createError({ statusCode: 400, statusMessage: 'Add at least one section (like "## Who you are") so the AI knows who to be.' })
  mkdirSync(customDir(), { recursive: true })
  writeFileSync(join(customDir(), `${id}.md`), source.replace(/\r\n/g, '\n'))
  return (await listPersonalities(true)).find((p) => p.id === id)!
}

/** Deletes the person's file: a custom personality is gone, an edited built-in is back to the original. */
export async function removePersonality(id: string): Promise<void> {
  if (!validId(id)) throw createError({ statusCode: 400, statusMessage: 'Not a personality id.' })
  const file = join(customDir(), `${id}.md`)
  if (!existsSync(file)) throw createError({ statusCode: 404, statusMessage: (await builtIns()).has(id) ? 'That one is already the original.' : 'There is no such personality.' })
  rmSync(file)
}

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'custom'
  )
}
