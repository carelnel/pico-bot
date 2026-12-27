// An AI on a computer of your own: how it is asked, what happens when it isn't there, and that a
// set-up from before 0.21 (an address under OpenAI) keeps working.
import { freshData, secretOf } from './setup'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { startFakeAi } from '../../scripts/fake-ai.mjs'
import { canSearch, checkLocal, usageOn } from '../../server/utils/ai'
import { aiModels } from '../../server/utils/aiModels'
import { makeBackup, restoreBackup } from '../../server/utils/backup'
import { closeDb, kvSet, migrations, useDb } from '../../server/utils/db'
import { contextFor, localBase, withoutThoughts } from '../../server/utils/localAi'
import { respond } from '../../server/utils/respond'
import { announce, pair } from '../../server/utils/robots'
import { settingsFor, updateSection } from '../../server/utils/settings'

let ollama: Awaited<ReturnType<typeof startFakeAi>>
let studio: Awaited<ReturnType<typeof startFakeAi>>
const servers: Server[] = []
const at = (ai: { port: number }) => `http://127.0.0.1:${ai.port}`
async function serve(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const server = createServer(handler)
  servers.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
beforeAll(async () => {
  ollama = await startFakeAi(0, { thinkMs: 1, pieceMs: 0, ollama: true })
  studio = await startFakeAi(0, { thinkMs: 1, pieceMs: 0 })
  process.env.OPENAI_BASE_URL = `${at(studio)}/v1`
})
afterAll(() => Promise.all([ollama.close(), studio.close(), ...servers.map((s) => s.close())]))
const realFetch = globalThis.fetch
vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  if (String(url instanceof Request ? url.url : url).startsWith('http://127.0.0.1')) return realFetch(url, init)
  throw new Error('offline')
}))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

const id = 'pb-desk'
beforeEach(() => {
  freshData()
  pair(id, announce({ id, secret: secretOf(1), firmware: '0.20.0' }, undefined).code!, 'Pico')
  updateSection('ai', { provider: 'local', localUrl: at(ollama), localModel: 'gemma4:e4b' })
})

describe('asking Ollama', () => {
  it('gives it room to read, and has it answer without thinking out loud', async () => {
    const r = await respond(id, 'Tell me a long story please')
    expect(r).toMatchObject({ source: 'ai', ai: { provider: 'local', model: 'gemma4:e4b', cents: 0 } })
    const { kind, body } = ollama.state.calls.at(-1)!
    expect(kind).toBe('ollama')
    expect(body).toMatchObject({ think: false, format: { type: 'object' }, options: { num_ctx: expect.any(Number) } })
    // The instructions alone are more than half of the 4,096 tokens it would take by itself.
    expect(body.options.num_ctx).toBeGreaterThanOrEqual(8192)
    expect(usageOn()).toMatchObject({ calls: 1, cents: 0, unpriced: 0 })
  })
  it('never shrinks the room again: that would load the model anew', () => {
    expect(contextFor('m', 1000, 300)).toBe(8192)
    expect(contextFor('m', 30_000, 2000)).toBe(16384)
    expect(contextFor('m', 1000, 300)).toBe(16384)
  })
  it('lists the models that can chat, and says which one is not at home', async () => {
    const { models } = await aiModels('local', at(ollama))
    expect(models.map((m) => m.id)).toEqual(['big-one:cloud', 'gemma4:e4b'])
    expect(models[0]!.label).toContain('not at home')
    expect(models[1]!.label).toBe('gemma4:e4b (6.6 GB)')
  })
  it('can be tried before it is saved', async () => {
    updateSection('ai', { provider: 'none', localUrl: '', localModel: '' })
    expect(await checkLocal(id, { localUrl: at(ollama), localModel: 'gemma4:e4b', localKey: '' })).toMatchObject({ ok: true, form: true, ollama: true, problem: '' })
    expect(await checkLocal(id, { localUrl: at(ollama), localModel: 'nope', localKey: '' })).toMatchObject({ ok: false, problem: expect.stringContaining('\'nope\' not found') })
    expect((await checkLocal(id, { localUrl: 'http://127.0.0.1:9', localModel: 'x', localKey: '' })).problem).toMatch(/isn't answering/)
  })
})

describe('another server of your own', () => {
  it('is asked in the OpenAI way, without the OpenAI key', async () => {
    updateSection('ai', { openaiKey: 'sk-secret', localUrl: `${at(studio)}/v1`, localModel: 'qwen' })
    expect(await respond(id, 'Tell me a long story please')).toMatchObject({ source: 'ai', ai: { provider: 'local' } })
    expect(studio.state.calls.at(-1)).toMatchObject({ kind: 'chat', model: 'qwen', json: true, key: '' })
  })
  it('that refuses what it doesn\'t know is asked again without it', async () => {
    const asked: Record<string, unknown>[] = []
    const url = await serve(async (req, res) => {
      if (req.method !== 'POST') return res.writeHead(404).end()
      let raw = ''
      for await (const c of req) raw += c
      const body = JSON.parse(raw)
      asked.push(body)
      if (body.reasoning_effort || body.response_format) return res.writeHead(400).end(JSON.stringify({ error: 'unknown field' }))
      res.end('data: {"choices":[{"delta":{"content":"<think>hmm, hello'  + '"}}]}\n\ndata: {"choices":[{"delta":{"content":"</think>{\\"say\\":\\"Hello there.\\"}"}}]}\n\n')
    })
    updateSection('ai', { localUrl: url, localModel: 'old' })
    expect((await respond(id, 'What do you think about clouds?')).say).toBe('Hello there.')
    expect(asked.map((b) => [Boolean(b.reasoning_effort), Boolean(b.response_format)])).toEqual([[true, true], [false, true], [false, false]])
  })
  it('that sends nothing at all is a problem, not a silence', async () => {
    const url = await serve((req, res) => (req.method === 'POST' ? res.end('data: {"choices":[{"delta":{"content":""},"finish_reason":"length"}]}\n\n') : res.writeHead(404).end()))
    updateSection('ai', { localUrl: url, localModel: 'thinker' })
    const r = await respond(id, 'What do you think about clouds?')
    expect(r).toMatchObject({ source: 'system', problem: expect.stringContaining('never got to an answer') })
    expect(r.say).not.toBe('')
  })
})

describe('when it isn\'t there', () => {
  beforeEach(() => void updateSection('ai', { localUrl: 'http://127.0.0.1:9' }))
  it('says so, and doesn\'t blame the internet', async () => {
    const r = await respond(id, 'What do you think about clouds?')
    expect(r.source).toBe('system')
    expect(r.say).toContain('at home')
  })
  it('asks another AI only if it may', async () => {
    updateSection('ai', { openaiKey: 'sk-test' })
    expect(await respond(id, 'What do you think about clouds?')).toMatchObject({ source: 'ai', ai: { provider: 'openai', via: 'other' } })
    updateSection('chat', { useOtherAi: false })
    const before = studio.state.calls.length
    expect((await respond(id, 'What do you think about clouds?')).source).toBe('system')
    expect(studio.state.calls.length).toBe(before)
  })
})

it('steps in for another AI, and isn\'t stopped by the spending limit', async () => {
  updateSection('ai', { provider: 'openai', openaiKey: 'bad' })
  expect(await respond(id, 'What do you think about clouds?')).toMatchObject({ ai: { provider: 'local', via: 'other' } })
  updateSection('ai', { provider: 'local' })
  updateSection('chat', { dailyCents: 1, atLimit: 'stop' })
  kvSet(`usage:${usageOn().day}`, { ...usageOn(), cents: 50 })
  expect(await respond(id, 'What do you think about clouds?')).toMatchObject({ source: 'ai', ai: { provider: 'local', via: 'main' } })
})

it('can\'t search the web', () => {
  expect(canSearch(settingsFor(id))).toBe(false)
})

it('takes the address the way people type it', () => {
  expect(localBase(' 192.168.1.20:11434/ ')).toBe('http://192.168.1.20:11434')
  expect(localBase('https://ai.home/v1')).toBe('https://ai.home/v1')
  expect(localBase('')).toBe('')
})

it('leaves out thoughts, however they are cut up', () => {
  const read = (...parts: string[]) => {
    let out = ''
    const got = withoutThoughts((t) => (out += t))
    for (const p of parts) got(p)
    return out
  }
  expect(read('<th', 'ink>one', ' two</thi', 'nk>\n{"a"', ':1}')).toBe('{"a":1}')
  expect(read('{"say":', '"<think>"}')).toBe('{"say":"<think>"}')
  expect(read('<b>', 'hi')).toBe('<b>hi')
})

describe('an address that was filled in under OpenAI, before 0.21', () => {
  const step = migrations.findIndex((m) => typeof m === 'function' && String(m).includes('adoptOwnAi'))
  /** The settings as 0.20 kept them. */
  const older = (base: Record<string, unknown>, own?: Record<string, unknown>) => {
    const db = useDb()
    db.exec('DELETE FROM settings; DELETE FROM robot_settings')
    db.prepare('INSERT INTO settings (section, value, updated_at) VALUES (?, ?, ?)').run('ai', JSON.stringify(base), '')
    db.prepare('INSERT INTO settings (section, value, updated_at) VALUES (?, ?, ?)').run('chat', JSON.stringify({ replyLength: 'short', openaiBaseUrl: 'http://192.168.1.20:11434' }), '')
    if (own) db.prepare('INSERT INTO robot_settings (robot_id, section, value, updated_at) VALUES (?, ?, ?, ?)').run(id, 'ai', JSON.stringify(own), '')
  }
  it('becomes your own AI, for every robot that used it', () => {
    older({ provider: 'openai', openaiModel: 'llama3.2', openaiKey: 'home', anthropicKey: 'sk-ant' }, { openaiModel: 'qwen', persona: 'x' })
    useDb().exec(`PRAGMA user_version = ${step}`)
    closeDb()
    expect(settingsFor(null).ai).toMatchObject({ provider: 'local', localUrl: 'http://192.168.1.20:11434', localModel: 'llama3.2', localKey: 'home', openaiKey: '', openaiModel: 'gpt-6.1-terra', anthropicKey: 'sk-ant' })
    expect(settingsFor(id).ai).toMatchObject({ provider: 'local', localModel: 'qwen', persona: 'x' })
    expect(settingsFor(null).chat.replyLength).toBe('short')
  })
  it('leaves a robot that uses Claude with Claude', () => {
    older({ provider: 'openai', openaiModel: 'llama3.2' }, { provider: 'anthropic' })
    const backup = JSON.parse(JSON.stringify(makeBackup('0.20.0')))
    freshData()
    pair(id, announce({ id, secret: secretOf(1), firmware: '0.20.0' }, undefined).code!, 'Pico')
    restoreBackup(backup)
    expect(settingsFor(null).ai).toMatchObject({ provider: 'local', localModel: 'llama3.2' })
    expect(settingsFor(id).ai.provider).toBe('anthropic')
  })
  it('changes nothing for OpenAI itself', () => {
    older({ provider: 'openai', openaiModel: 'gpt-6-luna', openaiKey: 'sk' })
    useDb().prepare("UPDATE settings SET value = ? WHERE section = 'chat'").run(JSON.stringify({ openaiBaseUrl: '' }))
    useDb().exec(`PRAGMA user_version = ${step}`)
    closeDb()
    expect(settingsFor(null).ai).toMatchObject({ provider: 'openai', openaiModel: 'gpt-6-luna', openaiKey: 'sk', localUrl: '' })
  })
})
