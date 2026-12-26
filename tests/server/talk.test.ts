import { freshData, secretOf } from './setup'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { heartbeatSchema } from '../../shared/protocol'
import { alert } from '../../server/utils/notify'
import { keepMemory } from '../../server/utils/memory'
import { forgetMemories, memories, pendingReminders } from '../../server/utils/reminders'
import type { Asked } from '../../server/utils/respond'
import { interruptRobot, replyToRobot } from '../../server/utils/respond'
import { announce, commandHistory, pair, queueCommand, touchRobot } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'

// No speech service and no AI in tests: replies come without a voice.
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

beforeEach(() => {
  freshData()
  pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1) }, undefined).code!)
  touchRobot('pb-one', { mode: 'idle' }, undefined)
  updateSection('ai', { provider: 'none' })
})

describe('cutting a reply short', () => {
  it('drops what goes with the reply, and keeps an alert that is waiting its turn', async () => {
    await alert({ kind: 'reminder', text: 'Time to call mum', robotId: 'pb-one' })
    queueCommand('pb-one', { type: 'listen' }, 'system')
    queueCommand('pb-one', { type: 'say', text: 'typed in the portal' }, 'portal')
    queueCommand('pb-one', { type: 'say', text: 'a bit of chatter' }, 'quirk')
    interruptRobot('pb-one')
    const waiting = commandHistory('pb-one', 50, undefined, true).filter((c) => c.status === 'queued' && (c.type === 'say' || c.type === 'listen'))
    expect(waiting.map((c) => c.type)).toEqual(['say'])
    expect(waiting[0]!.payload).toMatchObject({ text: 'Time to call mum' })
  })
})

describe('"cancel that" after a timer', () => {
  it('cancels the timer just started, not the one that ends soonest', async () => {
    await replyToRobot('pb-one', 'set a pasta timer for 3 minutes')
    await replyToRobot('pb-one', 'set a timer for 20 minutes')
    await replyToRobot('pb-one', 'cancel that')
    expect(pendingReminders({ robotId: 'pb-one', kind: 'timer' }).map((t) => t.text)).toEqual(['pasta'])
  })
})

describe('the microphone it opened itself', () => {
  it('says nothing when nobody answers its question, and "didn\'t catch that" after a button press', async () => {
    const asked = await replyToRobot('pb-one', 'quiz me')
    expect(asked.listen).toBe(true)
    const silence = await replyToRobot('pb-one', '')
    expect(silence).toMatchObject({ say: '', audio: null })
    const pressed = await replyToRobot('pb-one', '')
    expect(pressed.say).not.toBe('')
  })
})

describe('a conversation', () => {
  const say = (heard: string, asked: Asked) => replyToRobot('pb-one', heard, 16000, Date.now(), { asked })
  const queued = () => commandHistory('pb-one', 50, undefined, true).filter((c) => c.type === 'listen')

  it('goes on after every answer until nobody says anything', async () => {
    expect(await say('flip a coin', 'talk')).toMatchObject({ again: 'talk', open: true })
    expect(await say('what time is it', 'more')).toMatchObject({ again: 'talk' })
    // The clock face it shows after telling the time would hide that it is listening.
    expect((await say('what time is it', 'more')).after).toBeUndefined()
    const silence = await say('', 'more')
    expect(silence).toMatchObject({ say: '', audio: null })
    expect(silence.again ?? null).toBeNull()
    // The robot does the listening by itself: nothing is sent after it.
    expect(queued()).toEqual([])
  })

  it('ends when told so, and for things that need its speaker or its rest', async () => {
    for (const bye of ['that\'s all', 'goodbye', 'go to sleep', 'never mind', 'end the conversation', 'breathe with me', 'tell me a story']) {
      const reply = await say(bye, 'more')
      expect(reply, bye).toMatchObject({ heard: bye, again: null, open: false })
    }
  })

  it('a tap is for one question, but a game or "let\'s talk" listens again', async () => {
    expect(await say('flip a coin', 'tap')).toMatchObject({ again: null, open: true })
    expect(await say('let\'s talk', 'tap')).toMatchObject({ command: 'talk_start', again: 'talk' })
    expect(await say('let\'s play twenty questions', 'tap')).toMatchObject({ again: 'answer' })
    for (let i = 0; i < 6; i++) expect((await say('yes', 'answer')).again, `answer ${i + 1}`).toBe('answer')
    expect((await say('stop', 'answer')).again).toBeNull()
    expect(queued()).toEqual([])
  })

  it('a television can\'t keep it going for ever', async () => {
    let n = 1
    for (let last = await say('flip a coin', 'talk'); last.again === 'talk' && n < 200; n++) last = await say('flip a coin', 'more')
    expect(n).toBe(60)
  })

  it('a robot from before this is sent "listen", as it always was', async () => {
    const reply = await replyToRobot('pb-one', 'quiz me')
    expect(reply.again).toBeUndefined()
    expect(queued()).toHaveLength(1)
  })
})

describe('forgetting on the AI\'s say-so', () => {
  it('forgets the one fact meant, never everything that shares a word', () => {
    for (const fact of ['My sister is called Anna', 'The dog is called Biscuit', 'The doctor is called Dr Naidoo', 'My mother likes the weather there']) keepMemory(fact, 'told')
    expect(forgetMemories('the sister\'s name', false, true).map((m) => m.text)).toEqual(['My sister is called Anna'])
    expect(memories()).toHaveLength(3)
    expect(forgetMemories('the holiday plans', false, true)).toEqual([])
    expect(memories()).toHaveLength(3)
  })
})

describe('a check-in from a robot that was out of touch for days', () => {
  it('is taken, with only the newest things that happened', () => {
    const events = Array.from({ length: 150 }, (_, i) => ({ type: 'presence', detail: String(i % 2) }))
    const parsed = heartbeatSchema.safeParse({ state: { mode: 'idle' }, events: [...events, { type: 'touch' }] })
    expect(parsed.success).toBe(true)
    expect(parsed.data!.events).toHaveLength(100)
    expect(parsed.data!.events!.at(-1)).toEqual({ type: 'touch' })
  })
})
