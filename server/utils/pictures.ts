// Pictures for the robots' faces (shared/picture.ts): a library for the whole house. Each one is kept
// as the screen's own dots, under a name made from its contents, so a robot that already has a
// picture never has to ask whether it changed.
import { createHash } from 'node:crypto'
import type { PictureInfo } from '../../shared/picture'
import { MAX_PICTURES, PICTURE_BYTES, pictureIdPattern } from '../../shared/picture'
import { kvGet, kvSet, now } from './db'
import { getSettings, updateSection } from './settings'

const keyOf = (id: string) => `picture:${id}`

export const listPictures = (): PictureInfo[] => kvGet<PictureInfo[]>('pictures', [])

export function pictureBytes(id: string): Buffer | null {
  if (!pictureIdPattern.test(id)) return null
  const data = kvGet<string | null>(keyOf(id), null)
  const bytes = data ? Buffer.from(data, 'base64') : null
  return bytes?.length === PICTURE_BYTES ? bytes : null
}

const tidyName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 40)

export function savePicture(bytes: Uint8Array, name: string): PictureInfo {
  if (bytes.length !== PICTURE_BYTES) throw createError({ statusCode: 400, statusMessage: 'That is not a picture for the round screen (240 by 240 dots).' })
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 12)
  const others = listPictures().filter((p) => p.id !== id)
  if (others.length >= MAX_PICTURES) throw createError({ statusCode: 409, statusMessage: `There is room for ${MAX_PICTURES} pictures. Delete one first.` })
  const picture = { id, name: tidyName(name) || 'Picture', createdAt: now() }
  kvSet(keyOf(id), Buffer.from(bytes).toString('base64'))
  kvSet('pictures', [picture, ...others])
  return picture
}

export function renamePicture(id: string, name: string): PictureInfo {
  const list = listPictures()
  const picture = list.find((p) => p.id === id)
  if (!picture) throw createError({ statusCode: 404, statusMessage: 'That picture is not there any more.' })
  picture.name = tidyName(name) || picture.name
  kvSet('pictures', list)
  return picture
}

export function removePicture(id: string): void {
  kvSet('pictures', listPictures().filter((p) => p.id !== id))
  if (pictureIdPattern.test(id)) kvSet(keyOf(id), null)
  if (getSettings().demo.picture === id) updateSection('demo', { picture: '' })
}

/** The picture meant by "show the logo": by its name, or part of it. Without a name, the demo's own or the newest. */
export function findPicture(words = ''): PictureInfo | null {
  const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const list = listPictures()
  const w = plain(words)
  const usual = list.find((p) => p.id === getSettings().demo.picture) ?? list[0] ?? null
  if (!w) return usual
  return list.find((p) => plain(p.name) === w) ?? list.find((p) => plain(p.name).includes(w) || w.includes(plain(p.name))) ?? (w === 'logo' ? usual : null)
}
