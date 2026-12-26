// The robot's bigger pastimes: twenty questions (both ways round), the quiz with its topics, and
// stories it acts out. Everything here works with the AI switched off; with one set up (and "use the
// AI for games" on), the quiz takes any subject, stories can be about anything, and twenty questions
// isn't limited to the things the robot knows by itself.
import type { ScreenCard } from '../../shared/card'
import type { CommandMatch } from '../../shared/commands'
import { numberWords } from '../../shared/commands'
import { chestKeys } from '../../shared/chest'
import { expressionKeys } from '../../shared/face'
import type { Personality } from '../../shared/personality'
import type { QuizQuestion } from '../../shared/quiz'
import { quizTopics, shuffled, topicOf } from '../../shared/quiz'
import type { Scene, Story, StoryKind } from '../../shared/stories'
import { sketches } from '../../shared/sketch'
import { findStory, parseScenes, stories, storyKinds } from '../../shared/stories'
import { MAX_QUESTIONS, answerQuestion, findThing, hintFor, learnThing, nextMove, parseYesNo, traitOf } from '../../shared/twenty'
import { aiReady, askPlain } from './ai'
import { demoForId } from './demo'
import type { Vars } from './character'
import { listWords, pick } from './character'
import { kvGet, kvSet } from './db'
import type { Game } from './games'
import { activeGame, allThings, bankQuestions, bestRounds, countPlay, endGame, keepBest, nextQuiz, quizChoice, quizScore, rememberThing, startQuiz, startTwentyGuess, startTwentyThink } from './games'
import type { ShowPlan, Step } from './perform'
import { pausedShow } from './perform'
import { getSettings, settingsFor } from './settings'

export interface PlayCtx {
  robotId: string | null
  p: Personality
  /** The cheat sheet's "try it": say what would happen, change nothing. */
  dry: boolean
  heard: string
  /** A line in the robot's own words. */
  say: (key: string, extra?: Vars) => Promise<string>
  /** The drawing for its face, when it may show one. */
  draw?: (card: ScreenCard | undefined) => ScreenCard | undefined
}

export interface PlayOutcome {
  say: string
  expression: string
  chest: string
  gesture: string
  /** On its face while it says this. */
  card?: ScreenCard
  /** Something to perform once the words are said: a plan, one that is still being written, or the one that was stopped. */
  show?: ShowPlan | Promise<ShowPlan | null> | 'resume'
}

/** Is the AI there for games: set up, and allowed on the Games page? */
export const playAi = (robotId?: string | null): boolean => {
  const settings = settingsFor(robotId)
  return settings.play.useAi && aiReady(settings)
}

const countOf = (n: number, one: string, many = `${one}s`) => (n === 1 ? `one ${one}` : `${numberWords(n)} ${many}`)

// --- the quiz -----------------------------------------------------------------------------------------

const askLine = (ctx: PlayCtx, q: QuizQuestion) => ctx.say('quiz_ask', { what: q.ask, a: q.options[0], b: q.options[1], c: q.options[2] })

/** Questions on a subject of the owner's choosing, written by the AI. Null when it can't or what came back is no good. */
export async function aiQuestions(subject: string, count: number, robotId?: string | null): Promise<QuizQuestion[] | null> {
  try {
    const text = await askPlain(
      [
        `Write ${count + 1} multiple-choice quiz questions about the subject you are given, for a small robot to ask out loud.`,
        'One question per line, in exactly this form, with nothing before or after:',
        'question | right answer | wrong answer | wrong answer',
        'Keep each question short. Each answer is one to four words, and the three must be clearly different when heard. Use only facts that are certain and will not have changed lately. Go from easier to harder. No numbering.',
      ].join('\n'),
      `Subject: ${subject.slice(0, 80)}`,
      900,
      { timeoutMs: 20_000, robotId },
    )
    const questions = text
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').split('|').map((part) => part.trim().replace(/^["']|["']$/g, '')))
      .filter((parts) => parts.length === 4 && parts.every((part) => part.length > 0 && part.length < 160) && new Set(parts.slice(1).map((a) => a.toLowerCase())).size === 3)
      .map(([ask, right, w1, w2]) => shuffled({ topic: 'science', ask: /[?]$/.test(ask!) ? ask! : `${ask}?`, right: right!, wrong: [w1!, w2!] }))
      .map((q) => ({ ...q, topic: undefined }))
    return questions.length >= Math.min(3, count) ? questions.slice(0, count) : null
  } catch {
    return null
  }
}

async function quizStart(match: CommandMatch, ctx: PlayCtx): Promise<PlayOutcome> {
  const settings = getSettings()
  const look = { expression: 'excited', chest: 'sparkle', gesture: 'none' }
  const subject = (match.text ?? '').trim()
  const known = subject ? topicOf(subject) : null
  // "Quiz me" is a round; "ask me a question" is just the one.
  const asked = match.numbers?.[0]
  const count = Math.max(1, Math.min(10, asked ?? (subject || /quiz|trivia|test me|round|questions\b/i.test(ctx.heard) ? settings.play.quizRound : 1)))
  let questions: QuizQuestion[]
  let topic: string | null = known
  let title: string | null = known ? quizTopics.find((t) => t.key === known)!.label.toLowerCase() : null
  if (subject && !known) {
    // A subject of their own: that takes the AI.
    const written = !ctx.dry && playAi(ctx.robotId) ? await aiQuestions(subject, count, ctx.robotId) : null
    if (!written) {
      const topics = listWords(quizTopics.map((t) => t.label.toLowerCase()), 'or')
      return { ...look, expression: 'thinking', say: await ctx.say(ctx.dry || playAi(ctx.robotId) ? 'quiz_topic_failed' : 'quiz_topic_unknown', { what: subject, topics }) }
    }
    questions = written
    topic = `own:${subject.toLowerCase()}`
    title = subject
  } else questions = ctx.dry ? bankQuestions(known, 1) : bankQuestions(known, count)
  if (!ctx.dry) startQuiz(ctx.robotId, questions, topic, title)
  const first = await askLine(ctx, questions[0]!)
  if (questions.length <= 1 && !ctx.dry) return { ...look, say: first }
  const opening = title ? await ctx.say('quiz_round_topic', { count: numberWords(count), topic: title }) : await ctx.say('quiz_round', { count: numberWords(count) })
  return { ...look, say: count > 1 ? `${opening} ${first}` : first }
}

async function quizAnswer(game: Extract<Game, { kind: 'quiz' }>, match: CommandMatch, ctx: PlayCtx): Promise<PlayOutcome> {
  const q = game.questions[game.n]!
  const right = match.numbers![0] === q.right
  const s = quizScore(right)
  countPlay('quizAsked')
  if (right) countPlay('quizRight')
  const score = `${numberWords(s.right)} out of ${numberWords(s.total)}`
  const answer = q.options[q.right]
  // In a round, the next question follows straight away; after the last one comes the tally.
  const round = nextQuiz(ctx.robotId, right)
  if (round) {
    const verdict = await ctx.say(right ? 'quiz_round_right' : 'quiz_round_wrong', { answer })
    if (round.next) {
      const next = `${await ctx.say('quiz_next', { count: numberWords(round.asked + 1) })} ${await askLine(ctx, round.next)}`
      return { expression: right ? 'excited' : 'sad', chest: right ? 'check' : 'off', gesture: 'none', card: ctx.draw?.(sketches.score(round.right, round.of, right)), say: `${verdict} ${next}` }
    }
    countPlay('quizRounds')
    const all = round.right === round.of
    const best = keepBest(round.topic, round.right, round.of)
    const tally = await ctx.say(all ? 'quiz_done_all' : 'quiz_done', { score: `${numberWords(round.right)} out of ${numberWords(round.of)}` })
    const record = best && !all ? ` ${await ctx.say('quiz_best', { topic: round.title ?? 'a mixed round' })}` : ''
    return { expression: all ? 'excited' : round.right ? 'happy' : 'sad', chest: all ? 'star' : best ? 'firework' : 'check', gesture: all || best ? 'cheer' : 'none', card: ctx.draw?.(sketches.score(round.right, round.of)), say: `${verdict} ${tally}${record}` }
  }
  endGame(ctx.robotId)
  return right
    ? { expression: 'excited', chest: 'check', gesture: 'cheer', card: ctx.draw?.(sketches.score(s.right, s.total, true)), say: await ctx.say('quiz_right', { answer, score }) }
    : { expression: 'sad', chest: 'off', gesture: 'none', card: ctx.draw?.(sketches.score(s.right, s.total, false)), say: await ctx.say('quiz_wrong', { answer, score }) }
}

async function quizScoreLine(ctx: PlayCtx): Promise<PlayOutcome> {
  const today = quizScore()
  const best = Object.entries(bestRounds()).sort((a, b) => b[1].right / b[1].of - a[1].right / a[1].of || b[1].of - a[1].of)[0]
  const look = { expression: 'happy', chest: 'star', gesture: 'none' }
  if (!today.total && !best) return { ...look, expression: 'neutral', chest: 'off', say: await ctx.say('quiz_score_none') }
  const parts: string[] = []
  if (today.total) parts.push(await ctx.say('quiz_score_today', { score: `${numberWords(today.right)} out of ${numberWords(today.total)}` }))
  if (best) {
    const [key, round] = best
    const topic = key === 'all' ? 'a mixed round' : quizTopics.find((t) => t.key === key)?.label.toLowerCase() ?? key.replace(/^own:/, '')
    parts.push(await ctx.say('quiz_score_best', { score: `${numberWords(round.right)} out of ${numberWords(round.of)}`, topic }))
  }
  const shown = today.total ? today : best![1]
  return { ...look, card: ctx.draw?.(sketches.score(shown.right, 'of' in shown ? shown.of : shown.total)), say: parts.join(' ') }
}

// --- twenty questions: the robot guesses ----------------------------------------------------------------

type Move = { text: string } | { lost: true }

/** The AI's next question or guess, from everything asked so far. Null when it can't be had in time. */
async function aiMove(game: Extract<Game, { kind: 'twenty_guess' }>, robotId: string | null): Promise<{ ask: string } | { guess: string } | null> {
  try {
    const so = game.log.map((l, i) => `${i + 1}. ${l.asked} ${l.answer}`).join('\n')
    const line = await askPlain(
      [
        'You are playing twenty questions. The other player is thinking of something: an object, an animal, a food, a place, a person or a character.',
        `You ask yes-or-no questions to work out what it is. You have ${MAX_QUESTIONS} questions in all, and a guess counts as one.`,
        'Reply with exactly one line and nothing else, in one of these two forms:',
        'ASK: a short yes-or-no question',
        'GUESS: the thing, with "a", "an" or "the" in front where it has one',
        'Go from broad to narrow. Never ask something that was already asked or that the answers already settle. Guess as soon as you are fairly sure, and from question seventeen on only guess.',
      ].join('\n'),
      `${so ? `So far:\n${so}\n\n` : ''}That was ${game.g.asked} of ${MAX_QUESTIONS}. Your next line:`,
      120,
      { timeoutMs: 9000, robotId },
    )
    const m = /^\s*(ASK|GUESS)\s*:\s*(.+?)\s*$/im.exec(line)
    if (!m) return null
    const text = m[2]!.replace(/^["']|["'.]+$/g, '').trim()
    if (!text || text.length > 140) return null
    return m[1]!.toUpperCase() === 'ASK' ? { ask: /\?$/.test(text) ? text : `${text}?` } : { guess: text.replace(/\?$/, '') }
  } catch {
    return null
  }
}

/** Works out and records the robot's next question. */
async function robotAsks(game: Extract<Game, { kind: 'twenty_guess' }>, ctx: PlayCtx): Promise<Move> {
  const g = game.g
  if (g.asked >= MAX_QUESTIONS) return { lost: true }
  let text: string | null = null
  if (game.ai) {
    const move = await aiMove(game, ctx.robotId)
    if (!move) game.ai = false // the rules carry on from here, with what they know
    else if ('ask' in move) {
      g.pending = { trait: `ai:${move.ask}` }
      text = move.ask
    } else {
      g.pending = { guess: move.guess }
      text = await ctx.say('twenty_is_it', { what: move.guess })
    }
  }
  if (text === null) {
    const move = nextMove(g, allThings())
    if ('stuck' in move) return { lost: true }
    g.pending = move
    text = 'trait' in move ? traitOf(move.trait).ask : await ctx.say('twenty_is_it', { what: move.guess })
  }
  g.asked += 1
  game.log.push({ asked: text, answer: '' })
  game.at = Date.now()
  // Running low is worth a word.
  const left = MAX_QUESTIONS - g.asked
  const note = left === 10 ? await ctx.say('twenty_half') : left === 2 ? await ctx.say('twenty_late') : ''
  return { text: note ? `${note} ${text}` : text }
}

async function twentyGuessStart(ctx: PlayCtx): Promise<PlayOutcome> {
  const look = { expression: 'thinking', chest: 'thinking', gesture: 'none' }
  if (ctx.dry) return { ...look, say: `${await ctx.say('twenty_guess_start')} ${traitOf('alive').ask}` }
  const game = startTwentyGuess(ctx.robotId, playAi(ctx.robotId))
  const first = await robotAsks(game, ctx)
  return { ...look, say: `${await ctx.say('twenty_guess_start')} ${'text' in first ? first.text : ''}`.trim() }
}

async function twentyGuessAnswer(game: Extract<Game, { kind: 'twenty_guess' }>, match: CommandMatch, ctx: PlayCtx): Promise<PlayOutcome> {
  const g = game.g
  const settings = getSettings()
  // It gave up and asked what the thing was: this is the answer.
  if (game.lost) {
    endGame(ctx.robotId)
    countPlay('robotStumped')
    const known = findThing(match.text ?? '', allThings())
    if (known) return { expression: 'surprised', chest: 'sparkle', gesture: 'droop', say: await ctx.say('twenty_should_have', { what: known.name }) }
    // In front of guests (a demo that keeps its memory to itself) it learns nothing new from the room.
    const guests = demoForId(ctx.robotId, settings)
    const learned = Object.keys(g.answers).length >= 3 && settings.play.learnThings && !(guests.on && guests.hide.memory) ? learnThing(match.text ?? '', g.answers) : null
    if (learned) {
      rememberThing(learned)
      return { expression: 'surprised', chest: 'check', gesture: 'none', say: await ctx.say('twenty_learned', { what: learned.name }) }
    }
    return { expression: 'happy', chest: 'sparkle', gesture: 'none', say: await ctx.say('twenty_lost', { what: (match.text ?? '').trim() || 'that' }) }
  }
  const answer = match.numbers?.[0]
  const last = game.log.at(-1)
  if (answer === undefined || !g.pending) {
    // Not a yes or a no: ask again.
    game.at = Date.now()
    return { expression: 'confused', chest: 'thinking', gesture: 'none', say: `${await ctx.say('twenty_yes_no')} ${last?.asked ?? ''}`.trim() }
  }
  if (last) last.answer = answer === 1 ? 'Yes.' : answer === 0 ? 'No.' : 'Sometimes, or not sure.'
  if ('guess' in g.pending) {
    if (answer === 1) {
      endGame(ctx.robotId)
      countPlay('robotGuessed')
      return { expression: 'excited', chest: 'firework', gesture: 'cheer', say: await ctx.say('twenty_guessed', { what: g.pending.guess, count: countOf(g.asked, 'question') }) }
    }
    g.rejected.push(g.pending.guess)
  } else if (!g.pending.trait.startsWith('ai:')) g.answers[g.pending.trait] = answer
  g.pending = null
  const next = await robotAsks(game, ctx)
  if ('lost' in next) {
    game.lost = true
    game.at = Date.now()
    return { expression: 'dizzy', chest: 'warning', gesture: 'droop', say: await ctx.say('twenty_give_up') }
  }
  return { expression: answer === 1 ? 'happy' : 'thinking', chest: 'thinking', gesture: 'none', say: next.text }
}

// --- twenty questions: the robot has thought of something -------------------------------------------------

async function twentyThinkStart(ctx: PlayCtx): Promise<PlayOutcome> {
  if (!ctx.dry) startTwentyThink(ctx.robotId)
  return { expression: 'wink', chest: 'thinking', gesture: 'none', say: await ctx.say('twenty_think_start') }
}

/** The AI's answer to a question the rules can't place: yes, no, sometimes, or that the thing was named. */
async function aiAnswers(secret: string, heard: string, robotId: string | null): Promise<1 | 0 | 0.5 | 'correct' | null> {
  try {
    const word = await askPlain(
      [
        `You are playing twenty questions, and the secret thing is: ${secret}.`,
        'The player says something. If it is a yes-or-no question about the secret thing, answer truthfully with one word: yes, no or sometimes.',
        'If the player has named the secret thing itself (or a plain other word for it), answer: correct.',
        'If it is not a yes-or-no question about the thing, answer: unclear. One word only. Never say what the thing is.',
      ].join('\n'),
      heard.slice(0, 200),
      20,
      { timeoutMs: 8000, robotId },
    )
    const w = word.toLowerCase().replace(/[^a-z]/g, '')
    return w === 'yes' ? 1 : w === 'no' ? 0 : w === 'sometimes' ? 0.5 : w === 'correct' ? 'correct' : null
  } catch {
    return null
  }
}

async function twentyThinkAnswer(game: Extract<Game, { kind: 'twenty_think' }>, match: CommandMatch, ctx: PlayCtx): Promise<PlayOutcome> {
  const secret = game.secret
  game.at = Date.now()
  const lose = async (): Promise<PlayOutcome> => {
    endGame(ctx.robotId)
    countPlay('youGaveUp')
    return { expression: 'wink', chest: 'sparkle', gesture: 'none', say: await ctx.say(match.target === 'give_up' ? 'twenty_reveal' : 'twenty_out', { what: secret.name }) }
  }
  const win = async (): Promise<PlayOutcome> => {
    endGame(ctx.robotId)
    countPlay('youGuessed')
    return { expression: 'excited', chest: 'firework', gesture: 'cheer', say: await ctx.say('twenty_you_win', { what: secret.name, count: countOf(game.asked, 'question') }) }
  }
  if (match.target === 'give_up') return lose()
  if (match.target === 'hint') {
    const hint = game.hints < 3 ? hintFor(secret, game.known) : null
    if (!hint) return { expression: 'wink', chest: 'thinking', gesture: 'none', say: await ctx.say('twenty_no_hints') }
    game.hints += 1
    game.known.push(hint.trait)
    return { expression: 'wink', chest: 'sparkle', gesture: 'none', say: await ctx.say('twenty_hint', { hint: hint.text }) }
  }
  const heard = match.text ?? ''
  const asked = answerQuestion(heard, secret)
  let answer: 1 | 0 | 0.5 | null = null
  if (asked?.kind === 'guess') {
    game.asked += 1
    if (asked.right) return win()
    if (game.asked >= MAX_QUESTIONS) return lose()
    return { expression: 'wink', chest: 'off', gesture: 'none', say: `${await ctx.say('twenty_not_it', { what: asked.thing.name })}${await leftNote(game, ctx)}` }
  }
  if (asked?.kind === 'fact') {
    answer = asked.answer
    game.known.push(asked.trait)
  } else if (playAi(ctx.robotId)) {
    const said = await aiAnswers(secret.name, heard, ctx.robotId)
    if (said === 'correct') {
      game.asked += 1
      return win()
    }
    answer = said
  }
  if (answer === null) return { expression: 'confused', chest: 'thinking', gesture: 'none', say: await ctx.say('twenty_unsure') }
  game.asked += 1
  if (game.asked >= MAX_QUESTIONS) {
    const last = await ctx.say(answer === 1 ? 'twenty_yes' : answer === 0 ? 'twenty_no' : 'twenty_sometimes')
    return { ...(await lose()), say: `${last} ${await ctx.say('twenty_out', { what: secret.name })}` }
  }
  const line = await ctx.say(answer === 1 ? 'twenty_yes' : answer === 0 ? 'twenty_no' : 'twenty_sometimes')
  return { expression: answer === 1 ? 'happy' : answer === 0 ? 'neutral' : 'thinking', chest: answer === 1 ? 'check' : 'off', gesture: 'none', say: `${line}${await leftNote(game, ctx)}` }
}

async function leftNote(game: Extract<Game, { kind: 'twenty_think' }>, ctx: PlayCtx): Promise<string> {
  const left = MAX_QUESTIONS - game.asked
  if (left === 10 || left === 5 || left === 3) return ` ${await ctx.say('twenty_left', { left: countOf(left, 'question') })}`
  if (left === 1) return ` ${await ctx.say('twenty_last')}`
  return ''
}

// --- stories ----------------------------------------------------------------------------------------------

/** Stories the owner wrote in the portal. */
export const ownStories = (): Story[] => kvGet<Story[]>('stories:own', []).filter((s) => s && typeof s.title === 'string' && Array.isArray(s.scenes) && s.scenes.length > 0).map((s) => ({ ...s, own: true }))

export function saveOwnStory(story: { id?: string; title: string; kind: StoryKind; text: string }): Story | null {
  const scenes = parseScenes(story.text)
  const title = story.title.trim().slice(0, 80)
  if (!scenes.length || !title) return null
  const all = ownStories()
  const id = story.id && all.some((s) => s.id === story.id) ? story.id : `own-${Date.now().toString(36)}`
  const saved: Story = { id, title, kind: story.kind, about: title.toLowerCase(), scenes, own: true }
  kvSet('stories:own', [...all.filter((s) => s.id !== id), saved].slice(-60))
  return saved
}

export function removeOwnStory(id: string): boolean {
  const all = ownStories()
  const kept = all.filter((s) => s.id !== id)
  if (kept.length === all.length) return false
  kvSet('stories:own', kept)
  return true
}

export const allStories = (): Story[] => [...ownStories(), ...stories]

let toldLately: string[] = []
function freshStory(from: Story[]): Story {
  const untold = from.filter((s) => !toldLately.includes(s.id))
  const chosen = pick(untold.length ? untold : from)
  toldLately = [...toldLately, chosen.id].slice(-Math.max(1, Math.min(8, from.length - 1)))
  return chosen
}

/** A story as a show: one step per scene, with "The end" on the last. */
export function storyPlan(story: Pick<Story, 'title' | 'kind' | 'scenes'>, opening?: string): ShowPlan {
  const settings = getSettings()
  const steps: Step[] = story.scenes.map((s: Scene) => ({ say: s.say, face: s.face, arms: s.arms, show: s.chest || undefined }))
  if (opening) steps.unshift({ say: opening, face: 'happy' })
  const last = steps.at(-1)!
  const bedtime = story.kind === 'bedtime'
  steps[steps.length - 1] = { ...last, say: `${last.say.replace(/\s*the end\.?$/i, '')} The end.${bedtime ? ' Sleep well.' : ''}` }
  return { kind: 'story', title: story.title, steps, after: bedtime && settings.play.bedtimeSleep ? 'sleep' : undefined }
}

/** A new story from the AI, about whatever was asked for. Null when it can't or what came back is no story. */
export async function aiStory(about: string, kind: StoryKind | null, name: string, robotId?: string | null): Promise<Story | null> {
  const faces = expressionKeys.filter((k) => k !== 'listening').join(', ')
  const drawings = chestKeys.filter((k) => !['off', 'startup', 'wifi', 'listening', 'speaking', 'mute', 'scan', 'warning', 'notification', 'weather', 'calendar', 'alarm', 'focus'].includes(k)).join(', ')
  try {
    const text = await askPlain(
      [
        `You write very short stories for ${name}, a small desk robot, to tell out loud and act out with its face, its two little arms and the lights on its chest.`,
        'Write a story of six to nine scenes. Each scene is one line: a look in square brackets, then one or two short sentences to say.',
        `The look is up to three words: a face (${faces}), then if it fits an arm movement (wave, flap, cheer, dance, droop) and a chest drawing (${drawings}). Change the face from scene to scene so the story can be seen as well as heard; use the arms two or three times, not in every scene.`,
        'Example of a scene:\n[scared storm] One windy night the bridge began to hum and sway.',
        'The first line is the title, as "TITLE: The Brave Little Screw". After it come only the scene lines: no blank talk, no numbering, no "The end".',
        'Plain words that sound good spoken aloud. Warm, a little funny, with a small twist or a kind ending. Fit for any age.',
        kind === 'bedtime' ? 'This one is a bedtime story: slow and gentle, getting quieter, ending with sleep.' : kind === 'funny' ? 'This one should be funny.' : kind === 'adventure' ? 'This one is a small adventure with a close call.' : '',
      ].filter(Boolean).join('\n'),
      `A story about: ${about.slice(0, 120) || 'anything you like'}`,
      1200,
      { timeoutMs: 30_000, robotId },
    )
    const title = /^\s*TITLE\s*:\s*(.+)$/im.exec(text)?.[1]?.replace(/^["'*]+|["'*.]+$/g, '').trim()
    const scenes = parseScenes(text.split(/\r?\n/).filter((l) => !/^\s*TITLE\s*:/i.test(l) && /\S/.test(l)).join('\n'))
    if (!title || scenes.length < 4) return null
    return { id: `ai-${Date.now().toString(36)}`, title: title.slice(0, 80), kind: kind ?? 'funny', about: about.toLowerCase(), scenes }
  } catch {
    return null
  }
}

const flat = (story: Story) => `${story.title}. ${story.scenes.map((s) => s.say).join(' ')} The end.`

async function tellStory(match: CommandMatch, ctx: PlayCtx): Promise<PlayOutcome> {
  const settings = settingsFor(ctx.robotId)
  const look = { expression: 'happy', chest: 'sparkle', gesture: 'none' }
  const about = (match.text ?? '').trim()
  const kind = storyKinds.find((k) => k.key === match.target)?.key ?? null
  const all = allStories()
  const ofKind = kind ? all.filter((s) => s.kind === kind) : all
  let story = about ? findStory(about, all) : null
  // Nothing of ours is about that: with the AI, a new one is written while the robot says so.
  if (!story && about && !ctx.dry && ctx.robotId && playAi(ctx.robotId) && !settings.sound.muted) {
    countPlay('stories')
    const writing = aiStory(about, kind, settings.ai.robotName, ctx.robotId).then(async (made) => {
      if (made) {
        kvSet('stories:last-ai', made)
        return storyPlan(made, `${made.title}.`)
      }
      // No luck: an old favourite, with a word about why.
      const old = freshStory(ofKind.length ? ofKind : all)
      return storyPlan(old, `${await ctx.say('story_fallback')} ${old.title}.`)
    })
    return { ...look, expression: 'thinking', chest: 'thinking', say: await ctx.say('story_thinking', { what: about }), show: writing }
  }
  const missed = Boolean(about && !story)
  story ??= ctx.dry ? (ofKind[0] ?? all[0]!) : freshStory(ofKind.length ? ofKind : all)
  // In the portal's own chat box, and on a muted robot, it is simply the words.
  if (ctx.dry || !ctx.robotId || settings.sound.muted) return { ...look, say: `${missed ? `${await ctx.say('story_not_about', { what: about })} ` : ''}${flat(story)}` }
  countPlay('stories')
  const intro = `${missed ? `${await ctx.say('story_not_about', { what: about })} ` : ''}${await ctx.say('story_intro', { title: story.title })}`
  return { ...look, say: intro, show: storyPlan(story) }
}

async function storyList(ctx: PlayCtx): Promise<PlayOutcome> {
  const all = allStories()
  const some = [...all].sort(() => Math.random() - 0.5).slice(0, 4).map((s) => s.title)
  return { expression: 'happy', chest: 'sparkle', gesture: 'none', say: await ctx.say('story_list', { count: numberWords(all.length), items: listWords(some) }) }
}

async function storyContinue(ctx: PlayCtx): Promise<PlayOutcome> {
  const waiting = ctx.robotId ? pausedShow(ctx.robotId) : null
  if (!waiting) return { expression: 'confused', chest: 'off', gesture: 'none', say: await ctx.say('story_none') }
  return { expression: 'happy', chest: 'sparkle', gesture: 'none', say: await ctx.say(waiting.kind === 'story' ? 'story_resume' : 'stretch_resume', { title: waiting.title }), show: ctx.dry ? undefined : 'resume' }
}

// --- a stretch --------------------------------------------------------------------------------------------

/** A minute and a half of stretching, with the robot showing each move. It mirrors you: its right arm is your left. */
export function stretchPlan(): ShowPlan {
  const up = 160
  const rest = 20
  return {
    kind: 'stretch',
    title: 'A stretch',
    steps: [
      { say: 'Sit up tall, feet flat on the floor, and let your shoulders drop.', face: 'neutral', servo: { left: rest, right: rest }, holdMs: 2500 },
      { say: 'Reach both arms up to the ceiling, as high as you can. Hold it there.', face: 'excited', servo: { left: up, right: up }, holdMs: 6000 },
      { say: 'And down. Now your left arm up and over, and lean gently to the right.', face: 'happy', servo: { left: rest, right: up }, holdMs: 6000 },
      { say: 'Other side. Right arm up and over, and lean to the left.', face: 'happy', servo: { left: up, right: rest }, holdMs: 6000 },
      { say: 'Arms down. Roll your shoulders back, slowly, three times.', face: 'wink', arms: 'flap', servo: { left: rest, right: rest }, holdMs: 6000 },
      { say: 'Now look at something far away, and take one slow breath in. And out.', face: 'sleepy', holdMs: 6000 },
      { say: 'All done. That feels better, doesn\'t it?', face: 'love', arms: 'cheer', show: 'check' },
    ],
  }
}

async function stretch(ctx: PlayCtx): Promise<PlayOutcome> {
  const look = { expression: 'excited', chest: 'happy', gesture: 'none' }
  if (ctx.dry || !ctx.robotId) return { ...look, say: `${await ctx.say('stretch_start')} ${stretchPlan().steps.map((s) => s.say).join(' ')}` }
  countPlay('stretches')
  return { ...look, say: await ctx.say('stretch_start'), show: stretchPlan() }
}

// --- which of these a sentence is -------------------------------------------------------------------------

/**
 * Runs one of the pastimes above, or an answer in one of their games. Null when the command (or the
 * game that is on) is not one of these.
 */
export async function runPlay(match: CommandMatch, ctx: PlayCtx): Promise<PlayOutcome | null> {
  switch (match.key) {
    case 'quiz_start':
      return quizStart(match, ctx)
    case 'quiz_topics':
      return { expression: 'happy', chest: 'sparkle', gesture: 'none', say: await ctx.say('quiz_topics', { topics: listWords(quizTopics.map((t) => t.label.toLowerCase())) }) }
    case 'quiz_score':
      return quizScoreLine(ctx)
    case 'twenty_guess':
      return twentyGuessStart(ctx)
    case 'twenty_think':
      return twentyThinkStart(ctx)
    case 'story':
      return tellStory(match, ctx)
    case 'story_list':
      return storyList(ctx)
    case 'story_continue':
      return storyContinue(ctx)
    case 'stretch':
      return stretch(ctx)
    case 'game_answer': {
      const game = activeGame(ctx.robotId)
      if (game?.kind === 'quiz') return quizAnswer(game, match, ctx)
      if (game?.kind === 'twenty_guess') return twentyGuessAnswer(game, match, ctx)
      if (game?.kind === 'twenty_think') return twentyThinkAnswer(game, match, ctx)
      return null
    }
  }
  return null
}

/**
 * In the middle of one of these games, what a sentence means: an answer, or nothing special (null),
 * in which case an exact command still counts and anything else is asked again.
 */
export function playAnswer(game: Game, heard: string, said: string): CommandMatch | null {
  if (game.kind === 'quiz') {
    const choice = quizChoice(game.questions[game.n]!, heard)
    return choice === null ? null : { key: 'game_answer', numbers: [choice] }
  }
  if (game.kind === 'twenty_guess') {
    if (game.lost) return { key: 'game_answer', text: said }
    const answer = parseYesNo(heard)
    return answer === null ? null : { key: 'game_answer', numbers: [answer] }
  }
  if (game.kind === 'twenty_think') {
    if (/^(?:i give up|give up|i give in|what is it|what was it|what'?s the answer|tell me(?: the answer)?|just tell me|i have no idea)$/.test(said)) return { key: 'game_answer', target: 'give_up' }
    if (/^(?:(?:can i have|can you give me|give me|i need|i want|may i have) )?(?:a |another |one more )?(?:hint|clue)(?: please)?$/.test(said)) return { key: 'game_answer', target: 'hint' }
    if (answerQuestion(heard, game.secret)) return { key: 'game_answer', text: heard }
  }
  return null
}
