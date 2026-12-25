import { describe, expect, it } from 'vitest'
import { costCents, money } from '../shared/cost'
import { applyCorrections, fixName, soundKey } from '../shared/hearing'
import { lookFor, pickFresh } from '../shared/look'
import { ReplyReader, SentenceCutter, spokenPieces } from '../shared/stream'
import { understand } from '../shared/understand'
import { before, current, now, scoreAll } from './score'

const o = { robotName: 'Pico', personalityNames: ['Pico', 'Grumble', 'Moss'], now }
const keys = (heard: string, extra = {}) => understand(heard, { ...o, ...extra })?.matches.map((m) => m.key).join('+') ?? 'ai'

describe('the test phrases', () => {
  // The score each group has reached. A change that drops one below its line has made the robot
  // understand less; raise a line when a group gets better. "holdout" was never tuned against.
  const least: Record<string, number> = { plain: 1, natural: 0.99, mangled: 0.98, several: 0.96, notCommands: 0.97, holdout: 0.9, followUps: 0.97 }

  it('scorecard: every group stays at the score it has reached', () => {
    const now_ = scoreAll(current)
    const then = scoreAll(before)
    if (process.env.PHRASE_SCORES) {
      const pct = (s: { right: number; of: number }) => `${String(Math.round((s.right / s.of) * 100)).padStart(3)}% (${s.right}/${s.of})`
      console.log(['| group        | now            | exact rules    |', '|--------------|----------------|----------------|', ...now_.map((s, i) => `| ${s.group.padEnd(12)} | ${pct(s).padEnd(14)} | ${pct(then[i]!).padEnd(14)} |`),
        `| ${'all'.padEnd(12)} | ${pct({ right: now_.reduce((n, s) => n + s.right, 0), of: now_.reduce((n, s) => n + s.of, 0) }).padEnd(14)} | ${pct({ right: then.reduce((n, s) => n + s.right, 0), of: then.reduce((n, s) => n + s.of, 0) }).padEnd(14)} |`].join('\n'))
      if (process.env.PHRASE_SCORES === 'wrong') console.log(now_.flatMap((s) => s.wrong.map((w) => `  ! ${s.group}: ${w}`)).join('\n'))
    }
    for (const s of now_) expect(s.right / s.of, `${s.group}: ${s.wrong.slice(0, 5).join('; ')}`).toBeGreaterThanOrEqual(least[s.group]!)
  })

  it('understands far more than exact matching did', () => {
    const total = (list: { right: number; of: number }[]) => list.reduce((n, s) => n + s.right, 0) / list.reduce((n, s) => n + s.of, 0)
    // (A quarter, not more: every new command adds plain phrases that exact matching also gets right.)
    expect(total(scoreAll(current))).toBeGreaterThan(total(scoreAll(before)) + 0.25)
  })
})

describe('misheard words', () => {
  it('puts the usual slips right', () => {
    expect(keys('set a time or for to minutes')).toBe('timer_set')
    expect(keys('Peeko, what time is it')).toBe('time')
    expect(keys('what\'s the whether like')).toBe('weather')
  })
  it('keeps the words of a reminder as they were said', () => {
    const u = understand('remind me at three to buy flour', o)
    expect(u?.matches[0]?.key).toBe('remind_set')
    expect(u?.matches[0]?.text).toContain('flour')
  })
  it('does not turn talk into commands', () => {
    expect(keys('I need to buy a house one day')).toBe('ai')
    expect(keys('What happened in 1066?')).toBe('ai')
    expect(keys('Do you think it is time I got a new job?')).toBe('ai')
  })
  it('uses the owner\'s own corrections', () => {
    expect(applyCorrections('switch to dune', [{ heard: 'dune', meant: 'Moss' }])).toBe('switch to Moss')
    expect(keys('be dune', { corrections: [{ heard: 'dune', meant: 'Moss' }] })).toBe('switch')
  })
  it('hears its own name through a mishearing', () => {
    expect(fixName('Pekoe, tell me a joke', 'Pico')).toMatch(/^Pico/)
    expect(soundKey('weather')).toBe(soundKey('whether'))
  })
})

describe('several things and follow-ups', () => {
  it('splits two requests, but not one that has an "and" of its own', () => {
    expect(keys('set a timer for ten minutes and add milk to the shopping list')).toBe('timer_set+list_add')
    expect(keys('add bread and butter to the shopping list')).toBe('list_add')
    expect(keys('remember that Tom and Jerry are the cats')).toBe('remember')
  })
  it('keeps a reminder whole when its own words hold an "and"', () => {
    const u = understand('remind me at 5 to call mum and get bread', o)!
    expect(u.matches.map((m) => m.key)).toEqual(['remind_set'])
    expect(u.matches[0]!.text).toBe('call mum and get bread')
    expect(keys('remind me at six to turn the oven off and stop the music')).toBe('remind_set')
    // A reminder that comes second is still its own request.
    expect(keys('add milk to the shopping list and remind me at 6pm to call mum')).toBe('list_add+remind_set')
  })
  it('lets a greeting give way to the request', () => {
    expect(keys('hello Pico, what time is it')).toBe('time')
  })
  it('leans on what was just done', () => {
    const timer = understand('set a timer for ten minutes', o)!.matches[0]!
    const last = { match: timer, at: now.getTime() }
    const changed = understand('make it fifteen', { ...o, last })!.matches[0]!
    expect(changed.key).toBe('timer_set')
    expect(changed.seconds).toBe(900)
    expect(keys('cancel that', { last })).toBe('timer_cancel')
    expect(keys('and tomorrow?', { last: { match: { key: 'weather' }, at: now.getTime() } })).toBe('weather_tomorrow')
  })
  it('forgets the last thing after a couple of minutes', () => {
    expect(keys('make it fifteen', { last: { match: { key: 'timer_set', seconds: 600 }, at: now.getTime() - 5 * 60_000 } })).toBe('ai')
  })
  it('judges "a couple of minutes" by the real clock when the robots live in another time zone', () => {
    // `now` is the wall clock where the robots are; the server's own clock is two hours behind it.
    const clock = now.getTime() - 2 * 3_600_000
    const last = { match: { key: 'timer_set', seconds: 600 }, at: clock - 20_000 }
    expect(keys('cancel that', { last, clock })).toBe('timer_cancel')
    expect(keys('make it fifteen', { last: { ...last, at: clock - 5 * 60_000 }, clock })).toBe('ai')
  })
  it('takes "louder" as the music while music plays', () => {
    expect(keys('louder', { musicPlaying: true })).toBe('music_volume')
    expect(keys('louder')).toBe('volume_up')
  })
})

describe('reading an answer while it is written', () => {
  const answer = JSON.stringify({ expression: 'happy', gesture: 'wave', chest: 'sun', actions: [{ type: 'remember', text: 'Likes "tea"', when: '', minutes: 0 }], say: 'Oh, hello there! It\'s 3.5 degrees out.\nA "brisk" one. Wear a coat, Dr. Jones would say so too.' })

  it('gives the look before the words and the words as they come', () => {
    const reader = new ReplyReader()
    let said = ''
    let lookAt = -1
    let wordsAt = -1
    for (let i = 0; i < answer.length; i += 7) {
      said += reader.push(answer.slice(i, i + 7))
      if (lookAt < 0 && reader.parts.expression && reader.parts.chest && reader.parts.actions) lookAt = i
      if (wordsAt < 0 && said) wordsAt = i
    }
    expect(reader.parts).toMatchObject({ expression: 'happy', gesture: 'wave', chest: 'sun' })
    expect(reader.parts.actions).toEqual([{ type: 'remember', text: 'Likes "tea"', when: '', minutes: 0 }])
    expect(said).toBe(JSON.parse(answer).say)
    expect(lookAt).toBeGreaterThanOrEqual(0)
    expect(lookAt).toBeLessThanOrEqual(wordsAt)
  })
  it('copes with every way of cutting the stream', () => {
    for (const size of [1, 2, 3, 5, 11, 64, 999]) {
      const reader = new ReplyReader()
      let said = ''
      for (let i = 0; i < answer.length; i += size) said += reader.push(answer.slice(i, i + size))
      expect(said, `pieces of ${size}`).toBe(JSON.parse(answer).say)
    }
  })
  it('cuts sentences where a voice can take a breath', () => {
    expect(spokenPieces('Oh, hello there! It\'s 3.5 degrees out. A brisk one. Wear a coat, Dr. Jones would say so too.')).toEqual([
      'Oh, hello there! It\'s 3.5 degrees out.',
      'A brisk one. Wear a coat, Dr. Jones would say so too.',
    ])
    const cutter = new SentenceCutter()
    expect(cutter.push('This is the first sentence of the reply. And th')).toEqual(['This is the first sentence of the reply.'])
    expect(cutter.push('is is the second one')).toEqual([])
    expect(cutter.flush()).toEqual(['And this is the second one'])
  })
})

describe('faces that fit the words', () => {
  it('livens up a plain look', () => {
    expect(lookFor('Oh no, that\'s awful. Poor you.')).toMatchObject({ expression: 'sad' })
    expect(lookFor('It looks like rain later.', { expression: 'neutral', chest: 'speaking' })).toMatchObject({ chest: 'rain' })
    expect(lookFor('What would you like to do?').expression).toBe('thinking')
  })
  it('leaves a chosen look alone', () => {
    expect(lookFor('It looks like rain later.', { expression: 'excited', chest: 'sparkle', gesture: 'cheer' })).toEqual({ expression: 'excited', chest: 'sparkle', gesture: 'cheer' })
  })
  it('does not say the same line twice running', () => {
    const lines = ['a', 'b', 'c']
    let recent: string[] = []
    for (let i = 0; i < 40; i++) {
      const next = pickFresh(lines, recent)
      expect(next).not.toBe(recent.at(-1))
      recent = [...recent, next].slice(-2)
    }
    expect(pickFresh(['only'], ['only'])).toBe('only')
  })
})

describe('what an answer costs', () => {
  it('counts cached tokens at their lower price', () => {
    const full = costCents('claude-opus-5-6', { input: 2000, output: 100, cacheRead: 0, cacheWrite: 0 })!
    const cached = costCents('claude-opus-5-6', { input: 200, output: 100, cacheRead: 1800, cacheWrite: 0 })!
    expect(full).toBeCloseTo(1, 5)
    expect(cached).toBeLessThan(full / 2)
    expect(costCents('some-local-model', { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 })).toBeNull()
  })
  it('says small amounts plainly', () => {
    expect(money(0)).toBe('nothing')
    expect(money(0.04)).toBe('under 0.1 cents')
    expect(money(12.4)).toBe('12 cents')
    expect(money(135)).toBe('$1.35')
  })
})
