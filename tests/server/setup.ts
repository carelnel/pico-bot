// The server's helpers, run without Nitro: a database in a fresh temporary folder, and the handful
// of things Nitro normally hands every file (createError, getSettings, useRuntimeConfig).
// Import this first in a test file.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDb, useDb } from '../../server/utils/db'
import { getSettings, updateSection } from '../../server/utils/settings'

process.env.PICO_BOT_DISCOVERY = 'off'

const g = globalThis as Record<string, unknown>
g.createError = (e: { statusCode?: number; statusMessage?: string }) => Object.assign(new Error(e.statusMessage ?? 'error'), e)
g.getSettings = getSettings
g.updateSection = updateSection
g.useRuntimeConfig = () => ({ public: { version: '0.0.0-test' } })

/** A new, empty database (and data folder). */
export function freshData(): string {
  closeDb()
  const dir = mkdtempSync(join(tmpdir(), 'pico-bot-test-'))
  process.env.DATA_DIR = dir
  useDb()
  return dir
}

freshData()

export const secretOf = (n: number) => `secret-number-${n}-xxxxxxxxxxxxxxxx`

/** What a thrown createError carried. */
export function statusOf(run: () => unknown): number | undefined {
  try {
    run()
  } catch (error) {
    return (error as { statusCode?: number }).statusCode ?? 500
  }
  return undefined
}
