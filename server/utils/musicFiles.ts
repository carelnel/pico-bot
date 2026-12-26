// Songs dropped on the Music page: written into the music folder, never over a file that is there.
// Only what was added this way can be removed from the portal again; the rest of the folder (it may
// be a whole music library on a network drive) is only ever read.
import { createWriteStream } from 'node:fs'
import { access, link, mkdir, rm, stat, unlink } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { extname, join, relative, resolve, sep } from 'node:path'
import type { Readable } from 'node:stream'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { kvGet, kvSet } from './db'
import { forgetTracks, isSoundFile, musicFolder } from './music'

export const MAX_SONG_BYTES = 300 * 1024 * 1024
const ADDED = 'music:added'

/** A name that is only a name: no folders, nothing hidden, nothing a file system trips over. */
export function safeName(name: string): string {
  const flat = name.normalize('NFC').replace(/[\p{Cc}<>:"/\\|?*]+/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').replace(/[. ]+$/, '').trim()
  const ext = extname(flat)
  let stem = flat.slice(0, flat.length - ext.length)
  // Most file systems stop at 255 bytes, and a letter can take several.
  while (Buffer.byteLength(stem) > 180) stem = [...stem].slice(0, -1).join('')
  return stem.trim() + ext
}

export async function addSong(body: Readable, name: string, album = ''): Promise<{ file: string }> {
  const file = safeName(name)
  if (!file || !isSoundFile(file)) throw createError({ statusCode: 400, statusMessage: `"${name.slice(0, 60)}" isn't a song this can play. MP3, FLAC, OGG, M4A, AAC, WAV and WMA work.` })
  const root = resolve(musicFolder())
  const dir = join(root, safeName(album))
  const part = join(dir, `.adding-${randomBytes(6).toString('hex')}`)
  try {
    await mkdir(dir, { recursive: true })
    let size = 0
    const count = new Transform({
      transform(chunk: Buffer, _enc, next) {
        size += chunk.length
        next(size > MAX_SONG_BYTES ? new Error('too big') : null, chunk)
      },
    })
    await pipeline(body, count, createWriteStream(part, { flags: 'wx' }))
    if (!size) throw createError({ statusCode: 400, statusMessage: `"${file}" arrived empty.` })
    const ext = extname(file)
    for (let n = 1; n < 100; n++) {
      const to = join(dir, n === 1 ? file : `${file.slice(0, -ext.length)} (${n})${ext}`)
      if (await place(part, to)) {
        const rel = relative(root, to)
        kvSet(ADDED, [...kvGet<string[]>(ADDED, []).filter((f) => f !== rel), rel].slice(-5000))
        forgetTracks()
        return { file: rel }
      }
    }
    throw createError({ statusCode: 409, statusMessage: `There are too many songs called "${file}" already.` })
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode) throw error
    const code = (error as NodeJS.ErrnoException).code
    if ((error as Error).message === 'too big') throw createError({ statusCode: 413, statusMessage: `"${file}" is bigger than 300 MB.` })
    if (code === 'ENOSPC') throw createError({ statusCode: 507, statusMessage: 'The server\'s disk is full.' })
    if (code === 'EACCES' || code === 'EROFS' || code === 'EPERM') throw createError({ statusCode: 403, statusMessage: `The server may not write in ${root}. Leave the folder box empty to use its own music folder.` })
    throw createError({ statusCode: 500, statusMessage: `"${file}" could not be saved.` })
  } finally {
    await rm(part, { force: true }).catch(() => null)
  }
}

/** Gives the finished file its name, unless that name is taken. */
async function place(part: string, to: string): Promise<boolean> {
  try {
    await link(part, to)
    await unlink(part)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    // Network drives often know no hard links: look first, then rename.
    if (await access(to).then(() => true, () => false)) return false
    const { rename } = await import('node:fs/promises')
    await rename(part, to)
    return true
  }
}

/** The songs added on the page that are still there, newest first. */
export async function addedSongs(): Promise<string[]> {
  const root = resolve(musicFolder())
  const list = kvGet<string[]>(ADDED, [])
  const there = await Promise.all(list.map((f) => stat(join(root, f)).then((s) => s.isFile(), () => false)))
  return list.filter((_, i) => there[i]).reverse()
}

export async function removeSong(file: string): Promise<boolean> {
  const root = resolve(musicFolder())
  const list = kvGet<string[]>(ADDED, [])
  const full = resolve(root, file)
  if (!list.includes(file) || !full.startsWith(root + sep)) return false
  await rm(full, { force: true })
  kvSet(ADDED, list.filter((f) => f !== file))
  forgetTracks()
  return true
}
