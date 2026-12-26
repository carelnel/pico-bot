// The lists somebody can keep: shopping and to-do, which are always there, and lists with names of
// their own ("packing", "gifts", "the butcher").
import type { CommandMatch } from './commands'

export interface ListName {
  /** What its things are filed under. */
  id: string
  /** What it is called, without the word "list": "packing". */
  name: string
}

export const builtInLists: ListName[] = [{ id: 'shopping', name: 'shopping' }, { id: 'todo', name: 'to-do' }]
export const MAX_LISTS = 20

/** What it is called in a sentence: "packing list", "to-do list". */
export const listTitle = (name: string): string => (/\blist$/i.test(name) ? name : `${name} list`)

/** "My new Packing list" as the name it is kept by: "packing". Empty when nothing is left of it. */
export function cleanListName(said: string): string {
  return said
    .replace(/[^\p{L}\p{N}\s'&-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:a|an|the|my|our|new|called|named|for)\s+)+/i, '')
    .replace(/\s+lists?$/i, '')
    .slice(0, 30)
    .trim()
}

const shoppingWords = /^(?:shopping|grocery|groceries)$/
const todoWords = /^(?:to[ -]?dos?|todos?|tasks?|chores?|jobs?)$/
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const single = (s: string) => bare(s).split(' ').map((w) => w.replace(/s$/, '')).join(' ')

/** Which list a name means. A list of one's own comes before the built-in words, so "groceries" can be its own. */
export function findList(said: string, own: ListName[] = []): ListName | null {
  const name = bare(cleanListName(said) || said)
  if (!name) return null
  const mine = own.find((l) => bare(l.name) === name) ?? own.find((l) => single(l.name) === single(name))
  if (mine) return mine
  return shoppingWords.test(name) ? builtInLists[0]! : todoWords.test(name) ? builtInLists[1]! : null
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')

/** The names of somebody's own lists as part of a pattern, longest first, with and without an "s" at the end. */
export function ownPattern(own: ListName[]): string {
  const names = new Set(own.flatMap((l) => [bare(l.name), single(l.name), l.name.toLowerCase().replace(/[^\w\s'-]/g, ' ').replace(/\s+/g, ' ').trim()]).filter(Boolean))
  return [...names].sort((a, b) => b.length - a.length).map(escape).join('|')
}

/** Says the same thing with the list's name in front: "my list for camping" and "gifts" become "camping list" and "gifts list". */
export function putListLast(t: string, own: ListName[]): string {
  const names = ownPattern(own)
  if (!names) return t
  return t
    .replace(new RegExp(`\\blist (?:called |named |for |of )(?:the |my )?(${names})$`), '$1 list')
    .replace(new RegExp(`^((?:add|put|stick|pop|write|remove|take|cross|tick|scratch|delete|strike) .+ (?:to|on|onto|in|into|from|off|off of) (?:my |the |our )?)(${names})$`), '$1$2 list')
}

const verbs = '(?:make|create|start|begin|add|open|set up|i need|i want|give me)'
/** Making, renaming, removing and naming lists. `own` are the ones that exist. */
export function matchListNames(t: string, own: ListName[]): CommandMatch | null {
  if (/^(?:what|which) lists (?:do (?:i|we|you) have|have (?:i|we|you) got|are there)$|^(?:what are|read(?: me)?|tell me|show me) (?:all )?(?:of )?(?:my |the |our )?lists$|^(?:my )?lists$/.test(t)) return { key: 'list_names' }
  let m = new RegExp(`^${verbs}(?: me| us)? (?:a |an |another )?(?:new )?list (?:called|named|for|of) (.+)$`).exec(t) ?? /^new list(?: called| named| for)? (.+)$/.exec(t) ?? new RegExp(`^${verbs}(?: me| us)? (?:a |an |another )(?:new )?(.+?) list$`).exec(t)
  if (m) {
    const name = cleanListName(m[1]!)
    if (name && name.split(' ').length <= 4) return { key: 'list_new', text: name }
  }
  m = /^(?:rename|call|change) (?:my |the |our )?(.+?) list(?: name)? (?:to )?(?:the |my )?(.+)$/.exec(t)
  if (m && findList(m[1]!, own)) {
    const name = cleanListName(m[2]!)
    if (name && name.split(' ').length <= 4) return { key: 'list_rename', list: findList(m[1]!, own)!.id, text: name }
  }
  m = /^(?:delete|remove|get rid of|throw away|scrap|bin|lose) (?:my |the |our )?(.+?) list$/.exec(t)
  // (Shopping and to-do can only be emptied.)
  const gone = m ? findList(m[1]!, own) : null
  if (gone && own.includes(gone)) return { key: 'list_delete', list: gone.id }
  return null
}

/**
 * A list that doesn't exist yet: "add sunscreen to the packing list" starts one. Only asked once
 * nothing else fits, so a misheard "chopping list" is still the shopping list.
 */
export function matchUnknownList(t: string): CommandMatch | null {
  let m = /^(?:add|put|stick|pop|write) (.+?) (?:to|on|onto|in|into) (?:my |the |our |a |a new )?((?:[a-z][\w'-]*)(?: [a-z][\w'-]*){0,2}) list$/.exec(t)
  if (m) {
    const name = cleanListName(m[2]!)
    // "Add me to the guest list" is about somebody else's list.
    if (name && !/^(?:me|you|us|him|her|them|it|that|this)$/.test(m[1]!)) return { key: 'list_add', text: m[1]!, list: `new:${name}` }
  }
  m = /^(?:what'?s|what is|read(?: me| out)?|clear|empty) (?:on |in )?(?:my |our )((?:[a-z][\w'-]*)(?: [a-z][\w'-]*)?) list$/.exec(t)
  if (m) {
    const name = cleanListName(m[1]!)
    if (name) return { key: 'list_unknown', text: name }
  }
  return null
}
