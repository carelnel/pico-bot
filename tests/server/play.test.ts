import { freshData, secretOf } from './setup'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusFor, pauseFocus, resumeFocus, skipBreak, startFocus, tickFocus } from '../../server/utils/day'
import { activeGame, bestRounds, endGame, learnedThings, playTally } from '../../server/utils/games'
import { pausedShow, performing, showFor, showOnDone, showOnHeartbeat, stopShow } from '../../server/utils/perform'
import { saveOwnStory, allStories, removeOwnStory, stretchPlan } from '../../server/utils/play'
import { interruptRobot, replyToRobot, tellRobot } from '../../server/utils/respond'
import { announce, finishCommand, pair, takeCommands, touchRobot } from '../../server/utils/robots'
import { getSettings, settingsFor, updateSection } from '../../server/utils/settings'
import { stories } from '../../shared/stories'
import { findThing, traits } from '../../shared/twenty'

// No speech service and no AI in tests: replies come without a voice.
vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

const robot = 'pb-one'

beforeEach(() => {
  freshData()
  pair(robot, announce({ id: robot, secret: secretOf(1) }, undefined).code!)
  touchRobot(robot, { mode: 'idle' }, undefined)
  updateSection('ai', { provider: 'none' })
  // Games and shows are kept in memory, and a newly paired robot is sent a little hello.
  endGame(robot)
  stopShow(robot, false)
  takeCommands(robot)
})

/** Time moves on, and the robot is still there. */
function later(ms: number) {
  vi.setSystemTime(Date.now() + ms)
  touchRobot(robot, { mode: 'idle' }, undefined)
}
afterEach(() => vi.useRealTimers())

/** One check-in of the robot: reports what it finished, and takes what is waiting. */
async function checkIn(done: { id: number; ok: boolean }[] = [], mode = 'idle') {
  for (const d of done) {
    finishCommand(robot, d.id, d.ok, d.ok ? undefined : 'interrupted')
    showOnDone(robot, d.id, d.ok)
  }
  await showOnHeartbeat(robot, mode)
  return takeCommands(robot)
}

/** Plays a show to its end the way a robot would, and returns everything it was told to say. */
async function watch(first: { id: number; ok: boolean }[] = [], limit = 40) {
  const said: { text: string; expression?: string; gesture?: string; show?: string }[] = []
  let done = first
  for (let i = 0; i < limit; i++) {
    const commands = await checkIn(done)
    done = commands.map((c) => ({ id: c.id, ok: true }))
    for (const c of commands) if (c.type === 'say') said.push(c.payload as never)
    if (!commands.length && !performing(robot)) break
  }
  return said
}

describe('twenty questions, the robot guessing', () => {
  it('asks its way to the thing you thought of', async () => {
    const secret = findThing('penguin')!
    let reply = await replyToRobot(robot, 'let\'s play twenty questions')
    expect(reply.listen).toBe(true)
    expect(activeGame(robot)?.kind).toBe('twenty_guess')
    let won = false
    for (let i = 0; i < 25 && activeGame(robot); i++) {
      const trait = traits.find((t) => reply.say.includes(t.ask))
      const answer = trait ? ((secret.t[trait.key] ?? 0) === 1 ? 'yes' : (secret.t[trait.key] ?? 0) === 0.5 ? 'sometimes' : 'no') : reply.say.includes(secret.name) ? 'yes' : 'no'
      reply = await replyToRobot(robot, answer)
      if (!activeGame(robot) && reply.say.includes('penguin')) won = true
    }
    expect(won).toBe(true)
    expect(reply.gesture).toBe('cheer')
    expect(playTally().robotGuessed).toBe(1)
  })

  it('asks again when the answer is not a yes or a no', async () => {
    const first = await replyToRobot(robot, 'twenty questions')
    const again = await replyToRobot(robot, 'purple monkey dishwasher')
    expect(again.command).toBe('game_answer')
    expect(activeGame(robot)?.kind).toBe('twenty_guess')
    const question = traits.find((t) => first.say.includes(t.ask))!
    expect(again.say).toContain(question.ask)
  })

  it('learns the thing it could not guess, and knows it next time', async () => {
    // Something it has never heard of: indoors, electric, held in one hand.
    const facts: Record<string, string> = { made: 'yes', electric: 'yes', indoors: 'yes', handheld: 'yes', tool: 'yes' }
    let reply = await replyToRobot(robot, 'twenty questions')
    for (let i = 0; i < 30 && activeGame(robot); i++) {
      const game = activeGame(robot)
      if (game?.kind === 'twenty_guess' && game.lost) break
      const trait = traits.find((t) => reply.say.includes(t.ask))
      reply = await replyToRobot(robot, trait ? facts[trait.key] ?? 'no' : 'no')
    }
    expect(reply.say).toMatch(/what (was it|were you thinking of)/i)
    reply = await replyToRobot(robot, 'It was an electric toothbrush')
    expect(reply.say.toLowerCase()).toContain('an electric toothbrush')
    expect(activeGame(robot)).toBeNull()
    expect(learnedThings().map((t) => t.name)).toEqual(['an electric toothbrush'])
    expect(playTally().robotStumped).toBe(1)
  })

  it('"stop" ends the game', async () => {
    await replyToRobot(robot, 'twenty questions')
    await replyToRobot(robot, 'stop')
    expect(activeGame(robot)).toBeNull()
  })
})

describe('twenty questions, you guessing', () => {
  it('answers your questions, gives a hint, and says when you have it', async () => {
    const start = await replyToRobot(robot, 'you think of something')
    expect(start.listen).toBe(true)
    const game = activeGame(robot)
    if (game?.kind !== 'twenty_think') throw new Error('no game')
    const secret = game.secret
    const alive = await replyToRobot(robot, 'Is it alive?')
    expect(alive.command).toBe('game_answer')
    expect(alive.expression).toBe(secret.t.alive === 1 ? 'happy' : secret.t.alive === 0.5 ? 'thinking' : 'neutral')
    const hint = await replyToRobot(robot, 'give me a hint')
    expect(hint.say.length).toBeGreaterThan(10)
    const odd = await replyToRobot(robot, 'what is your favourite colour')
    expect(odd.expression).toBe('confused')
    expect(activeGame(robot)?.kind).toBe('twenty_think')
    const wrong = await replyToRobot(robot, secret.name === 'a kettle' ? 'is it a penguin' : 'is it a kettle')
    expect(wrong.say).toMatch(/not|no/i)
    const right = await replyToRobot(robot, `Is it ${secret.name}?`)
    expect(right.say).toContain(secret.name)
    expect(right.gesture).toBe('cheer')
    expect(activeGame(robot)).toBeNull()
    expect(playTally().youGuessed).toBe(1)
  })

  it('tells you what it was when you give up', async () => {
    await replyToRobot(robot, 'think of something and I\'ll guess')
    const game = activeGame(robot)
    if (game?.kind !== 'twenty_think') throw new Error('no game')
    const reply = await replyToRobot(robot, 'I give up')
    expect(reply.say).toContain(game.secret.name)
    expect(activeGame(robot)).toBeNull()
  })
})

describe('the quiz', () => {
  it('runs a round on a topic and keeps the best score', async () => {
    let reply = await replyToRobot(robot, 'quiz me on space')
    expect(reply.say).toMatch(/space/)
    const game = activeGame(robot)
    if (game?.kind !== 'quiz') throw new Error('no quiz')
    expect(game.questions).toHaveLength(getSettings().play.quizRound)
    expect(game.questions.every((q) => q.topic === 'space')).toBe(true)
    for (let i = 0; i < 5; i++) {
      const now = activeGame(robot)
      if (now?.kind !== 'quiz') break
      reply = await replyToRobot(robot, 'ABC'[now.questions[now.n]!.right]!)
    }
    expect(activeGame(robot)).toBeNull()
    expect(reply.say).toMatch(/five out of five|perfect round/)
    expect(bestRounds().space).toMatchObject({ right: 5, of: 5 })
    expect((await replyToRobot(robot, 'what\'s my quiz score')).say).toMatch(/five out of five/)
  })

  it('takes the number of questions asked for', async () => {
    await replyToRobot(robot, 'ten questions about animals')
    const game = activeGame(robot)
    expect(game?.kind === 'quiz' && game.questions.length).toBe(10)
  })

  it('names its topics for a subject it has no questions on (without an AI)', async () => {
    const reply = await replyToRobot(robot, 'quiz me on formula one')
    expect(reply.say).toMatch(/animals/)
    expect(activeGame(robot)).toBeNull()
  })
})

describe('a story, acted out', () => {
  it('is handed over a scene at a time, each with its face, after the introduction is said', async () => {
    const reply = await replyToRobot(robot, 'tell me a story about a dragon')
    const dragon = stories.find((s) => s.id === 'dragon')!
    expect(reply.say).toContain(dragon.title)
    expect(reply.listen).toBeFalsy()
    expect(showFor(robot)).toMatchObject({ title: dragon.title, step: 0 })
    // Still saying the introduction: nothing yet.
    expect(await checkIn([], 'speaking')).toEqual([])
    const first = await checkIn()
    expect(first.map((c) => c.type)).toEqual(['say'])
    expect(first[0]!.payload).toMatchObject({ text: dragon.scenes[0]!.say, expression: dragon.scenes[0]!.face })
    // Until that scene is done there is no next one.
    expect(await checkIn()).toEqual([])
    const rest = await watch([{ id: first[0]!.id, ok: true }])
    expect(rest).toHaveLength(dragon.scenes.length - 1)
    const said = [first[0]!.payload as { text: string }, ...rest].map((c) => c.text)
    expect(said.slice(0, -1)).toEqual(dragon.scenes.slice(0, -1).map((s) => s.say))
    expect(said.at(-1)).toMatch(/The end\.$/)
    expect(rest.some((c) => c.gesture)).toBe(true)
    expect(rest.some((c) => c.show)).toBe(true)
    expect(performing(robot)).toBe(false)
    expect(playTally().stories).toBe(1)
  })

  it('stops where it was when the robot is interrupted, and carries on from that scene', async () => {
    await replyToRobot(robot, 'tell me a funny story')
    const one = await checkIn()
    const two = await checkIn([{ id: one[0]!.id, ok: true }])
    const third = await checkIn([{ id: two[0]!.id, ok: true }])
    // The talk button, in the middle of the third scene.
    finishCommand(robot, third[0]!.id, false, 'interrupted')
    showOnDone(robot, third[0]!.id, false)
    interruptRobot(robot)
    expect(performing(robot)).toBe(false)
    expect(pausedShow(robot)).toBeTruthy()
    expect(await checkIn()).toEqual([])
    const reply = await replyToRobot(robot, 'carry on')
    expect(reply.command).toBe('story_continue')
    const again = await checkIn()
    expect((again[0]!.payload as { text: string }).text).toBe((third[0]!.payload as { text: string }).text)
  })

  it('stops when someone says something else', async () => {
    await replyToRobot(robot, 'tell me a story')
    await checkIn()
    await replyToRobot(robot, 'what time is it')
    expect(performing(robot)).toBe(false)
    expect(pausedShow(robot)).toBeTruthy()
  })

  it('typed in the portal, the story follows the reply', async () => {
    const reply = await tellRobot(robot, 'tell me a bedtime story')
    const story = stories.find((s) => reply.say.includes(s.title))!
    expect(story.kind).toBe('bedtime')
    const first = await checkIn()
    // The reply itself, and nothing of the story until the robot has said it.
    expect(first.map((c) => (c.payload as { text: string }).text)).toEqual([reply.say])
    const next = await checkIn([{ id: first[0]!.id, ok: true }])
    expect((next[0]!.payload as { text: string }).text).toBe(story.scenes[0]!.say)
  })

  it('is plain words when the robot is muted', async () => {
    updateSection('sound', { muted: true })
    const reply = await replyToRobot(robot, 'tell me a story about a dragon')
    expect(reply.say).toMatch(/The end\.$/)
    expect(performing(robot)).toBe(false)
  })

  it('tells a story of your own', async () => {
    const saved = saveOwnStory({ title: 'The Loyal Stapler', kind: 'funny', text: '[happy] There once was a stapler.\n[sad droop] It ran out of staples.\n[excited cheer star] Then someone refilled it.' })!
    expect(saved.scenes).toHaveLength(3)
    expect(allStories()[0]!.title).toBe('The Loyal Stapler')
    const reply = await replyToRobot(robot, 'tell me a story about a stapler')
    expect(reply.say).toContain('The Loyal Stapler')
    const said = await watch()
    expect(said.map((c) => c.expression)).toEqual(['happy', 'sad', 'excited'])
    expect(said[2]).toMatchObject({ gesture: 'cheer', show: 'star' })
    expect(saveOwnStory({ title: 'Empty', kind: 'funny', text: '   ' })).toBeNull()
    expect(removeOwnStory(saved.id)).toBe(true)
    expect(allStories()).toHaveLength(stories.length)
  })
})

describe('a guided stretch', () => {
  it('moves its arms for each step and waits while you hold it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const reply = await replyToRobot(robot, 'let\'s stretch')
    expect(reply.command).toBe('stretch')
    const plan = stretchPlan()
    const first = await checkIn()
    expect(first.map((c) => c.type)).toEqual(['servo', 'say'])
    // Done, but the hold is not over: nothing yet.
    expect(await checkIn(first.map((c) => ({ id: c.id, ok: true })))).toEqual([])
    later((plan.steps[0]!.holdMs ?? 0) + 100)
    const second = await checkIn()
    expect(second.find((c) => c.type === 'servo')!.payload).toMatchObject(plan.steps[1]!.servo!)
    expect((second.find((c) => c.type === 'say')!.payload as { text: string }).text).toBe(plan.steps[1]!.say)
  })
})

describe('focus in rounds', () => {
  it('goes session, break, session, and ends after the last one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    updateSection('day', { breakMinutes: 5 })
    const said = () => takeCommands(robot).filter((c) => c.type === 'say').map((c) => (c.payload as { text: string }).text).join(' ')
    await startFocus(robot, 600, 2)
    expect(settingsFor(robot).sound.mode).toBe('dnd')
    later(601_000)
    await tickFocus()
    expect(focusFor(robot)).toMatchObject({ phase: 'break', round: 1, rounds: 2 })
    expect(settingsFor(robot).sound.mode).not.toBe('dnd')
    expect(said()).toMatch(/round one of two/i)
    later(301_000)
    await tickFocus()
    expect(focusFor(robot)).toMatchObject({ phase: 'focus', round: 2, rounds: 2 })
    expect(settingsFor(robot).sound.mode).toBe('dnd')
    expect(said()).toMatch(/round two of two/i)
    later(601_000)
    await tickFocus()
    expect(focusFor(robot)).toBeNull()
    expect(settingsFor(robot).sound.mode).not.toBe('dnd')
    expect(said()).toMatch(/two rounds/i)
  })

  it('pauses and carries on with the time that was left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await startFocus(robot, 600)
    later(200_000)
    expect((await replyToRobot(robot, 'pause the focus session')).command).toBe('focus_pause')
    expect(focusFor(robot)!.pausedLeft).toBe(400)
    expect(settingsFor(robot).sound.mode).not.toBe('dnd')
    later(3_600_000)
    await tickFocus()
    expect(focusFor(robot)!.phase).toBe('focus')
    // "Carry on" means the session, when no story is waiting.
    expect((await replyToRobot(robot, 'carry on')).say).toMatch(/six minutes|to go|left/i)
    expect(focusFor(robot)!.pausedLeft).toBeUndefined()
    expect(Math.round((Date.parse(focusFor(robot)!.endsAt) - Date.now()) / 1000)).toBe(400)
    expect(settingsFor(robot).sound.mode).toBe('dnd')
    expect(await pauseFocus(robot)).toBeTruthy()
    expect(await resumeFocus(robot)).toBeTruthy()
  })

  it('skips a break by voice', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await startFocus(robot, 600, 3)
    expect(await skipBreak(robot)).toBeNull()
    later(601_000)
    await tickFocus()
    const reply = await replyToRobot(robot, 'skip the break')
    expect(reply.say).toMatch(/round two of three/i)
    expect(focusFor(robot)).toMatchObject({ phase: 'focus', round: 2 })
    expect((await replyToRobot(robot, 'which round am I on')).say).toMatch(/round two of three/i)
  })

  it('"pomodoro" is the whole set', async () => {
    const reply = await replyToRobot(robot, 'pomodoro')
    expect(focusFor(robot)).toMatchObject({ round: 1, rounds: getSettings().day.focusRounds })
    expect(reply.say).toMatch(/four rounds/)
    await replyToRobot(robot, 'stop the focus session')
    await replyToRobot(robot, 'start a focus session')
    expect(focusFor(robot)).toMatchObject({ rounds: 1 })
  })
})

// Where the games meet demo mode: guests may play, and nothing of the owner's comes out or goes in.
describe('games in front of an audience (demo mode)', () => {
  beforeEach(() => void updateSection('demo', { on: true, until: '' }))

  it('plays twenty questions with a guest, and learns nothing new from the room', async () => {
    const facts: Record<string, string> = { made: 'yes', electric: 'yes', indoors: 'yes', handheld: 'yes', tool: 'yes' }
    let reply = await replyToRobot(robot, 'twenty questions')
    expect(activeGame(robot)?.kind).toBe('twenty_guess')
    for (let i = 0; i < 30 && activeGame(robot); i++) {
      const game = activeGame(robot)
      if (game?.kind === 'twenty_guess' && game.lost) break
      const trait = traits.find((t) => reply.say.includes(t.ask))
      reply = await replyToRobot(robot, trait ? facts[trait.key] ?? 'no' : 'no')
    }
    reply = await replyToRobot(robot, 'It was an electric toothbrush')
    expect(activeGame(robot)).toBeNull()
    expect(learnedThings()).toEqual([])
    // With the memory left open on the Demo page, it learns as it does at home.
    updateSection('demo', { hide: { ...getSettings().demo.hide, memory: false } })
    reply = await replyToRobot(robot, 'twenty questions')
    for (let i = 0; i < 30 && activeGame(robot); i++) {
      const game = activeGame(robot)
      if (game?.kind === 'twenty_guess' && game.lost) break
      const trait = traits.find((t) => reply.say.includes(t.ask))
      reply = await replyToRobot(robot, trait ? facts[trait.key] ?? 'no' : 'no')
    }
    await replyToRobot(robot, 'It was an electric toothbrush')
    expect(learnedThings().map((t) => t.name)).toEqual(['an electric toothbrush'])
  })

  it('acts out a story and runs a quiz for guests, while the owner\'s lists stay shut', async () => {
    await replyToRobot(robot, 'tell me a story')
    expect(showFor(robot)).toBeTruthy()
    const said = await watch()
    expect(said.length).toBeGreaterThan(3)
    expect(said.some((s) => s.show)).toBe(true)
    const quiz = await replyToRobot(robot, 'quiz me')
    expect(activeGame(robot)?.kind).toBe('quiz')
    expect(quiz.listen).toBe(true)
    endGame(robot)
    const shut = await replyToRobot(robot, 'what is on my shopping list')
    expect(shut.expression).toBe('wink')
    expect(shut.say).not.toMatch(/nothing on|is empty|list has/i)
  })
})
