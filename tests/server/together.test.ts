// Where the newer features meet each other and the older ones: a voice that is still being made
// when the robot checks in, the robot in the browser among reminders for the whole house, a demo
// and the diary, things that would pile up on a server that runs for months.
import { freshData, secretOf } from './setup'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { startFakeAi } from '../../scripts/fake-ai.mjs'
import { writeDiary } from '../../server/utils/ai'
import { kvGet, kvSet, useDb } from '../../server/utils/db'
import { demoRun, noteDemo, startDemo, stopDemo, tickDemo } from '../../server/utils/demo'
import { quizScore } from '../../server/utils/games'
import { diaryLines } from '../../server/utils/memory'
import { alert } from '../../server/utils/notify'
import { showOnHeartbeat, startShow, stopShow } from '../../server/utils/perform'
import { addReminder } from '../../server/utils/reminders'
import { announce, commandHistory, getRobot, holdCommand, markActive, pair, queueCommand, returnCommands, robotSpeaks, robotsToTell, saveConversation, takeCommands, touchRobot } from '../../server/utils/robots'
import { onHealth } from '../../server/utils/diagnostics'
import { fire } from '../../server/utils/scheduler'
import { updateSection } from '../../server/utils/settings'
import { commandAudio, pcmToWav, setCommandAudio } from '../../server/utils/speech'
import { ensureVirtual } from '../../server/utils/virtual'

;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

// The speech service, as slow as the test wants it: a voice is ready when `voiceReady()` is called
// (or at once, or never). Everything else (the stand-in AI) goes to the real fetch.
const realFetch = globalThis.fetch
let speech: 'now' | 'held' | 'down' = 'down'
let waiting: (() => void)[] = []
const voiceReady = () => {
  speech = 'now'
  waiting.splice(0).forEach((go) => go())
}
vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  const to = String(url instanceof Request ? url.url : url)
  if (!to.startsWith('http://127.0.0.1:8096')) return realFetch(url as string, init)
  if (speech === 'down') throw new Error('offline')
  if (to.endsWith('/tts')) {
    if (speech === 'held') await new Promise<void>((go) => waiting.push(go))
    return new Response(new Uint8Array(pcmToWav(Buffer.alloc(3200), 16000)), { status: 200 })
  }
  return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
}))

let ai: Awaited<ReturnType<typeof startFakeAi>>
beforeAll(async () => {
  ai = await startFakeAi(0, { thinkMs: 5, pieceMs: 1 })
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${ai.port}/v1`
})
afterAll(() => ai?.close?.())

const says = (id = 'pb-one') => commandHistory(id, 50, undefined, true).filter((c) => c.type === 'say')
const missedBy = (id: string) => (useDb().prepare('SELECT COUNT(*) AS n FROM notifications WHERE robot_id = ?').get(id) as { n: number }).n

beforeEach(() => {
  freshData()
  speech = 'down'
  waiting = []
  pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1), capabilities: { show: true } }, undefined).code!)
  touchRobot('pb-one', { mode: 'idle' }, undefined)
  // The hello a newly paired robot gets is out of the way.
  takeCommands('pb-one')
  updateSection('ai', { provider: 'none' })
  stopShow('pb-one', false)
})

describe('a voice that is still being made', () => {
  it('keeps a reminder from being handed to the robot without its sound', async () => {
    speech = 'held'
    const told = alert({ kind: 'reminder', text: 'Call mum.', robotId: 'pb-one' })
    await vi.waitFor(() => expect(says()).toHaveLength(1))
    // The robot checks in while the speech service is still at it: nothing yet.
    expect(takeCommands('pb-one')).toEqual([])
    expect(says()[0]!.status).toBe('queued')
    voiceReady()
    await told
    const got = takeCommands('pb-one')
    expect(got.map((c) => c.type)).toEqual(['say'])
    // (The voice, with the little chime in front of it.)
    expect(commandAudio(got[0]!.id)?.bytes).toBeGreaterThanOrEqual(3200)
  })

  it('keeps what was queued behind it in order, and lets earlier things through', async () => {
    speech = 'held'
    queueCommand('pb-one', { type: 'expression', name: 'happy', seconds: 2 })
    const told = alert({ kind: 'timer', text: 'Your timer is done.', robotId: 'pb-one' })
    await vi.waitFor(() => expect(says()).toHaveLength(1))
    queueCommand('pb-one', { type: 'sleep' }, 'system')
    expect(takeCommands('pb-one').map((c) => c.type)).toEqual(['expression'])
    expect(takeCommands('pb-one')).toEqual([])
    voiceReady()
    await told
    expect(takeCommands('pb-one').map((c) => c.type)).toEqual(['say', 'sleep'])
  })

  it('does not hold anything back for long without a speech service', async () => {
    await alert({ kind: 'reminder', text: 'Call mum.', robotId: 'pb-one' })
    const got = takeCommands('pb-one')
    expect(got.map((c) => c.type)).toEqual(['say'])
    expect(commandAudio(got[0]!.id)).toBeUndefined()
    // And a hold that nobody lets go of runs out by itself.
    const c = queueCommand('pb-one', { type: 'sleep' }, 'system')
    holdCommand(c.id, 30)
    expect(takeCommands('pb-one')).toEqual([])
    await new Promise((r) => setTimeout(r, 50))
    expect(takeCommands('pb-one').map((x) => x.id)).toEqual([c.id])
  })

  it('makes a check-in wait only a moment while a story step gets its voice', async () => {
    speech = 'held'
    startShow('pb-one', { kind: 'story', title: 'A test', steps: [{ say: 'Once upon a time.' }, { say: 'The end.' }] })
    const started = Date.now()
    await showOnHeartbeat('pb-one', 'idle')
    await showOnHeartbeat('pb-one', 'idle')
    expect(Date.now() - started).toBeLessThan(4000)
    expect(says()).toHaveLength(0)
    voiceReady()
    await vi.waitFor(async () => {
      await showOnHeartbeat('pb-one', 'idle')
      expect(says()).toHaveLength(1)
    })
    const got = takeCommands('pb-one')
    expect(commandAudio(got[0]!.id)).toMatchObject({ bytes: 3200 })
  })

  it('puts commands back when the robot had gone before they could be sent', () => {
    const c = queueCommand('pb-one', { type: 'sleep' }, 'system')
    const taken = takeCommands('pb-one')
    expect(taken.map((x) => x.id)).toEqual([c.id])
    expect(takeCommands('pb-one')).toEqual([])
    returnCommands('pb-one', taken.map((x) => x.id))
    expect(takeCommands('pb-one').map((x) => x.id)).toEqual([c.id])
    // Not another robot's, and not one that has been answered.
    returnCommands('pb-two', [c.id])
    expect(takeCommands('pb-one')).toEqual([])
  })

  it('forgets voices of commands that were never picked up', () => {
    for (let id = 1; id <= 300; id++) setCommandAudio(id, { id: `clip-${id}`, bytes: 2, sampleRate: 16000 })
    setCommandAudio(5000, { id: 'new', bytes: 2, sampleRate: 16000 })
    expect(commandAudio(1)).toBeUndefined()
    expect(commandAudio(5000)).toMatchObject({ id: 'new' })
  })
})

describe('the robot in the browser, among the others', () => {
  it('does not "miss" what is told to the whole house while its page is closed', async () => {
    const v = ensureVirtual('0.0.0')
    expect(robotsToTell().map((r) => r.id)).toEqual(['pb-one'])
    await alert({ kind: 'weather', text: 'Rain soon.' })
    expect(missedBy(v.id)).toBe(0)
    expect(says()).toHaveLength(1)
    // With its page open it is told like any other.
    touchRobot(v.id, { mode: 'idle' }, undefined)
    expect(robotsToTell().map((r) => r.id).sort()).toEqual(['pb-one', v.id].sort())
    await alert({ kind: 'weather', text: 'Very hot today.' })
    expect(says(v.id)).toHaveLength(1)
  })

  it('keeps what is told to it alone from other systems', async () => {
    const v = ensureVirtual('0.0.0')
    touchRobot(v.id, { mode: 'idle' }, undefined)
    updateSection('hooks', { enabled: true, url: 'http://hooks.test/in', events: ['alert'] })
    const calls = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).startsWith('http://hooks.test')).length
    const before = calls()
    await alert({ kind: 'timer', text: 'Your timer is done.', robotId: v.id })
    expect(calls()).toBe(before)
    await alert({ kind: 'timer', text: 'Your timer is done.', robotId: 'pb-one' })
    expect(calls()).toBe(before + 1)
  })

  it('hands a reminder that was set on it to the real robots once its page is closed', async () => {
    const v = ensureVirtual('0.0.0')
    const r = addReminder({ robotId: v.id, text: 'water the plants', dueAt: new Date() })
    await fire(r)
    expect(says().map((c) => (c.payload as { text: string }).text).join(' ')).toMatch(/water the plants/i)
    expect(missedBy(v.id)).toBe(0)
  })

  it('keeps a reminder for "what did I miss?" when there is nobody at all to say it', async () => {
    useDb().prepare("DELETE FROM robots WHERE id = 'pb-one'").run()
    ensureVirtual('0.0.0')
    await fire(addReminder({ text: 'call the dentist', dueAt: new Date() }))
    const rows = useDb().prepare('SELECT robot_id, delivery, text FROM notifications').all() as { robot_id: string | null; delivery: string; text: string }[]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ robot_id: null, delivery: 'missed' })
  })
})

describe('a demo and the diary', () => {
  const talk = (lines: string[]) => lines.forEach((heard) => saveConversation('pb-one', heard, 'I see.', 'happy', 10))
  beforeEach(() => updateSection('ai', { provider: 'openai', openaiKey: 'test' }))

  it('writes nothing about what the room said, whoever asks for the diary line', async () => {
    startDemo()
    noteDemo(getRobot('pb-one'))
    await new Promise((r) => setTimeout(r, 5))
    talk(['I have a job interview on Friday and I am nervous', 'what should I say in the interview about my last job', 'thank you that helps a lot with it'])
    // The timer set by an earlier conversation, and the button on the Memory page.
    expect(await writeDiary('pb-one')).toBeNull()
    expect(await writeDiary('pb-one', true)).toBeNull()
    expect(diaryLines(30, 10)).toHaveLength(0)
  })

  it('still writes up what the owner said before the demo began', async () => {
    talk(['I am planning a holiday trip to the coast next month', 'which coast is warmer in spring do you think', 'we will take the train there I think'])
    await new Promise((r) => setTimeout(r, 5))
    startDemo()
    noteDemo(getRobot('pb-one'))
    await new Promise((r) => setTimeout(r, 5))
    talk(['I have a job interview on Friday and I am nervous', 'what should I say in the interview about my last job', 'thank you that helps a lot with it'])
    const line = await writeDiary('pb-one', true)
    expect(line).toMatch(/trip/)
    expect(line).not.toMatch(/interview/)
  })

  it('ends for a robot that was out of reach when the switch went off', () => {
    startDemo()
    noteDemo(getRobot('pb-one'))
    expect(demoRun('pb-one')?.ended).toBeNull()
    // The robot goes quiet; the demo is switched off without it.
    useDb().prepare("UPDATE robots SET last_seen = ? WHERE id = 'pb-one'").run(new Date(Date.now() - 600_000).toISOString())
    stopDemo()
    tickDemo()
    expect(demoRun('pb-one')?.ended).toBeTruthy()
  })

  it('stays open for a robot that went quiet while away from home', () => {
    updateSection('demo', { whenAway: true })
    touchRobot('pb-one', { mode: 'idle', link: 'away' }, undefined)
    noteDemo(getRobot('pb-one'))
    useDb().prepare("UPDATE robots SET last_seen = ? WHERE id = 'pb-one'").run(new Date(Date.now() - 600_000).toISOString())
    tickDemo()
    expect(demoRun('pb-one')?.ended).toBeNull()
  })
})

describe('a server that runs for months', () => {
  it('keeps one quiz score, today\'s', () => {
    for (let d = 1; d <= 20; d++) kvSet(`quiz-score:2026-01-${String(d).padStart(2, '0')}`, { right: 1, total: 2 })
    quizScore(true)
    const kept = useDb().prepare("SELECT key FROM kv WHERE key LIKE 'quiz-score:%'").all()
    expect(kept).toHaveLength(1)
    expect(quizScore()).toEqual({ right: 1, total: 1 })
    expect(kvGet('quiz-score:2026-01-03', null)).toBeNull()
  })

  it('counts a check-in as late only when nothing explains the gap', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const beat = () => onHealth(getRobot('pb-one'), { uptime: 100 }, 2000)
      const lates = () => (useDb().prepare("SELECT late FROM health WHERE robot_id = 'pb-one' ORDER BY id DESC LIMIT 1").get() as { late: number }).late
      beat()
      // Ten seconds of silence for no reason: late.
      vi.advanceTimersByTime(10_000)
      beat()
      // It was handed twelve seconds of a story to say: not late.
      robotSpeaks('pb-one', 12_000)
      vi.advanceTimersByTime(13_000)
      beat()
      // Someone talked to it (recording, thinking): not late either.
      vi.advanceTimersByTime(2000)
      markActive('pb-one')
      vi.advanceTimersByTime(9000)
      beat()
      // The next sample (one every five minutes) carries the count.
      for (let s = 0; s < 5 * 60; s += 2) {
        vi.advanceTimersByTime(2000)
        beat()
      }
      // One late check-in in all: the first gap. (On main this said three.)
      expect(lates()).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
