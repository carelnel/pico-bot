// Little games that take more than one turn: guess the number, the quiz, riddles. The robot
// remembers for a few minutes what it asked, so that "fifty" or "B" or "a piano" is an answer.
import { quiz, riddles } from '../../shared/extras'
import { kvGet, kvSet } from './db'

export type Game =
  | { kind: 'guess'; at: number; answer: number; tries: number }
  | { kind: 'quiz'; at: number; index: number; of: number; asked: number; right: number }
  | { kind: 'riddle'; at: number; index: number; tries: number }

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
/** A quiz question, or the first of a round of `of` questions. */
export const startQuiz = (robotId: string | null, of = 1) => begin(robotId, { kind: 'quiz', at: Date.now(), index: fresh('quiz', quiz.length), of, asked: 1, right: 0 })

/**
 * After an answer in a round: the next question (or null when that was the last), with the tally.
 * Returns null for a single question, which has no round to carry on.
 */
export function nextQuiz(robotId: string | null, right: boolean): { next: number | null; asked: number; right: number; of: number } | null {
  const g = activeGame(robotId)
  if (!g || g.kind !== 'quiz' || g.of <= 1) return null
  g.right += right ? 1 : 0
  if (g.asked >= g.of) {
    endGame(robotId)
    return { next: null, asked: g.asked, right: g.right, of: g.of }
  }
  const asked = g.asked
  g.asked += 1
  g.index = fresh('quiz', quiz.length)
  g.at = Date.now()
  return { next: g.index, asked, right: g.right, of: g.of }
}
export const startRiddle = (robotId: string | null) => begin(robotId, { kind: 'riddle', at: Date.now(), index: fresh('riddle', riddles.length), tries: 0 })

const scoreKey = () => `quiz-score:${new Date().toISOString().slice(0, 10)}`
export function quizScore(right?: boolean): { right: number; total: number } {
  const s = kvGet<{ right: number; total: number }>(scoreKey(), { right: 0, total: 0 })
  if (right === undefined) return s
  const next = { right: s.right + (right ? 1 : 0), total: s.total + 1 }
  kvSet(scoreKey(), next)
  return next
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Which of the three answers someone means: "B", "the second one", or the answer's own words. */
export function quizChoice(index: number, heard: string): number | null {
  const t = plain(heard).replace(/^(i think |is it |it'?s |i say |i'?ll say |i guess |maybe |the answer is |answer |option |letter )+/, '').replace(/ (please|i think)$/, '')
  const byLetter = ({ a: 0, ay: 0, b: 1, be: 1, bee: 1, c: 2, see: 2, sea: 2 } as Record<string, number>)[t]
  if (byLetter !== undefined) return byLetter
  const byPlace = /^(the )?(first|1st|one|number one)( one)?$/.test(t) ? 0 : /^(the )?(second|2nd|two|middle|number two)( one)?$/.test(t) ? 1 : /^(the )?(third|3rd|three|last|number three)( one)?$/.test(t) ? 2 : null
  if (byPlace !== null) return byPlace
  const options = quiz[index]!.options.map((o) => plain(o).replace(/^the /, ''))
  const said = t.replace(/^the /, '')
  const exact = options.findIndex((o) => o === said)
  if (exact >= 0) return exact
  const loose = options.map((o, i) => (said.length >= 3 && (o.includes(said) || said.includes(o)) ? i : -1)).filter((i) => i >= 0)
  return loose.length === 1 ? loose[0]! : null
}

export const givesUp = (heard: string) => /^(i give up|give up|i don'?t know|no idea|what is it|what'?s the answer|tell me( the answer)?|i have no idea|pass|skip)$/.test(plain(heard))

export function riddleRight(index: number, heard: string): boolean {
  const words = plain(heard).split(' ')
  return riddles[index]!.accept.some((a) => words.includes(a) || words.includes(`${a}s`))
}
