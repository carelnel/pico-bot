// The little things a robot does by itself: fidgets, moods, greetings, celebrations, nudges. All of
// it is decided here on the server and sent as ordinary commands, so the robot needs nothing special
// and every quirk can be turned down or off in the portal (Quirks & habits).
import type { EyeMoveKey } from '../../shared/life'
import type { ReactionKey } from '../../shared/reactions'
import { performing } from './perform'
import { pastReminders } from './reminders'
import { guardSees, takeForReturn } from './care'
import { tally } from './stats'
import { seasonal } from '../../shared/extras'
import { seasonWorn } from '../../shared/seasons'
import { framesToHex, numberFrame } from '../../shared/marquee'
import { pinnedCountdown } from './people'
import { nowPlaying } from './music'
import { numberWords, spokenTime } from '../../shared/commands'
import { zonedDate } from '../../shared/clock'
import type { ExpressionKey, GestureKey } from '../../shared/face'
import { speechify } from '../../shared/personality'
import type { Command, RobotSummary } from '../../shared/protocol'
import type { AlertKind, QuirkKey, Settings } from '../../shared/settings'
import { deliveryFor, inSpan, minutesOf, quirkOn } from '../../shared/settings'
import { baseVars, knowsWho, line, personalityFor, pick } from './character'
import type { Vars } from './character'
import { briefingText, doneToday, firstToday, focusFor, restOfDay } from './day'
import { willTell } from './follow'
import { kvGet, kvSet, useDb } from './db'
import { acknowledge, alert, isNight, isRinging, modernFirmware, soundNow, drawing, firmware08 } from './notify'
import { listRobots, queueCommand } from './robots'
import { timeZone, settingsFor } from './settings'
import { robotWeatherNow } from './weather'

const wallNow = () => zonedDate(timeZone())

// --- mood ---------------------------------------------------------------------------------------------

export interface Mood {
  key: 'sulky' | 'chuffed' | 'festive' | 'sleepy' | 'lonely' | 'jumpy' | 'melty' | 'shivery' | 'delighted' | 'cosy' | 'sunny' | 'slow' | 'excited' | 'content'
  /** For "I'm feeling ...". */
  label: string
  /** Why, in a few words, for the portal and the AI. */
  why: string
  emoji: string
  /** The face that goes with it when it fidgets. */
  expression: ExpressionKey
}

export function chatsToday(robotId: string): number {
  const midnight = new Date(Date.now() - (wallNow().getHours() * 3600 + wallNow().getMinutes() * 60) * 1000).toISOString()
  return (useDb().prepare('SELECT COUNT(*) AS n FROM conversations WHERE robot_id = ? AND created_at >= ?').get(robotId, midnight) as { n: number }).n
}

/** What kind of day it is, if any: for celebrations and moods. */
export function specialDay(settings: Settings, robot?: Pick<RobotSummary, 'id' | 'firstSeen'>): { key: 'birthday_owner' | 'birthday_robot' | 'new_year' | 'christmas' | 'halloween'; label: string } | null {
  const t = wallNow()
  const md = `${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  if (settings.quirks.ownerBirthday && settings.quirks.ownerBirthday === md) return { key: 'birthday_owner', label: robot && !knowsWho(robot.id, settings) ? `${settings.ai.ownerName || 'my owner'}'s birthday` : 'your birthday' }
  if (md === '01-01') return { key: 'new_year', label: 'New Year\'s Day' }
  if (md === '12-25') return { key: 'christmas', label: 'Christmas' }
  if (md === '10-31') return { key: 'halloween', label: 'Halloween' }
  if (robot) {
    const days = daysTogether(robot)
    if (days > 0 && (days === 7 || days === 30 || days === 100 || days % 365 === 0)) return { key: 'birthday_robot', label: `${days} days on your desk` }
  }
  return null
}

export function daysTogether(robot: Pick<RobotSummary, 'firstSeen'>): number {
  return Math.floor((Date.now() - Date.parse(robot.firstSeen)) / 86400_000)
}

/** "twelve days". */
export function daysWords(days: number): string {
  if (days < 1) return 'less than a day'
  return days === 1 ? 'one day' : `${numberWords(days)} days`
}

/** How the robot feels right now. It colours its fidgets, "how are you" and what the AI says. */
// A feeling someone gave it, which lasts a few minutes: cross after an insult, pleased after praise.
const feelings = new Map<string, { key: 'sulky' | 'chuffed'; until: number }>()
export function setFeeling(robotId: string, key: 'sulky' | 'chuffed' | null, minutes = 8): void {
  if (key) feelings.set(robotId, { key, until: Date.now() + minutes * 60_000 })
  else feelings.delete(robotId)
}
export function feelingOf(robotId: string): 'sulky' | 'chuffed' | null {
  const f = feelings.get(robotId)
  if (f && f.until < Date.now()) feelings.delete(robotId)
  return feelings.get(robotId)?.key ?? null
}

export function moodFor(robot: RobotSummary, settings = settingsFor(robot.id)): Mood {
  const t = wallNow()
  const feeling = feelingOf(robot.id)
  if (feeling === 'sulky') return { key: 'sulky', label: 'a bit cross', why: 'someone was rude to me', emoji: '😤', expression: 'angry' }
  if (feeling === 'chuffed') return { key: 'chuffed', label: 'chuffed', why: 'someone said something nice', emoji: '🥰', expression: 'love' }
  const hour = t.getHours()
  const q = settings.quirks
  const special = quirkOn(q, 'celebrations') ? specialDay(settings, robot) : null
  if (special) return { key: 'festive', label: 'festive', why: `it's ${special.label}`, emoji: '🎉', expression: 'excited' }
  if (quirkOn(q, 'timeMoods') && (hour >= 22 || hour < 6)) return { key: 'sleepy', label: 'sleepy', why: 'it\'s late', emoji: '😴', expression: 'sleepy' }
  const alone = robot.lastActive ? (Date.now() - Date.parse(robot.lastActive)) / 3600_000 : 99
  if (quirkOn(q, 'lonely') && alone > 8 && hour >= 9 && hour < 21) return { key: 'lonely', label: 'a bit lonely', why: 'nobody has said anything for hours', emoji: '🥺', expression: 'bored' }
  const weather = quirkOn(q, 'weatherMoods') ? robotWeatherNow() : null
  if (weather?.icon === 'storm') return { key: 'jumpy', label: 'a bit jumpy', why: 'there\'s a storm outside', emoji: '⛈️', expression: 'scared' }
  if (weather && weather.temp >= (weather.unit === 'C' ? 30 : 86)) return { key: 'melty', label: 'a bit melty', why: 'it\'s hot out', emoji: '🥵', expression: 'dizzy' }
  if (weather && weather.temp <= (weather.unit === 'C' ? 3 : 37)) return { key: 'shivery', label: 'shivery', why: 'it\'s freezing out', emoji: '🥶', expression: 'scared' }
  if (quirkOn(q, 'celebrations') && t.getDay() === 5 && hour >= 15) return { key: 'excited', label: 'excited', why: 'it\'s Friday afternoon', emoji: '🤩', expression: 'excited' }
  if (chatsToday(robot.id) >= 5) return { key: 'delighted', label: 'delighted', why: 'we\'ve talked a lot today', emoji: '😊', expression: 'happy' }
  if (weather?.icon === 'rain') return { key: 'cosy', label: 'cosy', why: 'it\'s raining outside', emoji: '🌧️', expression: 'shy' }
  if (quirkOn(q, 'timeMoods') && hour < 9) return { key: 'slow', label: 'still waking up', why: 'it\'s early', emoji: '🥱', expression: 'sleepy' }
  if (weather?.icon === 'sun') return { key: 'sunny', label: 'sunny', why: 'the sun is out', emoji: '☀️', expression: 'happy' }
  return { key: 'content', label: 'content', why: 'an ordinary, good day', emoji: '🙂', expression: 'neutral' }
}

// --- saying things unasked -----------------------------------------------------------------------------

const lastSaid = new Map<string, number>()

async function say(robot: RobotSummary, key: string, kind: AlertKind, look: { expression?: ExpressionKey; chest?: string; gesture?: GestureKey; scroll?: string }, extra: Vars = {}): Promise<void> {
  // Small talk is for when somebody is there to hear it.
  if (kind === 'chatter' && (nobodyThere(robot) || performing(robot.id))) return
  const p = await personalityFor(robot.id)
  const spoken = speechify(await line(p, key, { ...baseVars(p, robot.id), ...extra }))
  if (!spoken.text) return
  lastSaid.set(robot.id, Date.now())
  await alert({ kind, text: spoken.text, robotId: robot.id, ...look }, 'quirk')
}

function show(robot: RobotSummary, commands: Command[], why?: string): void {
  lastActed.set(robot.id, Date.now())
  for (const c of commands) queueCommand(robot.id, { ...c, ambient: true } as Command, 'quirk', why)
}

// --- fidgets ---------------------------------------------------------------------------------------------

/** What its chest and arms do when a mood shows. */
const moodChest: Record<Mood['key'], string[]> = { sulky: ['sad'], chuffed: ['love'], festive: ['cake'], sleepy: ['sleeping'], lonely: ['sad'], jumpy: ['storm'], melty: ['sun'], shivery: ['snow'], delighted: ['happy'], cosy: ['rain'], sunny: ['sun'], slow: ['sleeping'], excited: ['sparkle'], content: [] }
const moodGesture: Partial<Record<Mood['key'], GestureKey>> = { sulky: 'droop', lonely: 'droop', festive: 'cheer', excited: 'cheer', chuffed: 'flap', delighted: 'flap' }

const nextFidget = new Map<string, number>()
const lastActed = new Map<string, number>()

/** Seconds between fidgets, on average: 40 s at full liveliness, about ten minutes at 10. */
export function fidgetGap(liveliness: number): number {
  if (liveliness <= 0) return Infinity
  return 40 * Math.pow(100 / liveliness, 1.25)
}

interface Fidget { weight: number; quirk: QuirkKey; commands: Command[]; why?: string }
/** Why it did that, for Activity. */
const quirkWhy: Record<QuirkKey, string> = { fidgets: 'fidgeting', doodles: 'doodling', greetings: 'saying hello', timeMoods: 'time of day', weatherMoods: 'looking at the weather', celebrations: 'celebrating', musings: 'thinking out loud', petting: 'being patted', lonely: 'nobody has talked to it for a while', peek: 'peeking', moodFace: 'its mood', dayChest: 'time of day', dressUp: 'dressing up' }

function fidgets(robot: RobotSummary, settings: Settings, mood: Mood): Fidget[] {
  const face = (name: ExpressionKey, seconds: number): Command => ({ type: 'expression', name, seconds })
  const chest = (name: string, seconds: number): Command => ({ type: 'chest', name, seconds })
  const servos = Boolean(robot.capabilities.servos) && settings.motion.gestureWithMood
  const list: Fidget[] = [
    { weight: 5, quirk: 'fidgets', commands: [face('wink', 2)] },
    { weight: 4, quirk: 'fidgets', commands: [face('confused', 2.5)] },
    { weight: 4, quirk: 'fidgets', commands: [face('happy', 3)] },
    { weight: 3, quirk: 'fidgets', commands: [face('thinking', 4)] },
    { weight: 2, quirk: 'fidgets', commands: [face('surprised', 1.5)] },
    { weight: 2, quirk: 'fidgets', commands: [face('shy', 3)] },
    { weight: 1, quirk: 'fidgets', commands: [face('love', 2), chest('love', 3)] },
    { weight: 3, quirk: 'doodles', commands: [chest('sparkle', 4)] },
    { weight: 2, quirk: 'doodles', commands: [chest('music', 5), face('happy', 4)] },
    { weight: 2, quirk: 'doodles', commands: [chest('scan', 3), face('thinking', 3)] },
    { weight: 2, quirk: 'doodles', commands: [chest('happy', 4)] },
    // Its mood shows more often than anything else.
    { weight: mood.key === 'content' ? 0 : 7, quirk: mood.key === 'lonely' ? 'lonely' : mood.key === 'sulky' || mood.key === 'chuffed' || mood.key === 'delighted' ? 'fidgets' : mood.key === 'sleepy' || mood.key === 'slow' ? 'timeMoods' : mood.key === 'festive' || mood.key === 'excited' ? 'celebrations' : 'weatherMoods', commands: [face(mood.expression, 4), ...moodChest[mood.key].map((name) => chest(name, 5)), ...(servos && moodGesture[mood.key] ? [{ type: 'gesture', name: moodGesture[mood.key]! } as Command] : [])], why: `feeling ${mood.label}: ${mood.why}` },
  ]
  // A glance at the sky: the icon for what it is doing outside, and a face to go with it.
  const sky = settings.weather.enabled ? robotWeatherNow() : null
  if (sky) {
    const skyFace: Record<string, ExpressionKey> = { sun: 'happy', night: 'sleepy', partly: 'neutral', cloud: 'bored', fog: 'confused', rain: 'shy', storm: 'scared', snow: 'surprised' }
    list.push({ weight: 2, quirk: 'weatherMoods', commands: [chest('weather', 8)] }, { weight: 2, quirk: 'weatherMoods', commands: [chest(sky.icon, 6), face(skyFace[sky.icon] ?? 'neutral', 3)] })
  }
  // Nothing to do: after a couple of quiet hours it sighs, looks bored and lets its arms hang.
  const quietHours = robot.lastActive ? (Date.now() - Date.parse(robot.lastActive)) / 3600_000 : 0
  if (quietHours >= 2 && mood.key !== 'sleepy') list.push({ weight: 4, quirk: 'lonely', commands: [face('bored', 5), ...(servos ? [{ type: 'gesture', name: 'droop' } as Command] : [])] }, { weight: 2, quirk: 'lonely', commands: [face('sad', 3), chest('sad', 4)] })
  // The pinned countdown: the days to go, now and then.
  const pinned = pinnedCountdown()
  if (pinned && pinned.days <= 99 && modernFirmware(robot)) list.push({ weight: 2, quirk: 'doodles', why: `${pinned.days} days to ${pinned.label}`.slice(0, 80), commands: [{ type: 'matrix', frames: framesToHex([numberFrame(pinned.days)]), ms: 1000, loops: 0, seconds: 6, label: `${pinned.days} days to ${pinned.label}`.slice(0, 60) }, face(pinned.days <= 3 ? 'excited' : 'happy', 3)] })
  // The time of year: a tree in December, a pumpkin at the end of October.
  const season = quirkOn(settings.quirks, 'celebrations') && modernFirmware(robot) ? seasonal(wallNow()) : null
  if (season) for (const name of season.drawings) list.push({ weight: season.today ? 4 : 2, quirk: 'celebrations', why: season.label, commands: [drawing(robot, name, 8), face(name === 'ghost' ? 'scared' : 'happy', 3)] })
  if (modernFirmware(robot)) list.push({ weight: 1, quirk: 'doodles', commands: [drawing(robot, 'star', 5)] }, { weight: sky?.icon === 'sun' ? 2 : 0, quirk: 'doodles', commands: [drawing(robot, 'flower', 6), face('happy', 3)] })
  // Music on: it bobs along.
  if (nowPlaying(robot.id)) list.push({ weight: 9, quirk: 'fidgets', why: 'dancing to the music', commands: [chest('music', 6), face('happy', 4), ...(servos ? [{ type: 'gesture', name: 'dance' } as Command] : [])] }, { weight: 4, quirk: 'fidgets', why: 'dancing to the music', commands: [face('excited', 3), chest('music', 6)] })
  // A job well done: a tick when the to-do list has just been cleared.
  if (quirkOn(settings.quirks, 'fidgets')) list.push({ weight: 1, quirk: 'doodles', commands: [chest('check', 3), face('wink', 2)] }, { weight: 1, quirk: 'doodles', commands: [chest('scan', 4), face('confused', 3)] })
  if (settings.clock.enabled && modernFirmware(robot)) list.push({ weight: 1, quirk: 'fidgets', commands: [{ type: 'clock', on: true, seconds: 6 }] })
  // Whole reactions, where its face, chest and arms move together (robots that know how play them by themselves).
  if (robot.capabilities.life) {
    const react = (name: ReactionKey): Command => ({ type: 'react', name })
    const eyes = (name: EyeMoveKey): Command => ({ type: 'eyes', name })
    list.push(
      { weight: 3, quirk: 'fidgets', why: 'pondering', commands: [react('ponder')] },
      { weight: 2, quirk: 'fidgets', why: 'a little giggle', commands: [react('giggle')] },
      { weight: 2, quirk: 'fidgets', why: 'looking about', commands: [eyes('dart')] },
      { weight: 1, quirk: 'fidgets', why: 'rolling its eyes', commands: [react('eyeroll')] },
      { weight: 1, quirk: 'fidgets', commands: [react('shrug')] },
      { weight: quietHours >= 1 ? 3 : 1, quirk: 'fidgets', why: 'a yawn and a stretch', commands: [react('yawn')] },
      { weight: mood.key === 'sulky' || mood.key === 'lonely' ? 4 : 0, quirk: 'lonely', why: `feeling ${mood.label}`, commands: [react('sulk')] },
      { weight: mood.key === 'chuffed' || mood.key === 'delighted' ? 4 : 0, quirk: 'fidgets', why: `feeling ${mood.label}`, commands: [react('swoon')] },
      { weight: mood.key === 'festive' || mood.key === 'excited' ? 4 : 0, quirk: 'celebrations', why: `feeling ${mood.label}`, commands: [react('cheer')] },
      { weight: mood.key === 'jumpy' ? 4 : 0, quirk: 'weatherMoods', why: `feeling ${mood.label}`, commands: [react('startle')] },
    )
  }
  if (servos) list.push({ weight: 1, quirk: 'fidgets', commands: [{ type: 'gesture', name: 'stretch' }, face('sleepy', 2)] }, { weight: 2, quirk: 'fidgets', commands: [{ type: 'gesture', name: 'flap' }, face('happy', 3)] }, { weight: 1, quirk: 'fidgets', commands: [{ type: 'gesture', name: 'wave' }, face('wink', 2)] })
  // A robot that keeps the look you chose doesn't flash a cake or a party face all day long either.
  return list.filter((f) => f.weight > 0 && quirkOn(settings.quirks, f.quirk) && (settings.face.followsDay || f.quirk !== 'celebrations'))
}

function weighted<T extends { weight: number }>(list: T[]): T | undefined {
  let roll = Math.random() * list.reduce((n, f) => n + f.weight, 0)
  for (const f of list) {
    roll -= f.weight
    if (roll <= 0) return f
  }
  return list.at(-1)
}

/** How long it leaves between things it says unasked: an hour at chattiness 0 (if at all), a few minutes at 100. */
const musingGapMs = (chattiness: number) => (8 + 60 * (1 - chattiness / 100)) * 60_000

async function fidget(robot: RobotSummary, settings: Settings): Promise<void> {
  const q = settings.quirks
  const mood = moodFor(robot, settings)
  const resting = robot.state.mode === 'clock'
  if (resting) {
    // Peekaboo: its eyes come out from behind the clock for a moment.
    if (quirkOn(q, 'peek') && modernFirmware(robot) && Math.random() < 0.35) show(robot, [{ type: 'expression', name: pick<ExpressionKey>(['wink', 'happy', 'confused', 'surprised']), seconds: 3 }], 'peeking from behind the clock')
    return
  }
  const canSpeak = ['speak', 'soft'].includes(deliveryFor(settings.sound, 'chatter', isNight(settings)))
  if (quirkOn(q, 'musings') && canSpeak && q.chattiness > 0 && Date.now() - (lastSaid.get(robot.id) ?? 0) > musingGapMs(q.chattiness) && Math.random() < 0.15 + q.chattiness / 250) {
    await say(robot, 'musing', 'chatter', { expression: mood.key === 'content' ? 'happy' : mood.expression, chest: 'speaking' }, { mood: mood.label })
    return
  }
  const choice = weighted(fidgets(robot, settings, mood))
  if (choice) show(robot, choice.commands, choice.why ?? quirkWhy[choice.quirk])
}

// --- things that happen at set moments ---------------------------------------------------------------------

async function moments(robot: RobotSummary, settings: Settings): Promise<void> {
  const q = settings.quirks
  const t = wallNow()
  const hour = t.getHours()
  const minute = t.getMinutes()
  const once = (key: string) => firstToday(`${robot.id}:${key}`)

  // On the hour.
  if (q.hourly !== 'off' && minute === 0 && hour >= 7 && hour <= 22 && once(`hour-${hour}`)) {
    if (q.hourly === 'spoken') await say(robot, 'hourly', 'chime', { expression: 'happy', chest: 'notification', scroll: `${hour}:00` })
    else if (modernFirmware(robot) && settings.clock.enabled) show(robot, [{ type: 'clock', on: true, seconds: 8 }, { type: 'chest', name: 'notification', seconds: 3 }])
    else show(robot, [{ type: 'expression', name: 'surprised', seconds: 2 }, { type: 'chest', name: 'notification', seconds: 3 }])
    return
  }

  if (quirkOn(q, 'celebrations') && hour >= 8 && hour < 20) {
    const special = specialDay(settings, robot)
    if (special && once(special.key)) {
      // Among other people it tells them whose birthday it is, rather than wish it to whoever is there.
      const forOthers = special.key === 'birthday_owner' && !knowsWho(robot.id, settings)
      await say(robot, forOthers ? 'birthday_today' : special.key, 'chatter', { expression: 'excited', chest: 'cake', gesture: 'cheer', scroll: special.key === 'birthday_owner' && !forOthers ? 'Happy birthday!' : special.label }, { days: daysWords(daysTogether(robot)), ...(forOthers ? { what: settings.ai.ownerName || 'my owner' } : {}) })
      return
    }
    if (t.getDay() === 5 && hour === 16 && once('friday')) {
      await say(robot, 'friday', 'chatter', { expression: 'excited', chest: 'happy', gesture: 'dance', scroll: 'Friday!' })
      return
    }
    if (t.getDay() === 1 && hour === 9 && once('monday')) {
      await say(robot, 'monday', 'chatter', { expression: 'sleepy', chest: 'cup', scroll: 'Monday' })
      return
    }
  }

  // Nudges while you work.
  const workday = !q.workWeekdaysOnly || (t.getDay() >= 1 && t.getDay() <= 5)
  if (workday && inSpan(t, q.workFrom, q.workTo)) {
    const sinceStart = hour * 60 + minute - minutesOf(q.workFrom)
    // With a presence sensor it knows better: no nudges for an empty chair, and a stretch is due
    // after sitting that long, not at a time on the clock.
    const there = presenceOf(robot)
    if (there && !there.present) return
    const sat = there?.minutes ?? null
    const breakDue = sat !== null ? sat > 0 && sat % q.breakEveryMinutes === 0 && once(`sat-${sat}`) : sinceStart > 0 && sinceStart % q.breakEveryMinutes === 0 && once(`break-${sinceStart}`)
    if (q.breaks && breakDue) {
      lastBreak.set(robot.id, Date.now())
      await say(robot, 'break_nudge', 'wellbeing', { expression: 'happy', chest: 'cup', gesture: 'wave', scroll: 'Stretch!' })
      return
    }
    if (q.water && sinceStart > 0 && sinceStart % q.waterEveryMinutes === 0 && once(`water-${sinceStart}`)) {
      await say(robot, 'water_nudge', 'wellbeing', { expression: 'happy', chest: 'drop', scroll: 'Water!' })
      return
    }
  }

  // Bedtime: good night, then it sleeps.
  if (q.bedtime && hour * 60 + minute >= minutesOf(q.bedtimeAt) && hour * 60 + minute < minutesOf(q.bedtimeAt) + 10 && robot.state.mode !== 'sleeping' && once('bedtime')) {
    await say(robot, 'bedtime', 'chatter', { expression: 'sleepy', chest: 'sleeping', scroll: 'Good night' })
    queueCommand(robot.id, { type: 'sleep' }, 'quirk')
  }
}

// --- reacting to touch ---------------------------------------------------------------------------------------

const taps = new Map<string, number[]>()

/**
 * Something happened on the robot (a tap on its head, the talk button). It stops whatever was
 * ringing, and may get a greeting or a giggle out of it.
 */
export async function onRobotEvent(robot: RobotSummary, type: string): Promise<void> {
  const rang = acknowledge(robot.id)
  const settings = settingsFor(robot.id)
  const q = settings.quirks
  if (rang || !q.enabled || soundNow(settings).mode === 'dnd') return
  if (type !== 'touch') return
  const recent = [...(taps.get(robot.id) ?? []).filter((at) => Date.now() - at < 15_000), Date.now()]
  taps.set(robot.id, recent)
  if (await greet(robot, settings)) return
  if (!quirkOn(q, 'petting')) return
  if (recent.length >= 6) {
    taps.set(robot.id, [])
    await say(robot, 'pat_dizzy', 'chatter', { expression: 'dizzy', chest: 'thinking', scroll: 'Dizzy' })
  } else if (recent.length === 1 && Math.random() < 0.25 + q.chattiness / 200) {
    await say(robot, 'pat', 'chatter', { expression: 'love', chest: 'love' })
  }
}

// --- somebody there? (robots with a presence sensor) -----------------------------------------------------

const seen = new Map<string, { present: boolean; since: number }>()
const lastBreak = new Map<string, number>()

/** True when this robot has a presence sensor, it sees nobody, and the setting says to keep quiet then. */
export function nobodyThere(robot: RobotSummary, settings = settingsFor(robot.id)): boolean {
  return settings.presence.enabled && settings.presence.quietWhenAway && robot.state.present === false && (seen.get(robot.id)?.present ?? false) === false
}

/** What the sensor says: null without one, else whether someone is there and for how many minutes that has been so. */
export function presenceOf(robot: RobotSummary): { present: boolean; minutes: number | null } | null {
  if (robot.state.present === null || robot.state.present === undefined) return null
  const s = seen.get(robot.id)
  return { present: robot.state.present, minutes: s && s.present === robot.state.present ? Math.floor((Date.now() - s.since) / 60_000) : null }
}

/** Someone walked in, or the room went empty. Walking in can earn a hello and a word about what was missed. */
export async function onPresence(robot: RobotSummary, present: boolean): Promise<void> {
  const settings = settingsFor(robot.id)
  const before = seen.get(robot.id)
  seen.set(robot.id, { present, since: Date.now() })
  if (!present) {
    // Walking off within ten minutes of "time for a stretch" counts as taking the break.
    const nudged = lastBreak.get(robot.id)
    if (nudged && Date.now() - nudged < 600_000) {
      lastBreak.delete(robot.id)
      tally(robot.id, 'breaks')
    }
    return
  }
  // On guard: whoever this is gets told off, and that is all.
  if (await guardSees(robot)) return
  if (!settings.presence.enabled) return
  // Not known how long the room was empty (the server only just started): no "welcome back".
  const left = before && !before.present ? before.since : null
  const awayMinutes = left ? (Date.now() - left) / 60_000 : 0
  if (!settings.quirks.enabled || soundNow(settings).mode === 'dnd' || isRinging(robot.id)) return
  // What went off while the room was empty, said once you are back.
  const missed = left && settings.presence.missed
    ? pastReminders(10).filter((r) => r.firedAt && Date.parse(r.firedAt) >= left && r.kind !== 'alarm' && (r.robotId === null || r.robotId === robot.id)).map((r) => (r.kind === 'timer' ? (r.text ? `your ${r.text} timer went off` : 'a timer went off') : r.text ? `I reminded you to ${r.text}` : 'a reminder went off'))
    : []
  // The first time today it gets the proper good morning (with the briefing, when that is set to "when I say hello").
  const kept = left ? takeForReturn(robot.id) : []
  if (kept.length) {
    await say(robot, 'back_due', 'reminder', { expression: 'happy', chest: 'notification', gesture: 'wave', scroll: kept[0] }, { what: kept.join(', and ') })
    return
  }
  if (await greet(robot, settings)) return
  if (missed.length) {
    await say(robot, 'presence_missed', 'reminder', { expression: 'surprised', chest: 'notification', scroll: 'While you were out' }, { what: missed.slice(0, 3).join(', and ') })
  } else if (settings.presence.greet && awayMinutes >= settings.presence.greetAfterMinutes) {
    await say(robot, 'presence_back', 'chatter', { expression: 'happy', chest: 'happy', gesture: 'wave', scroll: 'Hello!' })
  } else if (awayMinutes >= 2 && robot.state.mode !== 'sleeping') {
    // Only out for a moment: a look and a smile, no words.
    show(robot, [{ type: 'expression', name: 'happy', seconds: 3 }, { type: 'chest', name: 'happy', seconds: 3 }], 'someone came back')
  }
}

const resting = new Map<string, { at: number; for: string; look: RestingLook }>()
interface RestingLook { idleExpression?: string; idleAnimation?: string; faceTheme?: string; special?: string }
/**
 * What the quirks change about how it looks at rest, for now: its mood on its face, the day on its
 * chest, a party theme. Nothing at all unless it was told that the day may change its look.
 */
export function restingLook(robot: RobotSummary): RestingLook {
  const settings = settingsFor(robot.id)
  if (!settings.face.followsDay) return {}
  const q = settings.quirks
  // Worked out again every 20 seconds, and at once when a setting it hangs on was changed.
  const hangsOn = JSON.stringify([q, settings.ai.callByName])
  const cached = resting.get(robot.id)
  if (cached && cached.for === hangsOn && Date.now() - cached.at < 20_000 && !feelings.has(robot.id)) return cached.look
  // Today's own occasion (a birthday), for the seasonal looks: those follow the face settings, not the quirks.
  const look: RestingLook = { special: specialDay(settings, robot)?.key }
  if (q.enabled) {
    const mood = moodFor(robot, settings)
    if (quirkOn(q, 'moodFace') && mood.key !== 'content' && mood.key !== 'jumpy' && mood.key !== 'melty' && mood.key !== 'shivery') look.idleExpression = mood.expression
    const hour = wallNow().getHours()
    if (quirkOn(q, 'dayChest')) {
      if (hour >= 22 || hour < 6) look.idleAnimation = 'sleeping'
      else if (hour < 9 && settings.weather.enabled && robotWeatherNow()) look.idleAnimation = 'weather'
      else if (mood.key === 'festive') look.idleAnimation = 'cake'
      // The day itself: the decoration stays up.
      const season = quirkOn(q, 'celebrations') && firmware08(robot) ? seasonal(wallNow()) : null
      if (season?.today && hour >= 6 && hour < 22) look.idleAnimation = season.drawings[0]
    }
    if (quirkOn(q, 'dressUp') && specialDay(settings, robot)) look.faceTheme = 'anime'
  }
  resting.set(robot.id, { at: Date.now(), for: hangsOn, look })
  return look
}

/** Back after losing the Wi-Fi or being switched off: the Wi-Fi bars on its chest and a relieved face. */
export function onBackOnline(robot: RobotSummary): void {
  const settings = settingsFor(robot.id)
  if (!settings.quirks.enabled || !quirkOn(settings.quirks, 'fidgets')) return
  const away = robot.lastSeen ? Date.now() - Date.parse(robot.lastSeen) : 0
  if (away < 90_000) return
  show(robot, [{ type: 'chest', name: 'wifi', seconds: 4 }, { type: 'expression', name: 'happy', seconds: 4 }], 'back online')
}

/**
 * The first hello of the day (with the briefing, when that is set to come with it), or a welcome
 * back after hours away. True when it said something.
 */
export async function greet(robot: RobotSummary, settings = settingsFor(robot.id)): Promise<boolean> {
  if (!quirkOn(settings.quirks, 'greetings')) return false
  const hour = wallNow().getHours()
  const away = robot.lastActive ? (Date.now() - Date.parse(robot.lastActive)) / 3600_000 : 0
  if (hour >= 5 && !doneToday(`${robot.id}:greeted`)) {
    firstToday(`${robot.id}:greeted`)
    if (settings.day.briefing === 'hello' && hour < 12 && firstToday('briefing')) {
      await alert({ kind: 'briefing', text: await briefingText(robot.id, undefined, willTell(robot, 'briefing') ? { heard: true } : undefined), scroll: 'Good morning', expression: 'happy', chest: 'calendar', gesture: 'wave', robotId: robot.id })
      return true
    }
    // Too late for the briefing: what today still holds comes with the hello, if there is anything.
    const rest = willTell(robot, 'reminder') ? await restOfDay(robot.id) : ''
    if (rest) {
      const p = await personalityFor(robot.id)
      const hello = speechify(await line(p, 'greeting_first', baseVars(p, robot.id))).text
      lastSaid.set(robot.id, Date.now())
      await alert({ kind: 'reminder', text: `${hello} ${speechify(rest, { maxSentences: 10 }).text}`, scroll: 'Hello!', expression: 'happy', chest: 'calendar', gesture: 'wave', robotId: robot.id }, 'quirk')
    } else await say(robot, 'greeting_first', 'chatter', { expression: 'happy', chest: 'heartbeat', gesture: 'wave', scroll: 'Hello!' })
    return true
  }
  if (away >= 4) {
    await say(robot, away >= 20 && quirkOn(settings.quirks, 'lonely') ? 'lonely_back' : 'welcome_back', 'chatter', { expression: away >= 20 ? 'love' : 'happy', chest: 'heartbeat', gesture: 'wave', scroll: 'Welcome back' })
    return true
  }
  return false
}

/** Marks today's greeting as done (someone said hello themselves). True when it was the first of the day. */
export function greetedNow(robotId: string): boolean {
  return firstToday(`${robotId}:greeted`)
}

// --- the tick -------------------------------------------------------------------------------------------------

/** Called every quarter minute. */
export async function tickQuirks(): Promise<void> {
  for (const robot of listRobots('paired')) {
    if (!robot.online || isRinging(robot.id)) continue
    const settings = settingsFor(robot.id)
    const q = settings.quirks
    if (!q.enabled) continue
    const sound = soundNow(settings)
    // Nobody there to see it: it saves its fidgets for later.
    if (nobodyThere(robot, settings)) continue
    const mode = robot.state.mode ?? 'idle'
    if (mode !== 'idle' && mode !== 'clock') continue
    if (mode === 'idle') await moments(robot, settings).catch((error) => console.error('[quirks]', error))
    if (sound.mode === 'dnd' || focusFor(robot.id)) continue
    // Give whatever it just did time to finish.
    if (Date.now() - Math.max(lastActed.get(robot.id) ?? 0, lastSaid.get(robot.id) ?? 0) < 12_000) continue
    const due = nextFidget.get(robot.id)
    const gap = fidgetGap(q.liveliness) * (mode === 'clock' ? 3 : 1)
    if (due === undefined) {
      nextFidget.set(robot.id, Date.now() + gap * 1000 * (0.3 + Math.random() * 0.7))
      continue
    }
    if (Date.now() < due || !Number.isFinite(gap)) continue
    nextFidget.set(robot.id, Date.now() + gap * 1000 * (0.5 + Math.random()))
    // Old firmware counts every command as company, so there it only fidgets while it would be awake anyway.
    if (!modernFirmware(robot)) {
      const sinceActive = robot.lastActive ? (Date.now() - Date.parse(robot.lastActive)) / 60_000 : Infinity
      if (mode !== 'idle' || sinceActive > settings.clock.afterMinutes) continue
    }
    await fidget(robot, settings).catch((error) => console.error('[quirks]', error))
  }
}

/**
 * What it wears at rest right now that is not what was chosen for it, and why ("because ..."), so the
 * portal can draw the robot as it is and offer to stop it. null: it looks exactly as chosen.
 */
export function wornToday(robot: RobotSummary, settings = settingsFor(robot.id)) {
  const { face, chest } = settings
  if (!face.followsDay) return null
  const look = restingLook(robot)
  const today = wallNow()
  const theme = look.faceTheme && look.faceTheme !== face.theme ? look.faceTheme : null
  const expression = look.idleExpression && look.idleExpression !== face.idleExpression ? look.idleExpression : null
  // (Only the plain heartbeat makes way for the day: see robotConfig.)
  const drawing = chest.idleAnimation === 'heartbeat' && look.idleAnimation !== 'heartbeat' ? look.idleAnimation ?? null : null
  const season = face.seasonal === 'auto' ? seasonWorn(face, today.getMonth() + 1, today.getDate(), look.special) : null
  if (!theme && !expression && !drawing && !season) return null
  const special = specialDay(settings, robot)
  const why = special ? `it's ${special.label}` : expression ? moodFor(robot, settings).why : season ? 'of the time of year' : 'of the time of day'
  return { theme, expression, chest: drawing, season, why }
}

/** What the portal's Quirks page shows about a robot right now. */
export function quirkStatus(robot: RobotSummary) {
  const settings = settingsFor(robot.id)
  const special = specialDay(settings, robot)
  return { worn: wornToday(robot, settings), mood: moodFor(robot, settings), days: daysTogether(robot), special: special?.label ?? null, occasion: special?.key ?? null, nextFidgetIn: nextFidget.has(robot.id) ? Math.max(0, Math.round((nextFidget.get(robot.id)! - Date.now()) / 1000)) : null }
}

export const lastGreetingDay = (robotId: string) => kvGet<string>(`once:${robotId}:greeted`, '')
export const forgetGreeting = (robotId: string) => kvSet(`once:${robotId}:greeted`, null)

/** The portal's "show me" buttons: a fidget right now, or one of its unprompted lines. */
export async function tryQuirk(robot: RobotSummary, what: string): Promise<void> {
  const settings = settingsFor(robot.id)
  if (what === 'fidget') return fidget(robot, settings)
  if (what === 'greet') {
    forgetGreeting(robot.id)
    await greet(robot, settings)
    return
  }
  if (what === 'briefing') {
    await alert({ kind: 'briefing', text: await briefingText(robot.id), scroll: 'Good morning', expression: 'happy', chest: 'calendar', gesture: 'wave', robotId: robot.id })
    return
  }
  const looks: Record<string, { expression?: ExpressionKey; chest?: string; gesture?: GestureKey; scroll?: string }> = {
    musing: { expression: 'thinking', chest: 'thinking' },
    break_nudge: { expression: 'happy', chest: 'cup', scroll: 'Break?' },
    water_nudge: { expression: 'happy', chest: 'drop', scroll: 'Water' },
    bedtime: { expression: 'sleepy', chest: 'sleeping', scroll: 'Bedtime' },
    hourly: { expression: 'happy', chest: 'notification' },
    pat: { expression: 'love', chest: 'love' },
    compliment: { expression: 'love', chest: 'love' },
  }
  if (!(what in looks)) throw createError({ statusCode: 400, statusMessage: 'I don\'t know that one.' })
  await say(robot, what, what === 'hourly' ? 'chime' : what.endsWith('_nudge') || what === 'bedtime' ? 'wellbeing' : 'chatter', looks[what]!, { time: spokenTime(wallNow()) })
}
