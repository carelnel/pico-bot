import { freshData, secretOf } from './setup'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { WakeEntry } from '../../shared/wakeLog'
import { wakeAdvice } from '../../shared/wakeLog'
import { whySteps, whyTotal, whyWords } from '../../shared/why'
import { replyToRobot } from '../../server/utils/respond'
import { announce, conversations, pair, saveConversation, touchRobot } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'
import { clearWakes, noteWake, notMe, wakeEntries, wakeHeard, wakePeak, markWake } from '../../server/utils/wakeLog'
import { hideUnclear, unclearPhrases } from '../../server/utils/why'

vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => readdirSync('personalities'), getItem: async (key: string) => readFileSync(join('personalities', key), 'utf8') })

beforeEach(() => {
  freshData()
  pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1) }, undefined).code!)
  touchRobot('pb-one', { mode: 'idle' }, undefined)
  updateSection('ai', { provider: 'none' })
})

describe('why it answered that way', () => {
  it('is kept with the conversation: who answered, how it was asked and what took the time', async () => {
    await replyToRobot('pb-one', 'what time is it', undefined, undefined, { hearing: { how: 'word', whisper: 'base', pauseMs: 1000, hearMs: 640 } })
    const [c] = conversations('pb-one', 1)
    expect(c!.why).toMatchObject({ by: 'command', how: 'word', whisper: 'base', pauseMs: 1000, hearMs: 640 })
    expect(c!.why!.commands).toHaveLength(1)
    expect(whyWords(c!.why!)).not.toBe('')
    const steps = whySteps(c!.why!)
    expect(steps.filter((s) => s.slowest)).toHaveLength(1)
    expect(whyTotal(c!.why!)).toBeGreaterThanOrEqual(1640)
  })
})

describe('scrolling back through what was said', () => {
  it('goes on from the oldest one you have, also in a search', () => {
    for (let i = 1; i <= 7; i++) saveConversation('pb-one', `question ${i}`, i % 2 ? 'odd' : 'even', null, 10)
    const heard = (list: { heard: string }[]) => list.map((c) => c.heard)
    const first = conversations('pb-one', 3)
    expect(heard(first)).toEqual(['question 7', 'question 6', 'question 5'])
    expect(heard(conversations('pb-one', 3, '', first.at(-1)!.id))).toEqual(['question 4', 'question 3', 'question 2'])
    expect(heard(conversations('pb-one', 2, 'odd', first.at(-1)!.id))).toEqual(['question 3', 'question 1'])
  })
})

describe('what it didn\'t understand', () => {
  it('lists what nothing could answer, counted, until there is a command for it', async () => {
    await replyToRobot('pb-one', 'flombinate the grobbles')
    await replyToRobot('pb-one', 'Flombinate the grobbles!')
    await replyToRobot('pb-one', 'what time is it')
    expect(unclearPhrases()).toMatchObject([{ reason: 'no_ai', times: 2, robotId: 'pb-one' }])
    updateSection('own', { commands: [{ id: 'g', phrases: ['flombinate the grobbles'], reply: 'Done.', expression: 'happy', chest: 'check', gesture: 'none', url: '', method: 'GET', body: '', failed: '', steps: [], at: '', days: [], robot: '' }] })
    expect(unclearPhrases()).toEqual([])
  })

  it('takes one off the list, and brings it back when it is said again', async () => {
    await replyToRobot('pb-one', 'flombinate the grobbles')
    hideUnclear('flombinate the grobbles')
    expect(unclearPhrases()).toEqual([])
    await new Promise((r) => setTimeout(r, 5))
    await replyToRobot('pb-one', 'flombinate the grobbles')
    expect(unclearPhrases()).toHaveLength(1)
  })

  it('notices an AI that was lost, and somebody who had to say it again', () => {
    const talk = (heard: string, reply: string) => saveConversation('pb-one', heard, reply, 'happy', 'ai', 900, { by: 'ai' } as never)
    talk('put the wotsit on the thing', 'Sorry, I didn\'t quite catch that.')
    talk('order more printer paper', 'Paper is made of wood.')
    talk('order more printer papers', 'I can\'t order things yet.')
    talk('why is the sky blue', 'Because of how air scatters light. I don\'t know who first saw it.')
    expect(Object.fromEntries(unclearPhrases().map((u) => [u.phrase, u.reason]))).toEqual({ 'put the wotsit on the thing': 'ai_lost', 'order more printer paper': 'again' })
  })
})

describe('false wake-ups', () => {
  const wake = (score: number, heard: string) => {
    const id = noteWake({ robotId: 'pb-one', engine: 'openwakeword', word: 'hey_jarvis', score })
    wakeHeard(id, heard)
    return id
  }

  it('are kept with how sure it was at its clearest, and can be marked and cleared', () => {
    const id = wake(0.5, '')
    wakePeak(id, 0.8)
    wakePeak(id, 0.6)
    expect(wakeEntries('pb-one')).toMatchObject([{ score: 0.8, heard: '', mark: null }])
    expect(markWake(id, 'false')).toMatchObject({ mark: 'false' })
    expect(clearWakes('pb-one')).toBe(1)
  })

  it('are marked by saying "that wasn\'t me"', async () => {
    wake(0.6, 'what a lovely evening')
    const r = await replyToRobot('pb-one', 'that wasn\'t me')
    expect(r.command).toBe('false_wake')
    expect(wakeEntries('pb-one')[0]!.mark).toBe('false')
  })

  it('means the one before when it had to be called to be told', () => {
    wake(0.6, '')
    wake(0.9, 'that wasn\'t me')
    expect(notMe('pb-one', 'that wasn\'t me')).toBe(true)
    expect(wakeEntries('pb-one').map((e) => e.mark)).toEqual([null, 'false'])
  })

  it('does not pretend when it hasn\'t woken up', () => {
    expect(notMe('pb-one', 'that wasn\'t me')).toBe(false)
  })
})

describe('advice on the sensitivity', () => {
  const list = (falses: number[], reals: number[]): WakeEntry[] => [...falses.map((s) => [s, 'false'] as const), ...reals.map((s) => [s, 'real'] as const)].map(([score, mark], id) => ({ id, robotId: 'x', at: '', engine: 'openwakeword', word: 'w', score, heardWord: null, heard: '', mark }))
  const now = { engine: 'openwakeword' as const, word: 'w', sensitivity: 0.5 }

  it('turns it down just far enough', () => {
    expect(wakeAdvice(list([0.52, 0.58], [0.9, 0.95, 0.99]), now)).toMatchObject({ kind: 'lower', sensitivity: 0.4, stops: 2, keeps: 3 })
  })
  it('suggests another word when the false ones sound just like it', () => {
    expect(wakeAdvice(list([0.97, 0.98], [0.6, 0.7, 0.9]), now)).toMatchObject({ kind: 'word' })
  })
  it('waits until it knows enough, and says nothing without false ones', () => {
    expect(wakeAdvice(list([0.6], [0.9]), now).kind).toBe('more')
    expect(wakeAdvice(list([], [0.9, 0.9, 0.9]), now).kind).toBe('none')
  })
  it('counts only the word it listens for now, and only what would still wake it', () => {
    expect(wakeAdvice(list([0.6, 0.6], [0.9, 0.9, 0.9]), { ...now, word: 'other' }).kind).toBe('none')
    expect(wakeAdvice(list([0.6, 0.6], [0.9, 0.9, 0.9]), { ...now, sensitivity: 0.3 }).kind).toBe('none')
  })
})
