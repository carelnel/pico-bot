// The lists: shopping and to-do, which are always there, and any others somebody makes ("packing",
// "gifts"). The things on them are in the list_items table (see reminders.ts); this keeps the names.
import { randomUUID } from 'node:crypto'
import type { ListName } from '../../shared/lists'
import { builtInLists, cleanListName, findList, listTitle, MAX_LISTS } from '../../shared/lists'
import { kvGet, kvSet, useDb } from './db'
import type { ListItem } from './reminders'
import { listItems } from './reminders'

export class ListError extends Error {}

/** The lists somebody made, in the order they made them. */
export const ownLists = (): ListName[] => kvGet<ListName[]>('lists', [])
export const allLists = (): ListName[] => [...builtInLists, ...ownLists()]
export const isList = (id: string): boolean => allLists().some((l) => l.id === id)
export const isOwnList = (id: string): boolean => ownLists().some((l) => l.id === id)

/** "packing list": what a list is called in a sentence. */
export const listLabel = (id: string): string => listTitle(allLists().find((l) => l.id === id)?.name ?? id.replace(/^new:/, ''))

/** Makes a list, or finds the one that already has the name. */
export function makeList(said: string): { list: ListName; made: boolean } {
  const name = cleanListName(said)
  if (!name) throw new ListError('A list needs a name.')
  const there = findList(name, ownLists())
  // "Groceries" means the shopping list until somebody makes a list with that very name.
  if (there && (isOwnList(there.id) || !/^grocer/i.test(name))) return { list: there, made: false }
  if (ownLists().length >= MAX_LISTS) throw new ListError(`That is a lot of lists: ${MAX_LISTS} is the most. Delete one first.`)
  const list = { id: `own-${randomUUID().slice(0, 8)}`, name }
  kvSet('lists', [...ownLists(), list])
  return { list, made: true }
}

export function renameList(id: string, said: string): ListName {
  const name = cleanListName(said)
  if (!name) throw new ListError('A list needs a name.')
  const list = ownLists().find((l) => l.id === id)
  if (!list) throw new ListError('Only a list you made yourself can have another name.')
  const there = findList(name, ownLists().filter((l) => l.id !== id))
  if (there && (isOwnList(there.id) || !/^grocer/i.test(name))) throw new ListError(`There is a ${listTitle(there.name)} already.`)
  kvSet('lists', ownLists().map((l) => (l.id === id ? { ...l, name } : l)))
  return { id, name }
}

// --- taking it back --------------------------------------------------------------------------------

interface Gone { at: number; list: ListName; items: Pick<ListItem, 'text' | 'done' | 'createdAt'>[]; removed: boolean }
const KEEP_MS = 24 * 3600_000

/** Empties a list, or removes one of somebody's own. What was on it is kept for a day, for "undo that". */
export function wipeList(id: string, remove: boolean): number {
  const list = allLists().find((l) => l.id === id)
  if (!list) return 0
  const items = listItems(id, true)
  const gone = remove && isOwnList(id)
  if (items.length || gone) kvSet('list-undo', { at: Date.now(), list, items: items.map(({ text, done, createdAt }) => ({ text, done, createdAt })), removed: gone } satisfies Gone)
  useDb().prepare('DELETE FROM list_items WHERE list = ?').run(id)
  if (gone) kvSet('lists', ownLists().filter((l) => l.id !== id))
  return items.length
}

/** Puts back the last list that was emptied or removed. Null when there is none. */
export function unwipeList(): ListName | null {
  const gone = kvGet<Gone | null>('list-undo', null)
  if (!gone || Date.now() - gone.at > KEEP_MS) return null
  if (gone.removed && !isList(gone.list.id)) kvSet('lists', [...ownLists(), gone.list])
  if (!isList(gone.list.id)) return null
  const add = useDb().prepare('INSERT INTO list_items (list, text, done, created_at) VALUES (?, ?, ?, ?)')
  for (const i of gone.items) add.run(gone.list.id, i.text, i.done ? 1 : 0, i.createdAt)
  kvSet('list-undo', null)
  return gone.list
}
