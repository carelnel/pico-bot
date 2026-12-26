// Things that go to more than one robot at once: a message for another room, and muting, dimming or
// playing music by the room. Which room a robot stands in is kept with the robot (server/utils/robots.ts).
import type { Place, Places, RoomAction } from '../../shared/rooms'
import { placeWords } from '../../shared/rooms'
import type { Command, RobotSummary } from '../../shared/protocol'
import { baseVars, personalityFor, spoken } from './character'
import { kvGet, kvSet } from './db'
import { problem } from './diagnostics'
import { holdingCommands, MusicError, playMusic, stopMusic } from './music'
import { alert, alertOutcome } from './notify'
import { getRobot, listRobots, queueCommand, robotsToTell } from './robots'
import { settingsFor, updateSection } from './settings'

/** The rooms robots stand in, by name. */
export const roomsInUse = (): string[] => [...new Set(listRobots('paired').map((r) => r.room).filter((r): r is string => Boolean(r)))].sort((a, b) => a.localeCompare(b))

/** The rooms and the other robots, for understanding "tell the kitchen" on this robot. */
export function placesFor(robotId: string | null): Places {
  return { rooms: roomsInUse(), robots: listRobots('paired').filter((r) => r.id !== robotId).map((r) => ({ id: r.id, name: r.name })) }
}

/** The robots in these places. The robot in the browser counts while its page is open. */
export function robotsIn(places: Place[], except?: string | null): RobotSummary[] {
  return robotsToTell().filter((r) => r.id !== except && places.some((p) => (p.kind === 'everyone' ? true : p.kind === 'robot' ? p.id === r.id : r.room?.toLowerCase() === p.id.toLowerCase())))
}

// --- a message for another room ---------------------------------------------------------------------

/** What becomes of a message on one robot: said out loud, only shown, kept for after do not disturb, kept until it is switched on, or not wanted. */
export type Told = 'said' | 'shown' | 'held' | 'off' | 'dropped'
export interface ToldRobot { id: string; name: string; room: string | null; how: Told }

const toldAs = { speak: 'said', soft: 'said', visual: 'shown', hold: 'held', missed: 'off', drop: 'dropped' } as const

/**
 * Passes a message to these robots, each in the way its own sound settings allow. The answer (who
 * says it, who only shows it) comes at once; the voices are made meanwhile. `from` is the robot
 * somebody said it to, when it was said to one: with a room of its own, the message says where it came from.
 */
export function announceTo(robots: RobotSummary[], text: string, from?: string | null): { told: ToldRobot[]; done: Promise<void> } {
  const source = from ? getRobot(from) : null
  const told = robots.map((r) => ({ id: r.id, name: r.name, room: r.room ?? null, how: toldAs[alertOutcome(r, { kind: 'message' })] }))
  const done = Promise.all(robots.map(async (r) => {
    const p = await personalityFor(r.id)
    const elsewhere = source?.room && source.room !== r.room ? source.room : null
    const said = await spoken(p, elsewhere ? 'announcement_from' : 'announcement', { ...baseVars(p, r.id), what: text, place: elsewhere ? placeWords([{ kind: 'room', id: elsewhere, name: elsewhere }]) : undefined }, 8)
    await alert({ kind: 'message', text: said.text, scroll: text.slice(0, 60), expression: 'surprised', chest: 'notification', gesture: 'wave', robotId: r.id })
  })).then(() => undefined, (error) => problem('announce', error))
  return { told, done }
}

/** The one thing to say about how a message arrived: that it was said somewhere, if it was anywhere. */
export function toldOverall(told: ToldRobot[]): Told | 'nobody' {
  for (const how of ['said', 'shown', 'held', 'off', 'dropped'] as const) if (told.some((t) => t.how === how)) return how
  return 'nobody'
}

// --- looking after a whole room -----------------------------------------------------------------------

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, Math.round(n)))
/** How bright "dim" is, and what it goes back to when nobody knows how it was. */
const DIM = { face: 15, chest: 4 }
const BRIGHT = { face: 90, chest: 45 }

/** What was done, in a few words: "muted", "volume at forty percent". */
export const doneWords: Record<RoomAction, string> = {
  mute: 'muted', unmute: 'the sound is back on', louder: 'a bit louder', quieter: 'a bit quieter', volume: 'volume at {n} percent', dim: 'dimmed', brighten: 'bright again', brightness: 'brightness at {n} percent', play: 'playing', music_stop: 'the music is off', sleep: 'off to sleep', wake: 'awake again',
}

/** Settings are kept for a robot that is switched off, and count when it is back. The rest needs it to be on. */
const needsOnline: RoomAction[] = ['play', 'music_stop', 'sleep', 'wake']

export interface RoomDone {
  /** The robots it was done to. */
  robots: string[]
  /** For music: what plays. */
  title?: string
  /** Sent after the words of the robot that was asked, so its music doesn't start over its own answer. */
  later: Command[]
}

/** Does one thing to several robots. `speaking` is the robot that was asked, which still has its answer to give. */
export async function doInRoom(robots: RobotSummary[], action: RoomAction, extra: { value?: number; query?: string } = {}, speaking?: string | null): Promise<RoomDone> {
  const able = robots.filter((r) => r.online || !needsOnline.includes(action))
  const out: RoomDone = { robots: able.map((r) => r.id), later: [] }
  const send = (id: string, command: Command) => (id === speaking ? void out.later.push(command) : void queueCommand(id, command, 'system'))
  if (action === 'play') return able.length ? { ...out, ...(await playTogether(able, extra.query ?? '', speaking)) } : out
  for (const r of able) {
    const settings = settingsFor(r.id)
    const brightness = (face: number, chest: number) => {
      updateSection('face', { brightness: clamp(face, 5, 100) }, r.id)
      updateSection('chest', { brightness: clamp(chest, 1, 100) }, r.id)
    }
    if (action === 'mute' || action === 'unmute') updateSection('sound', { muted: action === 'mute' }, r.id)
    else if (action === 'louder' || action === 'quieter') updateSection('voice', { volume: clamp(settings.voice.volume + (action === 'louder' ? 15 : -15), 10, 100) }, r.id)
    else if (action === 'volume') updateSection('voice', { volume: clamp(extra.value ?? 50, 0, 100) }, r.id)
    else if (action === 'brightness') brightness(extra.value ?? 50, (extra.value ?? 50) / 2)
    else if (action === 'dim') {
      // Remembered, so "brighten" brings back exactly what it was. (Dimmed twice, it is still the first one that counts.)
      if (settings.face.brightness > DIM.face) kvSet(`dimmed:${r.id}`, { face: settings.face.brightness, chest: settings.chest.brightness })
      brightness(Math.min(DIM.face, settings.face.brightness), Math.min(DIM.chest, settings.chest.brightness))
    } else if (action === 'brighten') {
      const before = kvGet<{ face: number; chest: number } | null>(`dimmed:${r.id}`, null)
      kvSet(`dimmed:${r.id}`, null)
      const was = settings.face.brightness <= DIM.face && before ? before : null
      brightness(was?.face ?? Math.max(BRIGHT.face, settings.face.brightness), was?.chest ?? Math.max(BRIGHT.chest, settings.chest.brightness))
    } else if (action === 'music_stop') await stopMusic(r.id).catch((error) => problem('music', error))
    else if (action === 'sleep') send(r.id, { type: 'sleep' })
    else if (action === 'wake') send(r.id, { type: 'expression', name: 'happy', seconds: 4 })
  }
  return out
}

/**
 * The same music on every robot. A radio station or your own files play on each robot by itself;
 * Spotify is one player on one speaker, so that is started once.
 */
async function playTogether(robots: RobotSummary[], query: string, speaking?: string | null): Promise<{ robots: string[]; title: string; later: Command[] }> {
  const later: Command[] = []
  const playing: string[] = []
  let title = ''
  // The first robot may pick a station by itself; the others then play that one.
  let station = ''
  let failed: unknown = null
  for (const r of robots) {
    try {
      const { result, commands } = await holdingCommands(() => playMusic(r.id, station || query))
      for (const c of commands) if (r.id === speaking) later.push(c); else queueCommand(r.id, c, 'system')
      title ||= result.title
      if (result.source === 'radio') station = result.title
      playing.push(r.id)
      if (result.where !== 'me' || result.source === 'speaker') break
    } catch (error) {
      failed ??= error
      if (!(error instanceof MusicError)) problem('music', error)
    }
  }
  if (!playing.length) throw failed instanceof MusicError ? failed : new MusicError('Something went wrong with the music.')
  return { robots: playing, title, later }
}
