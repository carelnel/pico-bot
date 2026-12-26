// Two robots having a chat with each other. The server is the go-between: it hands one robot its
// line with the voice already made, waits until that robot reports the line done, and gives the other
// one its turn. While a robot listens it looks as if it does.
//
// It ends when the script does, when somebody taps or talks to either robot, or when one of them
// goes away.
import type { BanterLine } from '../../shared/banter'
import { banterScripts, MAX_BANTER_LINES, parseBanter, tame } from '../../shared/banter'
import { chestKeys } from '../../shared/chest'
import { expressionKeys } from '../../shared/face'
import { fillTemplate, speechify } from '../../shared/personality'
import type { Place } from '../../shared/rooms'
import type { RobotSummary } from '../../shared/protocol'
import { askPlain } from './ai'
import { baseVars, line, personalityFor, pick, voiceFor } from './character'
import { useDb } from './db'
import { demoForId } from './demo'
import { activeGame, countPlay } from './games'
import { soundNow } from './notify'
import { performing } from './perform'
import { playAi } from './play'
import { mayUseNow } from './guests'
import { getRobot, queueCommand } from './robots'
import { robotsIn } from './rooms'
import { settingsFor } from './settings'
import { setCommandAudio, speechForRobot } from './speech'
import { updateRunning } from './updates'

/** What a reply hands over to begin a chat once its words are said. */
export interface BanterPlan {
  banterWith: string
  topic: string
}

type Clip = { id: string; bytes: number; sampleRate: number } | null
/** How long a check-in waits for a line's voice before it answers without it (it checks in again in a moment). */
const VOICE_WAIT_MS = 1500
/** With no news from the robot whose turn it is for this long, the other one gives up. */
const GONE_MS = 45_000

interface Banter {
  robots: [string, string]
  title: string
  /** Null while it is being written. */
  lines: BanterLine[] | null
  at: number
  /** The first line goes out when the robot that began has finished its answer to the person. */
  afterReply: boolean
  /** The command of the line being said, once it was handed over. */
  waiting: number | null
  /** The robot was told to begin after this command. */
  after: number | null
  touched: number
  clips: Map<number, Promise<Clip>>
  voiced: Set<number>
  busy: boolean
}

const banters = new Map<string, Banter>()

function current(robotId: string): Banter | null {
  const b = banters.get(robotId)
  if (!b) return null
  if (Date.now() - b.touched > GONE_MS) {
    end(b)
    return null
  }
  return b
}

export const bantering = (robotId: string): boolean => current(robotId) !== null

/** What is on, for the portal. */
export function banterFor(robotId: string): { with: string; withName: string; title: string; line: number; lines: number } | null {
  const b = current(robotId)
  if (!b) return null
  const other = b.robots[0] === robotId ? b.robots[1] : b.robots[0]
  try {
    return { with: other, withName: getRobot(other).name, title: b.title, line: b.at, lines: b.lines?.length ?? 0 }
  } catch {
    return null
  }
}

/** Can this robot join in? Not when it is off, silenced, or in the middle of something. */
function unfit(robot: RobotSummary): 'alone' | 'busy' | 'muted' | null {
  if (!robot.online) return 'alone'
  const sound = soundNow(settingsFor(robot.id))
  if (sound.muted || sound.mode === 'visual' || sound.mode === 'dnd') return 'muted'
  return performing(robot.id) || activeGame(robot.id) || updateRunning(robot.id) ? 'busy' : null
}

/** Who a robot can chat with: the one that was named, or any other that is up for it. */
export function banterPartner(robotId: string, places?: Place[]): { robot: RobotSummary | null; why?: 'alone' | 'busy' | 'muted'; name?: string } {
  const others = robotsIn(places?.length ? places : [{ kind: 'everyone', id: '', name: 'everyone' }], robotId).filter((r) => mayUseNow(r.id))
  if (settingsFor(robotId).sound.muted) return { robot: null, why: 'muted' }
  const fit = others.find((r) => !unfit(r))
  if (fit) return { robot: fit }
  const first = others.find((r) => r.online) ?? others[0]
  return { robot: null, why: (first && unfit(first)) ?? 'alone', name: first?.name }
}

const nameOf = (robotId: string) => settingsFor(robotId).ai.robotName || getRobot(robotId).name
/** Two robots with one name would sound odd: the second goes by its name in the portal. */
function namesOf([a, b]: [string, string]): [string, string] {
  const names: [string, string] = [nameOf(a), nameOf(b)]
  if (names[0].toLowerCase() !== names[1].toLowerCase()) return names
  const other = getRobot(b).name
  return [names[0], other.toLowerCase() === names[0].toLowerCase() ? 'my twin' : other]
}

const lately: string[] = []
/** One of the scripts they know by heart, with both of their own lines in it. */
async function known(robots: [string, string], names: [string, string], topic: string): Promise<{ title: string; lines: BanterLine[] }> {
  const fitting = banterScripts.filter((s) => s.topic === Boolean(topic))
  const fresh = fitting.filter((s) => !lately.includes(s.id))
  const script = pick(fresh.length ? fresh : fitting)
  lately.push(script.id)
  lately.splice(0, Math.max(0, lately.length - 6))
  const own = async (id: string, key: string) => {
    const p = await personalityFor(id)
    return speechify(await line(p, key, baseVars(p, id)), { maxSentences: 4 }).text
  }
  const vars = {
    a: names[0], b: names[1], topic,
    a_joke: await own(robots[0], 'joke'), b_joke: await own(robots[1], 'joke'),
    a_how: await own(robots[0], 'how_are_you'), b_how: await own(robots[1], 'how_are_you'),
  }
  return { title: script.title, lines: parseBanter(script.text.split('\n').map((l) => fillTemplate(l, vars)).join('\n')) }
}

/** A new chat, written by the AI for these two characters. Null when it can't or takes too long. */
async function written(robots: [string, string], names: [string, string], topic: string): Promise<BanterLine[] | null> {
  const faces = expressionKeys.filter((k) => k !== 'listening').join(', ')
  const drawings = chestKeys.filter((k) => !['off', 'startup', 'wifi', 'listening', 'speaking', 'mute', 'scan', 'warning', 'notification', 'weather', 'calendar', 'alarm', 'focus'].includes(k)).join(', ')
  const who = await Promise.all(robots.map(async (id, i) => {
    const p = await personalityFor(id)
    return `Robot ${i ? 'B' : 'A'} is ${names[i]}, with the personality "${p.name}": ${p.tagline}\n${p.prompt.replace(/\{name\}/g, names[i]!).replace(/\{owner\}/g, 'their owner').slice(0, 1200)}`
  }))
  const guests = robots.some((id) => demoForId(id).on)
  try {
    const text = await askPlain(
      [
        'You write short, silly conversations between two small desk robots, who say them out loud to each other while people watch.',
        ...who,
        'Write six to nine lines in all, taking turns, A first. Each line is one or two short sentences, at most 25 words, and sounds like that robot. They tease each other, misunderstand each other, and end on a small twist or a laugh. Fit for any age.',
        `Each line is "A: [look] words" or "B: [look] words". The look is one face (${faces}), and in two or three lines also an arm movement (wave, flap, cheer, dance, droop) or a chest drawing (${drawings}).`,
        'Example:\nA: [happy wave] Have you noticed that people drink water all day long?\nB: [scared] On purpose?',
        'Only the lines: no title, no numbering, nothing around them. Never begin a line with "hey" and a name.',
        `They know nothing about the people around them, so they don't mention anybody's name, plans or belongings.${guests ? ' There are visitors: keep it charming.' : ''}`,
      ].join('\n\n'),
      topic ? `They talk about: ${topic.slice(0, 120)}` : 'They talk about something small and odd that a robot on a desk would wonder about.',
      900,
      { timeoutMs: 25_000, robotId: robots[0] },
    )
    const lines = parseBanter(text)
    return lines.length >= 4 && lines.some((l) => l.who === 1) ? lines : null
  } catch {
    return null
  }
}

/**
 * Starts a chat. `after` says what it follows on the robot that begins: its spoken reply to a person,
 * a command that is waiting for it, or nothing.
 */
export function startBanter(robotId: string, otherId: string, opts: { topic?: string; after?: 'reply' | number | null } = {}): void {
  stopBanter(robotId)
  stopBanter(otherId)
  const topic = (opts.topic ?? '').replace(/[.?!]+$/, '').trim()
  const robots: [string, string] = [robotId, otherId]
  const b: Banter = { robots, title: topic ? `About ${topic}` : 'A chat', lines: null, at: 0, afterReply: opts.after === 'reply', waiting: null, after: typeof opts.after === 'number' ? opts.after : null, touched: Date.now(), clips: new Map(), voiced: new Set(), busy: false }
  for (const id of robots) banters.set(id, b)
  countPlay('banters')
  void write(b, topic).catch((error) => {
    console.error('[banter]', error)
    end(b)
  })
}

async function write(b: Banter, topic: string): Promise<void> {
  const names = namesOf(b.robots)
  const made = playAi(b.robots[0]) ? await written(b.robots, names, topic) : null
  const script = made ? { title: b.title, lines: made } : await known(b.robots, names, topic)
  if (banters.get(b.robots[0]) !== b) return
  const phrases = b.robots.map((id) => settingsFor(id).wake).map((w) => (w.engine === 'whisper' ? w.phrase : w.model))
  b.title = topic ? b.title : script.title
  b.lines = script.lines.slice(0, MAX_BANTER_LINES).map((l) => ({ ...l, say: tame(speechify(l.say, { maxSentences: 4 }).text, phrases) }))
  // Writing took its time, and that is no sign of a robot having gone.
  b.touched = Date.now()
  void voice(b, 0)
}

function voice(b: Banter, index: number): Promise<Clip> {
  let clip = b.clips.get(index)
  if (!clip) {
    const l = b.lines?.[index]
    const id = l ? b.robots[l.who] : ''
    clip = (l
      ? voiceFor(id).then((v) => {
          const settings = settingsFor(id)
          const sound = soundNow(settings)
          return speechForRobot(l.say, v, 16000, { gain: sound.mode === 'soft' || sound.night ? settings.sound.softVolume / 100 : 1, chime: 'off' })
        }).catch(() => null)
      : Promise.resolve(null)
    ).finally(() => b.voiced.add(index))
    b.clips.set(index, clip)
  }
  return clip
}

function end(b: Banter): void {
  for (const id of b.robots) if (banters.get(id) === b) banters.delete(id)
  // A line that was not picked up yet is taken back.
  if (b.waiting !== null) useDb().prepare("UPDATE commands SET status = 'expired', error = 'The chat was stopped' WHERE id = ? AND status = 'queued'").run(b.waiting)
}

/** Ends the chat this robot is in, for both of them. */
export function stopBanter(robotId: string): boolean {
  const b = banters.get(robotId)
  if (!b) return false
  end(b)
  return true
}

/** Every check-in of a robot: hands over its line when it is its turn. */
export async function banterOnHeartbeat(robotId: string, mode: string | null | undefined): Promise<void> {
  const b = current(robotId)
  if (!b) return
  if (b.afterReply && b.robots[0] === robotId) {
    // Still answering the person who asked for this.
    if (mode !== 'idle' && mode !== 'clock') return void (b.touched = Date.now())
    b.afterReply = false
  }
  // Being written: both robots are there, or this would not be a check-in.
  if (!b.lines) return void (b.touched = Date.now())
  if (b.afterReply || b.after !== null || b.waiting !== null || b.busy) return
  const l = b.lines[b.at]
  if (!l) return end(b)
  if (b.robots[l.who] !== robotId) return
  b.busy = true
  try {
    if (!b.voiced.has(b.at)) {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([voice(b, b.at), new Promise((resolve) => { timer = setTimeout(resolve, VOICE_WAIT_MS) })])
      clearTimeout(timer)
      // A slow voice is no sign of a robot having gone either.
      b.touched = Date.now()
      if (!b.voiced.has(b.at)) return
    }
    const clip = await voice(b, b.at)
    if (banters.get(robotId) !== b) return
    const other = b.robots[l.who ? 0 : 1]
    const say = queueCommand(robotId, { type: 'say', text: l.say, expression: l.face, gesture: l.arms !== 'none' ? l.arms : undefined, ...(l.chest ? { show: l.chest } : {}) }, 'system', `chatting with ${getRobot(other).name}`)
    if (clip) setCommandAudio(say.id, clip)
    // The one that listens looks at it, for about as long as the line takes.
    queueCommand(other, { type: 'expression', name: 'listening', seconds: Math.min(20, Math.round(l.say.length / 13) + 2), ambient: true }, 'quirk')
    b.waiting = say.id
    b.clips.delete(b.at)
    b.at += 1
    b.touched = Date.now()
    if (b.lines[b.at]) void voice(b, b.at)
  } finally {
    b.busy = false
  }
}

/** A command came back from a robot: its line is over and it is the other one's turn, or it was cut short. */
export function banterOnDone(robotId: string, commandId: number, ok: boolean): void {
  const b = banters.get(robotId)
  if (!b) return
  if (b.after === commandId) {
    b.after = null
    b.touched = Date.now()
    return
  }
  if (b.waiting !== commandId) return
  b.waiting = null
  b.touched = Date.now()
  if (!ok || b.at >= (b.lines?.length ?? 0)) end(b)
}
