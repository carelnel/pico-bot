import { describe, expect, it } from 'vitest'
import { chestKeys } from '../shared/chest'
import { matchCommand } from '../shared/commands'
import { expressionKeys, gestureKeys } from '../shared/face'
import { pickQuestions, quizBank, quizTopics, shuffled, topicOf } from '../shared/quiz'
import { MAX_SCENES, MAX_SCENE_LETTERS, findStory, parseScene, parseScenes, stories, storyKinds, writeScenes } from '../shared/stories'
import type { Thing } from '../shared/twenty'
import { MAX_QUESTIONS, answerQuestion, findThing, hintFor, learnThing, newGuesser, nextMove, parseYesNo, things, traitOf, traits } from '../shared/twenty'

const m = (said: string) => matchCommand(said, 'Pico', ['Pico', 'Grumble'], new Date(2026, 11, 24, 10, 0))

/** A seeded dice, so a failing run can be repeated. */
function dice(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

/** Plays a whole game against someone thinking of `secret`; `slip` is the question they answer wrongly. */
function play(secret: Thing, pool: Thing[], random: () => number, slip = -1) {
  const g = newGuesser()
  for (let turn = 0; turn < MAX_QUESTIONS; turn++) {
    const move = nextMove(g, pool, random)
    if ('stuck' in move) return { won: false, asked: g.asked }
    g.asked += 1
    if ('guess' in move) {
      if (move.guess === secret.name) return { won: true, asked: g.asked }
      g.rejected.push(move.guess)
    } else {
      const truth = secret.t[move.trait] ?? 0
      g.answers[move.trait] = turn === slip && truth !== 0.5 ? 1 - truth : truth
    }
  }
  return { won: false, asked: g.asked }
}

describe('twenty questions', () => {
  it('knows its things apart: hardly any two answer every question the same', () => {
    const seen = new Map<string, string[]>()
    for (const t of things) {
      const key = traits.map((tr) => t.t[tr.key] ?? 0).join(',')
      seen.set(key, [...(seen.get(key) ?? []), t.name])
    }
    // Twins are told apart by guessing one, then the other; more than a few would waste questions.
    const twins = [...seen.values()].filter((names) => names.length > 1)
    expect(twins.length, JSON.stringify(twins)).toBeLessThanOrEqual(0)
    expect(things.length).toBeGreaterThan(100)
  })

  it('guesses every thing it knows within twenty questions', () => {
    const random = dice(7)
    let total = 0
    for (const secret of things) {
      const game = play(secret, things, random)
      expect(game.won, secret.name).toBe(true)
      total += game.asked
    }
    expect(total / things.length).toBeLessThan(12)
  })

  it('usually still gets there after one wrong answer', () => {
    const random = dice(11)
    let won = 0
    for (const secret of things) if (play(secret, things, random, 2).won) won += 1
    expect(won / things.length).toBeGreaterThan(0.8)
  })

  it('hears a yes, a no and a maybe', () => {
    expect(parseYesNo('yes')).toBe(1)
    expect(parseYesNo('Yeah, it is')).toBe(1)
    expect(parseYesNo('nope')).toBe(0)
    expect(parseYesNo('no it can\'t')).toBe(0)
    expect(parseYesNo('sometimes')).toBe(0.5)
    expect(parseYesNo('I don\'t know')).toBe(0.5)
    expect(parseYesNo('a piano')).toBeNull()
  })

  it('answers questions about the thing it thought of', () => {
    const penguin = findThing('penguin')!
    expect(penguin).toBeTruthy()
    expect(answerQuestion('is it an animal', penguin)).toMatchObject({ kind: 'fact', answer: 1 })
    expect(answerQuestion('can it fly?', penguin)).toMatchObject({ kind: 'fact', answer: 0 })
    expect(answerQuestion('is it a penguin', penguin)).toMatchObject({ kind: 'guess', right: true })
    expect(answerQuestion('is it a dog', penguin)).toMatchObject({ kind: 'guess', right: false })
    expect(answerQuestion('what is your favourite colour', penguin)).toBeNull()
  })

  it('gives hints that are true and new', () => {
    const kettle = findThing('kettle')!
    const hint = hintFor(kettle, [], dice(3))!
    expect(hint.text.length).toBeGreaterThan(5)
    expect(traitOf(hint.trait)).toBeTruthy()
    expect(hintFor(kettle, traits.map((t) => t.key))?.trait).toBe('letter')
    expect(hintFor(kettle, [...traits.map((t) => t.key), 'letter'])).toBeNull()
  })

  it('learns a new thing from the answers it was given, and then guesses it', () => {
    const answers = { alive: 0, food: 0, indoors: 1, electric: 1, bigger: 0, hold: 1, screen: 0, kitchen: 0, music: 0 }
    const learned = learnThing('an electric toothbrush', answers)!
    expect(learned.name).toBe('an electric toothbrush')
    expect(learnThing('', answers)).toBeNull()
    expect(learnThing('a penguin, obviously, you silly robot, how could you not know that one', answers)).toBeNull()
    const g = newGuesser()
    g.answers = { ...answers }
    const order = [...things, learned]
    let guessed = false
    for (let i = 0; i < MAX_QUESTIONS && !guessed; i++) {
      const move = nextMove(g, order, dice(5))
      if ('stuck' in move) break
      if ('guess' in move) {
        if (move.guess === learned.name) guessed = true
        else g.rejected.push(move.guess)
      } else g.answers[move.trait] = learned.t[move.trait] ?? 0
    }
    expect(guessed).toBe(true)
  })
})

describe('stories', () => {
  it('are all fit to act out: known faces, arms and drawings, and not too long', () => {
    expect(stories.length).toBeGreaterThanOrEqual(10)
    for (const kind of storyKinds) expect(stories.filter((s) => s.kind === kind.key).length, kind.key).toBeGreaterThanOrEqual(3)
    for (const story of stories) {
      expect(story.scenes.length, story.title).toBeGreaterThanOrEqual(5)
      expect(story.scenes.length, story.title).toBeLessThanOrEqual(MAX_SCENES)
      // A story that never changes its face is not acted out.
      expect(new Set(story.scenes.map((s) => s.face)).size, story.title).toBeGreaterThanOrEqual(4)
      for (const scene of story.scenes) {
        expect(expressionKeys, `${story.title}: ${scene.face}`).toContain(scene.face)
        expect(gestureKeys, `${story.title}: ${scene.arms}`).toContain(scene.arms)
        if (scene.chest) expect(chestKeys, `${story.title}: ${scene.chest}`).toContain(scene.chest)
        expect(scene.say.length, `${story.title}: ${scene.say}`).toBeLessThanOrEqual(MAX_SCENE_LETTERS)
      }
    }
  })

  it('reads a scene written with its look in brackets', () => {
    expect(parseScene('[scared storm] One windy night the bridge began to sway.')).toEqual({ say: 'One windy night the bridge began to sway.', face: 'scared', arms: 'none', chest: 'storm' })
    expect(parseScene('[happy wave] Hello!')).toMatchObject({ face: 'happy', arms: 'wave' })
    expect(parseScene('Just words.')).toMatchObject({ say: 'Just words.', face: 'neutral', arms: 'none' })
    expect(parseScene('[nonsense words here] Still told.')).toMatchObject({ say: 'Still told.' })
    expect(parseScene('   ')).toBeNull()
  })

  it('writes scenes back the way they were read', () => {
    for (const story of stories.slice(0, 4)) expect(parseScenes(writeScenes(story.scenes))).toEqual(story.scenes)
  })

  it('keeps a pasted novel down to a story', () => {
    const long = Array.from({ length: 40 }, (_, i) => `[happy] Line ${i}.`).join('\n')
    expect(parseScenes(long).length).toBe(MAX_SCENES)
  })

  it('finds a story by what it is about', () => {
    expect(findStory('dragon')?.id).toBe('dragon')
    expect(findStory('the moon')).toBeTruthy()
    expect(findStory('quantum chromodynamics')).toBeNull()
  })
})

describe('the quiz', () => {
  it('has enough questions on every topic, each with three different answers', () => {
    for (const topic of quizTopics) expect(quizBank.filter((q) => q.topic === topic.key).length, topic.key).toBeGreaterThanOrEqual(10)
    const asks = new Set<string>()
    for (const q of quizBank) {
      expect(new Set([q.right, ...q.wrong].map((a) => a.toLowerCase())).size, q.ask).toBe(3)
      expect(asks.has(q.ask), q.ask).toBe(false)
      asks.add(q.ask)
    }
  })

  it('shuffles the answers and remembers which is right', () => {
    const places = new Set<number>()
    const random = dice(1)
    for (let i = 0; i < 30; i++) {
      const q = shuffled(quizBank[0]!, random)
      expect(q.options[q.right]).toBe(quizBank[0]!.right)
      places.add(q.right)
    }
    expect(places.size).toBe(3)
  })

  it('picks a round on a topic without repeats', () => {
    const round = pickQuestions('space', 8, [], dice(2))
    expect(round).toHaveLength(8)
    expect(new Set(round.map((q) => q.ask)).size).toBe(8)
    for (const q of round) expect(q.topic).toBe('space')
    expect(pickQuestions(null, 5, [], dice(2))).toHaveLength(5)
  })

  it('knows a topic by the words people use for it', () => {
    expect(topicOf('space')).toBe('space')
    expect(topicOf('the planets')).toBe('space')
    expect(topicOf('south africa')).toBe('sa')
    expect(topicOf('maths')).toBe('numbers')
    expect(topicOf('formula one')).toBeNull()
  })
})

describe('the new things to say', () => {
  const cases: [string, string, Record<string, unknown>?][] = [
    ['Let\'s play twenty questions', 'twenty_guess'],
    ['play 20 questions', 'twenty_guess'],
    ['I\'m thinking of something', 'twenty_guess'],
    ['guess what I\'m thinking of', 'twenty_guess'],
    ['You think of something', 'twenty_think'],
    ['think of something and I\'ll guess', 'twenty_think'],
    ['let me guess', 'twenty_think'],
    ['Quiz me', 'quiz_start'],
    ['Quiz me on space', 'quiz_start', { text: 'space' }],
    ['quiz me about formula one', 'quiz_start', { text: 'formula one' }],
    ['a quiz about animals', 'quiz_start', { text: 'animals' }],
    ['let\'s do a history quiz', 'quiz_start', { text: 'history' }],
    ['ten questions about animals', 'quiz_start', { text: 'animals', numbers: [10] }],
    ['ask me three questions', 'quiz_start', { numbers: [3] }],
    ['let\'s do a quick quiz', 'quiz_start'],
    ['What can you quiz me on?', 'quiz_topics'],
    ['What\'s my quiz score?', 'quiz_score'],
    ['Tell me a story', 'story'],
    ['Tell me a bedtime story', 'story', { target: 'bedtime' }],
    ['tell me a funny story', 'story', { target: 'funny' }],
    ['Tell me a story about a dragon', 'story', { text: 'dragon' }],
    ['make up a story about a lost sock', 'story', { text: 'lost sock' }],
    ['an adventure story', 'story', { target: 'adventure' }],
    ['Story time', 'story'],
    ['What stories do you know?', 'story_list'],
    ['Carry on', 'story_continue'],
    ['finish the story', 'story_continue'],
    ['Let\'s stretch', 'stretch'],
    ['lead me through a stretch', 'stretch'],
    ['I need a stretch', 'stretch'],
    ['Pomodoro', 'focus_start', { target: 'set' }],
    ['start a focus session', 'focus_start', { target: undefined }],
    ['three pomodoros', 'focus_start', { numbers: [3] }],
    ['two rounds of focus of 30 minutes', 'focus_start', { numbers: [2], seconds: 1800 }],
    ['pause the focus session', 'focus_pause'],
    ['back to work', 'focus_resume'],
    ['skip the break', 'focus_skip'],
    ['next round', 'focus_skip'],
    ['how long is left in my focus session', 'focus_status'],
    ['which round am I on', 'focus_status'],
    ['stop the focus session', 'focus_stop'],
  ]
  for (const [said, key, more] of cases) {
    it(`"${said}" is ${key}`, () => {
      const match = m(said)
      expect(match?.key).toBe(key)
      if (more) expect(match).toMatchObject(more)
    })
  }

  it('leaves the old ones alone', () => {
    expect(m('resume')?.key).toBe('music_resume')
    expect(m('play some music')?.key).toBe('music_play')
    expect(m('tell me a joke')?.key).toBe('joke')
    expect(m('tell me a riddle')?.key).toBe('riddle')
    expect(m('stop')?.key).toBe('stop')
    expect(m('set a timer for ten minutes')?.key).toBe('timer_set')
    expect(m('what\'s the score')?.key).not.toBe('quiz_score')
  })
})
