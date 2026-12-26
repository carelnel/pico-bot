// Commands people make up themselves on the "Things to say" page: finding the one that was said, and
// calling web addresses for it (a smart-home hook, a script on another machine). What else a command
// does is in routines.ts.

import { normalizeHeard } from '../../shared/commands'
import type { OwnCommand } from '../../shared/settings'
import { getSettings } from './settings'

/** The command whose phrase this sentence is (the whole sentence, or the phrase inside a longer one). */
export function matchOwn(heard: string, robotName: string): OwnCommand | null {
  const settings = getSettings()
  const said = normalizeHeard(heard, robotName)
  if (!said) return null
  let best: { command: OwnCommand; length: number } | null = null
  for (const command of settings.own.commands) {
    for (const phrase of command.phrases) {
      const p = normalizeHeard(phrase, robotName)
      if (p.length < 3) continue
      const hit = said === p || (p.split(' ').length >= 2 && ` ${said} `.includes(` ${p} `))
      if (hit && (!best || p.length > best.length)) best = { command, length: p.length }
    }
  }
  return best?.command ?? null
}

/** Calls an address. What came back (the first line or so) can be used in the reply as {result}. */
export async function callOwn(command: Pick<OwnCommand, 'url' | 'method' | 'body'>): Promise<{ ok: boolean; result: string }> {
  if (!command.url) return { ok: true, result: '' }
  try {
    const json = command.body.trim().startsWith('{') || command.body.trim().startsWith('[')
    const res = await fetch(command.url, {
      method: command.method,
      headers: command.method === 'POST' && command.body ? { 'content-type': json ? 'application/json' : 'text/plain' } : undefined,
      body: command.method === 'POST' && command.body ? command.body : undefined,
      signal: AbortSignal.timeout(6000),
    })
    const text = (await res.text()).slice(0, 2000)
    return { ok: res.ok, result: readable(text) }
  } catch {
    return { ok: false, result: '' }
  }
}

/** Something sayable out of an answer: a JSON answer's message, or the first line of plain text. */
function readable(text: string): string {
  const trimmed = text.trim()
  if (trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed) as Record<string, unknown>
      for (const key of ['say', 'message', 'text', 'result', 'state', 'value']) {
        const v = data[key]
        if (typeof v === 'string' || typeof v === 'number') return String(v).slice(0, 200)
      }
      return ''
    } catch {
      return ''
    }
  }
  if (trimmed.startsWith('<')) return ''
  return (trimmed.split('\n')[0] ?? '').slice(0, 200)
}
