// Games that take more than one turn: guess the number, the quiz, riddles and twenty questions. The
// robot remembers for a few minutes what it asked, so that "fifty" or "B" or "yes" is an answer.
import { riddles } from '../../shared/extras'
import type { QuizQuestion, QuizTopic } from '../../shared/quiz'
import { pickQuestions } from '../../shared/quiz'
import type { Guesser, Thing } from '../../shared/twenty'
import { newGuesser, things } from '../../shared/twenty'
import { kvGet, kvSet, useDb } from './db'
import { timeZone } from './settings'
import { zonedDate } from '../../shared/clock'

export type Game =
  | { kind: 'guess'; at: number; answer: number; tries: number }
  | {
      kind: 'quiz'
      at: number
      /** The questions of this round (one, for "ask me a question"). */
      questions: QuizQuestion[]
      /** Which one is being asked, from 0. */
      n: number
      right: number
      /** The subject, when one was asked for: one of ours, or whatever the AI was asked about. */
      topic: string | null
      /** How the subject is said: "space", "Formula One". */
      title: string | null
    }
  | { kind: 'riddle'; at: number; index: number; tries: number }
  | {
      /** Twenty questions where the robot guesses. */
      kind: 'twenty_guess'
      at: number
      g: Guesser
      /** The AI asks the questions (it knows more things); the rules take over if it can't be reached. */
      ai: boolean
      /** What was asked and answered so far, in words, for the AI. */
      log: { asked: string; answer: string }[]
      /** Out of questions: it has asked what the thing was, and waits to be told. */
      lost: boolean
    }
  | {
      /** Twenty questions where the robot has thought of something. */
      kind: 'twenty_think'
      at: number
      secret: Thing
      asked: number
      /** Facts that have come up, so a hint is something new. */
      known: string[]
      hints: number
    }

const games = new Map<string, Game>()
const KEEP_MS = 4 * 60_000

export function activeGame(robotId: string | null): Game | null {
  const g = games.get(robotId ?? '')
  if (!g) return null
  if (Date.now() - g.at > KEEP_MS) {
    games.delete(robotId ?? '')
    return null
  }
  return g
}
export const endGame = (robotId: string | null) => games.delete(robotId ?? '')
const begin = <T extends Game>(robotId: string | null, g: T): T => {
  games.set(robotId ?? '', g)
  return g
}

const recent: Record<string, number[]> = {}
/** A random one that wasn't asked in the last few rounds. */
function fresh(kind: string, count: number): number {
  const seen = (recent[kind] ??= [])
  let i = Math.floor(Math.random() * count)
  for (let n = 0; n < 20 && seen.includes(i); n++) i = Math.floor(Math.random() * count)
  seen.push(i)
  if (seen.length > Math.min(12, count - 1)) seen.shift()
  return i
}

export const startGuess = (robotId: string | null) => begin(robotId, { kind: 'guess', at: Date.now(), answer: 1 + Math.floor(Math.random() * 100), tries: 0 })
export const startRiddle = (robotId: string | null) => begin(robotId, { kind: 'riddle', at: Date.now(), index: fresh('riddle', riddles.length), tries: 0 })

// --- the quiz -----------------------------------------------------------------------------------------

/** Questions asked lately, so a new round brings new ones. */
let askedLately: string[] = []

/** Questions from the bank for a round, not ones that were just asked. */
export function bankQuestions(topic: QuizTopic | null, count: number): QuizQuestion[] {
  const picked = pickQuestions(topic, count, askedLately)
  askedLately = [...askedLately, ...picked.map((q) => q.ask)].slice(-45)
  return picked
}

export const startQuiz = (robotId: string | null, questions: QuizQuestion[], topic: string | null = null, title: string | null = null) =>
  begin(robotId, { kind: 'quiz', at: Date.now(), questions, n: 0, right: 0, topic, title })

/**
 * After an answer in a round: the next question (or null when that was the last), with the tally.
 * Returns null for a single question, which has no round to carry on.
 */
export function nextQuiz(robotId: string | null, right: boolean): { next: QuizQuestion | null; asked: number; right: number; of: number; topic: string | null; title: string | null } | null {
  const g = activeGame(robotId)
  if (!g || g.kind !== 'quiz' || g.questions.length <= 1) return null
  g.right += right ? 1 : 0
  const of = g.questions.length
  if (g.n + 1 >= of) {
    endGame(robotId)
    return { next: null, asked: of, right: g.right, of, topic: g.topic, title: g.title }
  }
  g.n += 1
  g.at = Date.now()
  return { next: g.questions[g.n]!, asked: g.n, right: g.right, of, topic: g.topic, title: g.title }
}

const today = () => {
  const d = zonedDate(timeZone())
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const scoreKey = () => `quiz-score:${today()}`
export function quizScore(right?: boolean): { right: number; total: number } {
  const s = kvGet<{ right: number; total: number }>(scoreKey(), { right: 0, total: 0 })
  if (right === undefined) return s
  const next = { right: s.right + (right ? 1 : 0), total: s.total + 1 }
  kvSet(scoreKey(), next)
  // Only today's is ever read: earlier days' are cleared out with the day's first answer.
  if (next.total === 1) useDb().prepare("DELETE FROM kv WHERE key LIKE 'quiz-score:%' AND key != ?").run(scoreKey())
  return next
}

export interface BestRound { right: number; of: number; day: string }
/** The best round so far, per subject ("all" for a mixed round). */
export const bestRounds = (): Record<string, BestRound> => kvGet<Record<string, BestRound>>('quiz-best', {})

/** Keeps a finished round if it is the best yet for its subject. True when it is a new best (and not the first try). */
export function keepBest(topic: string | null, right: number, of: number): boolean {
  const all = bestRounds()
  const key = topic ?? 'all'
  const old = all[key]
  const better = !old || right / of > old.right / old.of || (right / of === old.right / old.of && of > old.of)
  if (better) kvSet('quiz-best', { ...all, [key]: { right, of, day: today() } })
  return better && Boolean(old) && right > 0
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Which of the three answers someone means: "B", "the second one", or the answer's own words. */
export function quizChoice(question: Pick<QuizQuestion, 'options'>, heard: string): number | null {
  const t = plain(heard).replace(/^(i think |is it |it'?s |i say |i'?ll say |i guess |maybe |the answer is |answer |option |letter )+/, '').replace(/ (please|i think)$/, '')
  const byLetter = ({ a: 0, ay: 0, b: 1, be: 1, bee: 1, c: 2, see: 2, sea: 2 } as Record<string, number>)[t]
  if (byLetter !== undefined) return byLetter
  const byPlace = /^(the )?(first|1st|one|number one)( one)?$/.test(t) ? 0 : /^(the )?(second|2nd|two|middle|number two)( one)?$/.test(t) ? 1 : /^(the )?(third|3rd|three|last|number three)( one)?$/.test(t) ? 2 : null
  if (byPlace !== null) return byPlace
  const options = question.options.map((o) => plain(o).replace(/^(the|a|an) /, ''))
  const said = t.replace(/^(the|a|an) /, '')
  const exact = options.findIndex((o) => o === said)
  if (exact >= 0) return exact
  const loose = options.map((o, i) => (said.length >= 3 && (o.includes(said) || said.includes(o)) ? i : -1)).filter((i) => i >= 0)
  return loose.length === 1 ? loose[0]! : null
}

export const givesUp = (heard: string) => /^(i give up|give up|i don'?t know|no idea|what is it|what was it|what'?s the answer|tell me( the answer)?|i have no idea|pass|skip|i give in)$/.test(plain(heard))
export const wantsHint = (heard: string) => /^(?:(?:can i have|can you give me|give me|i need|i want|may i have) )?(?:a|another|one more)? ?(?:hint|clue)(?: please)?$/.test(plain(heard))

export function riddleRight(index: number, heard: string): boolean {
  const words = plain(heard).split(' ')
  return riddles[index]!.accept.some((a) => words.includes(a) || words.includes(`${a}s`))
}

// --- twenty questions ---------------------------------------------------------------------------------

/** Things it could not guess and was told about. */
export const learnedThings = (): Thing[] => kvGet<Thing[]>('twenty:learned', []).filter((t) => t && typeof t.name === 'string' && t.t && typeof t.t === 'object')

/** Everything it can think of or guess: what it came with, and what it has learned. */
export const allThings = (): Thing[] => {
  const known = new Set(things.map((t) => t.name))
  return [...things, ...learnedThings().filter((t) => !known.has(t.name))]
}

export function rememberThing(thing: Thing): void {
  const others = learnedThings().filter((t) => t.name !== thing.name)
  kvSet('twenty:learned', [...others, thing].slice(-200))
}

export function forgetThing(name: string): boolean {
  const all = learnedThings()
  const kept = all.filter((t) => t.name !== name)
  if (kept.length === all.length) return false
  kvSet('twenty:learned', kept)
  return true
}

export const startTwentyGuess = (robotId: string | null, ai: boolean) => begin(robotId, { kind: 'twenty_guess', at: Date.now(), g: newGuesser(), ai, log: [], lost: false })

export function startTwentyThink(robotId: string | null) {
  // Its own things only: it knows enough about those to answer properly.
  return begin(robotId, { kind: 'twenty_think', at: Date.now(), secret: things[fresh('twenty', things.length)]!, asked: 0, known: [], hints: 0 })
}

// --- the tally ------------------------------------------------------------------------------------------

export interface PlayTally {
  quizRounds: number
  quizAsked: number
  quizRight: number
  /** Twenty questions it won by guessing your thing, and ones where it had to give up. */
  robotGuessed: number
  robotStumped: number
  /** Twenty questions you won by guessing its thing, and ones you gave up on. */
  youGuessed: number
  youGaveUp: number
  stories: number
  stretches: number
  lookups: number
  /** Chats two robots had with each other. */
  banters: number
}
const noTally: PlayTally = { quizRounds: 0, quizAsked: 0, quizRight: 0, robotGuessed: 0, robotStumped: 0, youGuessed: 0, youGaveUp: 0, stories: 0, stretches: 0, lookups: 0, banters: 0 }

export const playTally = (): PlayTally => ({ ...noTally, ...kvGet<Partial<PlayTally>>('play-tally', {}) })
export function countPlay(what: keyof PlayTally, by = 1): void {
  const t = playTally()
  kvSet('play-tally', { ...t, [what]: t[what] + by })
}
