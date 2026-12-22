// Commands people make up themselves on the "Things to say" page: a phrase, what the robot answers,
// how it looks, and optionally a web address to call (a smart-home hook, a script on another machine).

import type { ExpressionKey, GestureKey } from '../../shared/face'
import { normalizeHeard } from '../../shared/commands'
import type { OwnCommand } from '../../shared/settings'
import { getSettings } from './settings'

/** The command whose phrase this sentence is (the whole sentence, or the phrase inside a longer one). */
export function matchOwn(heard: string): OwnCommand | null {
  const settings = getSettings()
  const said = normalizeHeard(heard, settings.ai.robotName)
  if (!said) return null
  let best: { command: OwnCommand; length: number } | null = null
  for (const command of settings.own.commands) {
    for (const phrase of command.phrases) {
      const p = normalizeHeard(phrase, settings.ai.robotName)
      if (p.length < 3) continue
      const hit = said === p || (p.split(' ').length >= 2 && ` ${said} `.includes(` ${p} `))
      if (hit && (!best || p.length > best.length)) best = { command, length: p.length }
    }
  }
  return best?.command ?? null
}

/** Calls the command's address. What came back (the first line or so) can be used in the reply as {result}. */
export async function callOwn(command: OwnCommand): Promise<{ ok: boolean; result: string }> {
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

export interface OwnOutcome { say: string; expression: ExpressionKey; chest: string; gesture: GestureKey | 'none' }

/** What the robot says and shows for one of your own commands. `dry` leaves the address alone. */
export async function runOwn(command: OwnCommand, dry = false): Promise<OwnOutcome> {
  const called = dry ? { ok: true, result: 'the answer' } : await callOwn(command)
  if (!called.ok) return { say: command.failed || 'That didn\'t work. I couldn\'t reach it.', expression: 'confused', chest: 'warning', gesture: 'none' }
  const say = command.reply.replace(/\{result\}/g, called.result || 'nothing').trim()
  return { say: say || 'Done.', expression: command.expression as ExpressionKey, chest: command.chest, gesture: command.gesture as GestureKey | 'none' }
}
