// MicroPython for an ESP32-S3 with 8 MB of octal memory, for the pages that put it on a board
// through the browser. micropython.org doesn't let other sites' pages read its files, so this server
// fetches the one build the robot was made for, checks it, keeps it, and hands it out.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { imageTrouble } from '../../shared/espimage'
import { dataDir } from './db'

export const MICROPYTHON = {
  version: '1.29.0',
  file: 'ESP32_GENERIC_S3-SPIRAM_OCT-20260824-v1.29.0.bin',
  /** Of exactly that file. Null: not known, and then only its shape is checked. */
  sha256: null as string | null,
}
const from = () => `${process.env.MICROPYTHON_URL || 'https://micropython.org/resources/firmware'}/${MICROPYTHON.file}`

function check(image: Uint8Array): void {
  const trouble = imageTrouble(image)
  if (trouble) throw new Error('what came was not MicroPython for this board')
  // (Somebody's own mirror may well have a newer one under this name.)
  if (MICROPYTHON.sha256 && !process.env.MICROPYTHON_URL && createHash('sha256').update(image).digest('hex') !== MICROPYTHON.sha256) throw new Error('the file arrived damaged')
}

let fetching: Promise<Buffer> | null = null

/** The image, from this server's own copy when it has one. */
export async function micropythonImage(): Promise<Buffer> {
  const dir = join(dataDir(), 'micropython')
  const path = join(dir, MICROPYTHON.file)
  if (existsSync(path)) {
    const kept = readFileSync(path)
    try {
      check(kept)
      return kept
    } catch {
      rmSync(path, { force: true })
    }
  }
  fetching ??= (async () => {
    const response = await fetch(from(), { signal: AbortSignal.timeout(90_000) })
    if (!response.ok) throw new Error(`micropython.org answered ${response.status}`)
    if (Number(response.headers.get('content-length')) > 16_000_000) throw new Error('what came was far too big')
    const image = Buffer.from(await response.arrayBuffer())
    check(image)
    mkdirSync(dir, { recursive: true })
    // Only the newest is kept.
    for (const old of readdirSync(dir)) rmSync(join(dir, old), { force: true })
    writeFileSync(`${path}.part`, image)
    renameSync(`${path}.part`, path)
    return image
  })().finally(() => (fetching = null))
  return fetching
}
