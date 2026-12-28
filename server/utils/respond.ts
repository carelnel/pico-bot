// What the robot says back to someone: a built-in voice command when the words are one (fast, no AI),
// otherwise the AI, in character. Both robots and the portal's "Talk to it" box come through here.
import { matchOwn } from './own'
import { routineNote, runRoutine } from './routines'
import type { TalkTrace } from '../../shared/why'
import { notMe } from './wakeLog'
import { sampleVarsFor } from './samples'
import type { CommandMatch } from '../../shared/commands'
import { movedTo, pickEvents } from '../../shared/events'
import type { LastCommand } from '../../shared/understand'
import { understand } from '../../shared/understand'
import { applyCorrections, fixName } from '../../shared/hearing'
import { lookFor } from '../../shared/look'
import { spokenPieces } from '../../shared/stream'
import { allReplyKeys, faceNames, matchCommand, normalizeHeard, numberIn as numberOf, nextDate, numberWords, samePersonality, splitItems, spokenDuration, spokenTime, voiceCommands } from '../../shared/commands'
import { allChestAnimations } from '../../shared/chest'
import type { Command } from '../../shared/protocol'
import type { ScreenCard } from '../../shared/card'
import { figureCard, makeCard } from '../../shared/card'
import { sketches } from '../../shared/sketch'
import { tickerTime } from '../../shared/ticker'
import { clockFigures, zonedDate } from '../../shared/clock'
import { sunTimes } from '../../shared/sun'
import { cityZones, moonFrame, moonOn, riddles } from '../../shared/extras'
import { activeGame, endGame, givesUp, riddleRight, startGuess, startRiddle } from './games'
import type { PlayOutcome } from './play'
import { playAnswer, runPlay } from './play'
import { pausedShow, performing, resumeShow, startShow, stopShow } from './perform'
import { daysUntil, monthName, ordinal } from './people'
import { datesFor, datesOn, savedLine } from './dates'
import { noises } from '../../shared/sounds'
import { holdingCommands, MusicError, musicStopsIn, nowPlaying, playMusic, playNoise, resumeMusic, skipMusic, spotifyVolume, stopMusic, stopMusicIn, whatsPlaying } from './music'
import type { ExpressionKey, GestureKey } from '../../shared/face'
import type { RoomAction } from '../../shared/rooms'
import { placeWords } from '../../shared/rooms'
import { announceTo, doInRoom, doneWords, placesFor, robotsIn, toldOverall } from './rooms'
import type { BanterPlan } from './banter'
import { banterPartner, startBanter } from './banter'
import { expressions, gestureKeys } from '../../shared/face'
import { framesToHex, marqueeFrames, numberFrame } from '../../shared/marquee'
import type { Personality } from '../../shared/personality'
import { fillTemplate, speechify } from '../../shared/personality'
import { defaultReplies } from '../../shared/replies'
import type { Repeat } from '../../shared/when'
import { repeatWords, spokenWhen } from '../../shared/when'
import type { AiAction, AiAnswer } from './ai'
import { AiDown } from './aiCall'
import { aiReady, askAi, canSearch, diaryLater, downMessage, lookUp, writeDiary } from './ai'
import { allMemories, birthdayFact, findDated, keepMemory } from './memory'
import { isTopic, spokenDay } from '../../shared/facts'
import { daysLabel, habitIn, parseHabit, yesOrNo } from '../../shared/habits'
import { briefingFor } from '../../shared/settings'
import { doHome, homeFor, lookAgain } from './home'
import { addHabit, afterYes, allHabits, answerHabit, askedHabit, doneAsking, habitSaid, habitsLeft, removeHabit, streakWords } from './habits'
import { headlineWords } from './news'
import type { CalendarEvent } from './calendar'
import { addLocalEvent, changeableEvents, changeEvent, eventTitles, undoEventChange, upcomingEvents } from './calendar'
import type { Vars } from './character'
import { baseVars, knowsWho, line, listWords, personalityFor, pick, voiceFor } from './character'
import { agendaWords, briefingText, eventsOn, firstToday, focusFor, focusLeft, restOfDay, nextEvent, nextEventPhrase, pauseFocus, resumeFocus, skipBreak, startFocus, stopFocus, todayKey, weatherSentence } from './day'
import { acknowledge, markTold, missedFor, missedSentence, modernFirmware, setSoundMode, soundNow } from './notify'
import { getPersonality, listPersonalities } from './personality'
import { kvGet, kvSet, useDb } from './db'
import { chatsToday, daysTogether, daysWords, feelingOf, greetedNow, moodFor, setFeeling, presenceOf } from './quirks'
import { addListItems, addReminder, cancelMatching, cancelReminder, forgetMemories, fromWallClock, lastFired, listItems, matchListItems, memories, pendingReminders, removeFromList, toWallClock, whenToDate } from './reminders'
import { allLists, isList, isOwnList, listLabel, ListError, makeList, ownLists, renameList, unwipeList, wipeList } from './lists'
import { getRobot, holdCommand, queueCommand, saveConversation, shortenConversation, updateRobot } from './robots'
import { timeZone, updateSection, settingsFor } from './settings'
import { demoForId, showCommand, canShow } from './demo'
import { guestAsking, guestMayNot } from './guests'
import { hasPanels, songCommand } from './songs'
import { findPicture, listPictures } from './pictures'
import { listLooks, nextLook, wearLook } from './looks'
import type { Look } from '../../shared/looks'
import { findLook } from '../../shared/looks'
import { privateActions, privateCommand, DEMO_REMINDER_MINUTES } from '../../shared/demo'
import { keepForReturn, lamp, startGuard, stopGuard, guarding, takeForReturn } from './care'
import { listReports, problem, signalWords } from './diagnostics'
import { FIRMWARE_VERSION } from './firmware'
import { sketchFor } from './sketch'
import { hasTicker, showTicker, stopwatchKey } from './ticker'
import { aboutRobot, cardAsked, factCard, sayAddress } from './about'
import { startSpeedTest } from './speedtest'
import { charts } from './stats'
import { startUpdate, updateEveryRobot, updateState } from './updates'
import { setCommandAudio, speakLive, speechForRobot } from './speech'

export interface RobotReply {
  heard: string
  say: string
  expression: string
  chest: string
  gesture: string
  /** "command" when a built-in command answered, "ai" when the AI did. */
  source: 'command' | 'ai' | 'system'
  command?: string
  personality: string
  /** Something to do after speaking: sleep, or show the clock or the weather for a bit. */
  after?: 'sleep' | 'clock' | 'weather'
  /** Shown in big letters on its face while it says this (its version, its address). */
  card?: ScreenCard
  /** It asked something (or a game is on): the microphone opens again for the answer. */
  listen?: boolean
  /**
   * For a robot that says how it was asked (`Asked`): what to do after speaking. "talk": go on
   * listening, this is a conversation; "answer": listen once more, it asked something.
   */
  again?: Again
  /** A command of your own did something that ends a conversation (music, do not disturb). */
  closes?: boolean
  /** Nothing in this reply ends a conversation, should the robot be in one. */
  open?: boolean
  /** How a built-in command was recognised: said exactly, respelled, by its sound, or as a follow-up. */
  via?: string
  /** When the AI answered: which one, how long it took and what it cost. */
  ai?: Pick<AiAnswer, 'provider' | 'model' | 'via' | 'cents' | 'firstMs' | 'totalMs' | 'usage'>
  /** When the AI couldn't answer: why, in plain words for the portal. */
  problem?: string
  /** How many times it searched the web for this answer. */
  searches?: number
  /** The first phrase of the command of your own that answered. */
  own?: string
  /** The sentence after your corrections, when they changed it. */
  understoodAs?: string
}

/** Called while a reply is being made, so its voice can start before the whole reply is known. */
export interface ReplyHooks {
  /** Without a robot (the portal's own chat): answer as this one would, with its settings. */
  as?: string | null
  onLook?: (look: { expression?: string; chest?: string; gesture?: string; card?: ScreenCard }) => void
  onSentence?: (sentence: string) => void
  /** Aborted when the robot is interrupted while it answers. */
  signal?: AbortSignal
  /** It has gone quiet for a while (it is looking something up) and, later, that it is back. */
  onWait?: (waiting: boolean) => void
}

type Outcome = Omit<RobotReply, 'heard' | 'source' | 'personality'> & {
  personality?: string
  /** Things to do once it has said its piece: a parade of faces, numbers on its chest. */
  then?: Later[]
  /** The reminder, alarm or event this made, so "cancel that" and "make it four" find it. */
  created?: number
  /** Something to perform once the words are said: a story, a stretch. */
  show?: PlayOutcome['show'] | BanterPlan
}
/** A command and how many seconds after the words it should start. */
type Later = [number, Command]

/** A number the way it's said: "twelve", "twelve point five", "about three point three three". */
export function sayNumber(n: number): string | null {
  if (!Number.isFinite(n) || Math.abs(n) >= 1e9) return null
  const sign = n < 0 ? 'minus ' : ''
  const abs = Math.abs(n)
  const whole = (v: number): string => {
    if (v < 1000) return numberWords(v)
    if (v < 1_000_000) return `${numberWords(Math.floor(v / 1000))} thousand${v % 1000 ? `${v % 1000 < 100 ? ' and' : ''} ${numberWords(v % 1000)}` : ''}`
    return `${whole(Math.floor(v / 1_000_000))} million${v % 1_000_000 ? ` ${whole(v % 1_000_000)}` : ''}`
  }
  if (Math.abs(abs - Math.round(abs)) < 1e-9) return sign + whole(Math.round(abs))
  const rounded = Math.round(abs * 100) / 100
  const exact = Math.abs(rounded - abs) < 1e-9
  const digits = rounded.toFixed(2).split('.')[1]!.replace(/0+$/, '')
  if (!digits) return `about ${sign}${whole(Math.round(rounded))}`
  return `${exact ? '' : 'about '}${sign}${whole(Math.floor(rounded))} point ${digits.split('').map((d) => numberWords(Number(d))).join(' ')}`
}

/** A square that grows and shrinks, for breathing along with: four seconds in, four out. */
function breathFrames(): number[][] {
  const square = (size: number): number[] => {
    const from = (8 - size) / 2
    const row = ((0xff >> from) & (0xff << from)) & 0xff
    return Array.from({ length: 8 }, (_, y) => (y >= from && y < 8 - from ? row : 0))
  }
  const sizes = [2, 2, 4, 4, 6, 6, 8, 8, 8, 8, 6, 6, 4, 4, 2, 2]
  return sizes.map(square)
}

interface Ctx {
  robotId: string | null
  /** Whose settings count when it isn't said to a robot (the portal's chat, "try it"). */
  as?: string | null
  p: Personality
  /** The cheat sheet's "try it": say what would happen, change nothing. */
  dry: boolean
  /** What was done just before, when this sentence leans on it ("cancel that", "make it four"). */
  last?: Last | null
  /** The words that were heard, for the commands that read more out of them. */
  heard?: string
  /** The AI asked for this, not somebody in so many words. */
  ai?: boolean
}

/** The last command of each robot (and of the portal's own chat box), for follow-ups. */
type Last = LastCommand & { created?: number }
const lasts = new Map<string, Last>()
const lastKey = (robotId: string | null) => robotId ?? 'portal'

const wallNow = () => zonedDate(timeZone())
const safeRobot = (id: string) => {
  try {
    return getRobot(id)
  } catch {
    return null
  }
}
/** The owner's own lists and what is in their calendar, by name, so that a sentence can name them. */
export const known = (robotId: string | null) => ({ lists: ownLists(), events: eventTitles(), places: placesFor(robotId), home: homeFor(robotId, robotId ? safeRobot(robotId)?.room : null) })
const countOf = (n: number, one: string, many = `${one}s`) => (n === 1 ? `one ${one}` : `${numberWords(n)} ${many}`)
const percentWords = (n: number) => numberWords(Math.round(n))

/** "at half past three", or "every weekday at eight" for one that repeats. */
function whenWords(at: Date, repeat: Repeat = ''): string {
  if (repeat) return `${repeatWords[repeat]} at ${spokenTime(at)}`
  return spokenWhen(at, wallNow())
}

/** The same for something in the calendar: an all-day event has a day and no time. */
function eventWhen(at: Date, allDay: boolean): string {
  const words = spokenWhen(at, wallNow())
  return allDay ? words.replace(/ at .*$/, '').replace(/^at .*$/, 'today') : words
}

function timerLabel(r: { text: string; dueAt: string }): string {
  const left = spokenDuration(Math.max(0, (Date.parse(r.dueAt) - Date.now()) / 1000))
  return r.text ? `${r.text}, ${left} left` : `${left} left`
}

/** The entry on the list of things to say that a match belongs to. ("Undo that" is part of the command it undoes.) */
const commandFor = (key: string) => voiceCommands.find((c) => c.key === key) ?? voiceCommands.find((c) => c.replies.includes(key))

// --- the commands ---------------------------------------------------------------------------------

export async function runCommand(match: CommandMatch, heard: string, ctx: Ctx): Promise<Outcome> {
  const { robotId, p, dry } = ctx
  /** Whose settings this reads and changes. Nobody's in particular: every robot's. */
  const who = robotId ?? ctx.as ?? null
  // "Make it four" and "cancel that" are about the very thing that was just made.
  const made = ctx.last?.created
  // An answer in a game has no entry of its own in the list of things to say.
  const found = commandFor(match.key)
  const def = found!
  const look = { expression: found?.expression ?? ('happy' as ExpressionKey), chest: found?.chest ?? 'off', gesture: found?.gesture ?? ('none' as GestureKey) }
  const vars: Vars = baseVars(p, robotId, who)
  // Answer "good morning" with good morning, whatever the clock says.
  const greeted = /good (morning|afternoon|evening)/i.exec(heard)
  if (greeted) vars.greeting = `Good ${greeted[1]!.toLowerCase()}`
  const say = async (key: string, extra: Vars = {}) => line(p, key, { ...vars, ...extra })
  const settings = settingsFor(who)
  // In front of an audience (the Demo page) it keeps its owner's day to itself: it neither reads
  // out nor changes the calendar, reminders, lists and memories. A timer, or a reminder for a few
  // minutes from now, is part of the show and works as always.
  const guests = dry ? null : demoForId(robotId, settings)
  if (guests?.on) {
    const minutes = match.key === 'remind_set' && match.when ? (whenToDate(match.when).getTime() - Date.now()) / 60_000 : null
    // (A guest whose link allows it may use the lights.)
    const theirs = Boolean(match.home && guestAsking()?.own)
    if (guestMayNot(match.key) || !theirs && privateCommand(match.key, guests.hide, { minutes, justMade: Boolean(made), text: match.text })) return { ...look, expression: 'wink', chest: 'mute', gesture: 'none', say: await say('private') }
  }

  /** An answer that is a number, for its screen when the settings say it may show those. */
  const figure = (n: number) => (settings.chat.onScreen === 'answers' ? figureCard(new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }).format(n)) ?? undefined : undefined)

  /** Does what runs for a while (a timer, counting) show on this robot's face? */
  const ticks = Boolean(robotId) && settings.face.ticker !== 'off' && hasTicker(safeRobot(robotId!))

  /** A drawing with the answer, on a robot that can and may show one. */
  const draw = (card: ScreenCard | undefined) => sketchFor(robotId, card)
  /** A time on its face, in figures: "5:12", or "5:12 AM". */
  const figures = (d: Date) => clockFigures(d, settings.clock.hour24)

  // Lines about a place start with it now and then: "the kitchen" gets its capital back.
  const sayPlace = async (key: string, extra: Vars = {}) => (await say(key, extra)).replace(/(^|[.!?] )(\p{Ll})/gu, (_, before: string, c: string) => `${before}${c.toUpperCase()}`)
  const place = match.places ? placeWords(match.places) : ''

  switch (match.key) {
    // --- other rooms and other robots ---
    case 'announce': {
      const at = match.places ?? []
      const to = dry ? [] : robotsIn(at, robotId)
      if (dry) return { ...look, say: await sayPlace('announce_sent', { place }) }
      if (!to.length) return { ...look, expression: 'confused', chest: 'off', gesture: 'none', say: await sayPlace(at.some((x) => x.kind === 'room') && robotsIn([{ kind: 'everyone', id: '', name: '' }], robotId).length ? 'announce_nowhere' : 'announce_alone', { place }) }
      const { told } = announceTo(to, match.text ?? '', robotId)
      const how = toldOverall(told)
      if (how === 'said') return { ...look, say: await sayPlace('announce_sent', { place }) }
      if (how === 'shown') return { ...look, say: await sayPlace('announce_shown', { place }) }
      return { ...look, expression: 'thinking', gesture: 'none', say: await sayPlace(how === 'off' ? 'announce_off' : 'announce_held', { place }) }
    }
    case 'room_do': {
      const action = match.target as RoomAction
      const n = match.numbers?.[0]
      if (dry) return { ...look, say: action === 'play' ? await sayPlace('room_playing', { place, what: match.text || 'some music' }) : await sayPlace('room_done', { place, what: doneWords[action].replace('{n}', percentWords(n ?? 50)) }) }
      const to = robotsIn(match.places ?? [])
      if (!to.length) return { ...look, expression: 'confused', chest: 'off', say: await sayPlace('room_nowhere', { place }) }
      try {
        const done = await doInRoom(to, action, { value: n, query: match.text }, robotId)
        if (!done.robots.length) return { ...look, expression: 'confused', chest: 'off', say: await sayPlace('room_off', { place }) }
        const then = done.later.map((c): Later => [0.3, c])
        // It listens on after an answer in a conversation, but not with music on, asleep or muted.
        const closes = Boolean(robotId && done.robots.includes(robotId) && ['play', 'sleep', 'mute'].includes(action))
        if (action === 'play') return { ...look, chest: 'music', gesture: 'dance', say: await sayPlace('room_playing', { place, what: done.title }), then, closes }
        return { ...look, say: await sayPlace('room_done', { place, what: doneWords[action].replace('{n}', percentWords(n ?? 50)) }), then, closes }
      } catch (error) {
        if (!(error instanceof MusicError)) console.error('[room]', error)
        return { ...look, expression: 'confused', chest: 'off', say: await say('music_error', { reason: error instanceof MusicError ? error.message : 'Something went wrong there.' }) }
      }
    }
    case 'room_which': {
      const room = robotId ? safeRobot(robotId)?.room : null
      return room || dry ? { ...look, say: await sayPlace('room_which', { place: room ? placeWords([{ kind: 'room', id: room, name: room }]) : 'the study' }) } : { ...look, say: await say('room_unknown') }
    }
    case 'room_set': {
      if (!dry && robotId) updateRobot(robotId, { room: match.places?.[0]?.name })
      return { ...look, say: await sayPlace('room_set', { place }) }
    }
    case 'update_all': {
      if (dry) return { ...look, say: await say('update_all', { count: 'Two robots are' }) }
      // After the words, like its own update: that takes the robot's whole attention.
      const { robots } = updateEveryRobot({ after: robotId ? { [robotId]: 7000 } : {} })
      const going = robots.filter((r) => r.how === 'started' || r.how === 'waiting').length
      if (!going) return { ...look, expression: 'happy', chest: 'check', say: await say('update_all_current') }
      return { ...look, say: await say('update_all', { count: going === 1 ? 'One robot is' : `${numberWords(going).replace(/^./, (c) => c.toUpperCase())} robots are` }) }
    }
    case 'banter': {
      if (dry || !robotId) return { ...look, say: await say('banter_start') }
      const partner = banterPartner(robotId, match.places)
      if (!partner.robot) return { ...look, expression: 'sad', chest: 'off', gesture: 'none', say: await sayPlace(`banter_${partner.why}`, { place: partner.name ?? 'the other one' }) }
      return { ...look, say: await say('banter_start'), show: { banterWith: partner.robot.id, topic: match.text ?? '' } }
    }

    // --- the house ---
    case 'home_do':
    case 'home_scene':
    case 'home_ask': {
      const r = await doHome(match.home!, { dry, ai: ctx.ai, say: sayNumber })
      const said = (await say(r.key, r.vars)).replace(/^\p{Ll}/u, (c) => c.toUpperCase())
      if (r.bad) return { ...look, expression: 'confused', chest: 'off', gesture: 'none', say: said }
      return { ...look, ...(r.key === 'home_which' || r.key === 'home_where' ? { expression: 'thinking' as ExpressionKey, chest: 'thinking' } : {}), say: said, card: r.figure === undefined ? undefined : figure(r.figure) }
    }

    // --- everyday ---
    case 'weather':
    case 'weather_tomorrow':
    case 'weather_week': {
      const w = await weatherSentence(match.key === 'weather' ? 0 : match.key === 'weather_tomorrow' ? 1 : 'week')
      if (!w) return { ...look, expression: 'thinking', chest: 'cloud', say: await say('weather_off') }
      return { ...look, chest: match.key === 'weather' ? 'weather' : w.icon, say: await say(match.key, { weather: w.text }), after: match.key === 'weather' && settings.clock.enabled ? 'weather' : undefined }
    }
    case 'time':
    case 'date':
      // Say it, then show the clock face for a few seconds.
      return { ...look, say: await say(match.key), after: settings.clock.enabled ? 'clock' : undefined }

    // --- timers ---
    case 'timer_set': {
      const duration = spokenDuration(match.seconds!)
      const said = await say(match.text ? 'timer_named_set' : 'timer_set', { duration, what: match.text })
      if (!robotId) return { ...look, chest: 'timer', say: dry ? said : `${said} (In the portal this is pretend: timers run on robots.)` }
      if (!dry) {
        // A timer with the same name (or the unnamed one) starts over.
        for (const t of pendingReminders({ robotId, kind: 'timer' })) if (t.robotId === robotId && (t.text || '') === (match.text ?? '')) cancelReminder(t.id)
        const created = addReminder({ robotId, kind: 'timer', text: match.text ?? '', dueAt: new Date(Date.now() + match.seconds! * 1000), seconds: match.seconds }).id
        return { ...look, chest: 'timer', say: said, created }
      }
      return { ...look, chest: 'timer', say: said }
    }
    case 'timer_left': {
      const timers = robotId ? pendingReminders({ robotId, kind: 'timer' }) : []
      const named = match.text ? timers.find((t) => t.text && (t.text.includes(match.text!) || match.text!.includes(t.text))) : undefined
      const t = named ?? timers[0]
      if (!dry) showTicker(robotId, t ? 'timer' : 'focus')
      if (t) return { ...look, say: await say('timer_left', { left: spokenDuration(Math.max(0, (Date.parse(t.dueAt) - Date.now()) / 1000)) }) }
      const focus = robotId ? focusFor(robotId) : null
      if (focus) return { ...look, chest: 'focus', say: await say(focus.phase === 'break' ? 'break_left' : 'focus_left', { left: spokenDuration(focusLeft(focus)) }) }
      return { ...look, say: await say('timer_none') }
    }
    case 'timer_list': {
      if (!dry) showTicker(robotId, 'timer')
      const timers = robotId ? pendingReminders({ robotId, kind: 'timer' }) : []
      if (!timers.length) return { ...look, say: await say('timer_none') }
      return { ...look, say: await say('timer_list', { items: listWords(timers.map(timerLabel)) }) }
    }
    case 'timer_cancel': {
      if (!robotId) return { ...look, say: await say('timer_none') }
      const timers = pendingReminders({ robotId, kind: 'timer' })
      const which = match.target ?? 'next'
      // "Cancel that", straight after starting one: that very timer, not the one that ends soonest.
      const justMade = made && ctx.last?.match.key === 'timer_set' ? timers.find((t) => t.id === made) : undefined
      if (justMade) {
        if (!dry) cancelReminder(justMade.id)
        return { ...look, say: await say('timer_cancel') }
      }
      const hit = which === 'all' ? timers : which === 'next' ? timers.slice(0, 1) : timers.filter((t) => t.text && (t.text.includes(which) || which.includes(t.text)))
      if (!hit.length) return { ...look, say: await say('timer_none') }
      if (!dry) for (const t of hit) cancelMatching(robotId, 'timer', t.text || 'next')
      return { ...look, say: await say('timer_cancel') }
    }

    // --- reminders and alarms ---
    case 'remind_set': {
      if (!match.when) return { ...look, expression: 'confused', chest: 'off', say: await say('remind_when') }
      const what = match.text || 'it\'s time'
      if (!dry && match.target === 'replace' && made) cancelReminder(made)
      const created = dry ? undefined : addReminder({ robotId, kind: 'reminder', text: what, dueAt: whenToDate(match.when), repeat: match.when.repeat }).id
      // "In ten minutes" is answered the way it was asked, not as a time of day.
      const soon = match.when.inSeconds && match.when.inSeconds <= 3 * 3600 ? `in ${spokenDuration(match.when.inSeconds)}` : null
      return { ...look, created, say: await say('remind_set', { what, when: soon ?? whenWords(match.when.at, match.when.repeat) }) }
    }
    case 'remind_list': {
      const list = pendingReminders({ robotId, kind: 'reminder' })
      const dates = guests?.hide.memory ? '' : await datesFor({ from: wallNow(), to: new Date(Date.now() + 30 * 86_400_000), label: 'And from what I remember' }, robotId, { calendar: true, reminders: true })
      if (!list.length) return { ...look, say: `${await say('remind_none')} ${dates}`.trim() }
      const items = listWords(list.slice(0, 5).map((r) => `${r.text} ${whenWords(toWallClock(new Date(r.dueAt)), r.repeat)}`))
      return { ...look, say: `${await say('remind_list', { count: countOf(list.length, 'reminder'), items })} ${dates}`.trim() }
    }
    case 'remind_cancel': {
      const pending = pendingReminders({ robotId, kind: 'reminder' })
      const which = match.target ?? 'next'
      // "Cancel that", straight after setting one: that very reminder, not one that sounds like it.
      const justMade = made ? pending.find((r) => r.id === made) : undefined
      if (justMade && ctx.last?.match.key === 'remind_set') {
        if (!dry) cancelReminder(justMade.id)
        return { ...look, say: await say('remind_cancel', { what: justMade.text, count: 'one reminder' }) }
      }
      const words = which.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
      const hit = which === 'all' ? pending : which === 'next' ? pending.slice(0, 1) : pending.filter((r) => words.some((w) => r.text.toLowerCase().includes(w)))
      if (!hit.length) return { ...look, expression: 'confused', say: await say(pending.length ? 'remind_cancel_none' : 'remind_none') }
      if (!dry) cancelMatching(robotId, 'reminder', which)
      return { ...look, say: await say('remind_cancel', { what: hit.length > 2 ? countOf(hit.length, 'reminder') : listWords(hit.map((r) => r.text)), count: countOf(hit.length, 'reminder') }) }
    }
    case 'alarm_set': {
      if (!dry && match.target === 'replace' && made) cancelReminder(made)
      const created = dry ? undefined : addReminder({ robotId, kind: 'alarm', text: match.text ?? '', dueAt: whenToDate(match.when!), repeat: match.when!.repeat }).id
      return { ...look, created, say: await say('alarm_set', { when: whenWords(match.when!.at, match.when!.repeat).replace(/^at /, '') }) }
    }
    case 'alarm_list': {
      const list = pendingReminders({ robotId, kind: 'alarm' })
      if (!list.length) return { ...look, say: await say('alarm_none') }
      return { ...look, say: await say('alarm_list', { items: listWords(list.slice(0, 5).map((r) => `${r.text ? `${r.text}, ` : ''}${whenWords(toWallClock(new Date(r.dueAt)), r.repeat).replace(/^at /, '')}`)), count: countOf(list.length, 'alarm') }) }
    }
    case 'alarm_cancel': {
      const list = pendingReminders({ robotId, kind: 'alarm' })
      if (!list.length) return { ...look, say: await say('alarm_none') }
      if (made && ctx.last?.match.key === 'alarm_set' && list.some((r) => r.id === made)) {
        if (!dry) cancelReminder(made)
        return { ...look, say: await say('alarm_cancel') }
      }
      if (!dry) cancelMatching(robotId, 'alarm', match.target ?? 'next')
      return { ...look, say: await say('alarm_cancel') }
    }
    case 'snooze': {
      const last = lastFired(robotId)
      if (!last) return { ...look, expression: 'confused', chest: 'off', say: await say('snooze_none') }
      // "Snooze for twenty minutes" says how long; a plain "snooze" takes the usual.
      const minutes = match.seconds ? Math.max(1, Math.min(180, Math.round(match.seconds / 60))) : settings.day.snoozeMinutes
      if (!dry) addReminder({ robotId: last.robotId, kind: last.kind, text: last.text, dueAt: new Date(Date.now() + minutes * 60_000) })
      return { ...look, say: await say('snooze', { duration: spokenDuration(minutes * 60) }) }
    }

    // --- the day ---
    case 'agenda_today':
    case 'agenda_tomorrow': {
      const offset = match.key === 'agenda_today' ? 0 : 1
      const events = eventsOn((await upcomingEvents()).events, offset)
      const dates = guests?.hide.memory ? [] : datesOn(offset, robotId)
      if (dates.length) return { ...look, say: `${events.length ? await say('agenda', { when: offset ? 'Tomorrow' : 'Today', events: agendaWords(events) }) : ''} ${dates.join(' ')}`.trim() }
      if (!events.length) return { ...look, say: await say('agenda_none', { when: offset ? 'tomorrow' : 'today' }) }
      return { ...look, say: await say('agenda', { when: offset ? 'Tomorrow' : 'Today', events: agendaWords(events) }) }
    }
    case 'next_event': {
      const next = nextEvent((await upcomingEvents()).events)
      if (!next) return { ...look, say: await say('next_none') }
      // "Push it back an hour", straight after this, is about that one.
      match.text = next.title
      return { ...look, created: next.localId, say: await say('next_event', { event: nextEventPhrase(next) }) }
    }
    case 'briefing':
      return { ...look, say: await briefingText(robotId, p, dry ? undefined : { heard: true }), after: settings.clock.enabled && settings.weather.enabled ? 'weather' : undefined }
    case 'event_add': {
      if (!match.when) return { ...look, expression: 'confused', chest: 'off', say: await say('event_when') }
      const what = match.text || 'something'
      const when = eventWhen(match.when.at, match.when.assumedTime)
      if (dry) return { ...look, say: await say('event_add', { what, when }) }
      const result = await addLocalEvent({ title: what.replace(/^./, (c) => c.toUpperCase()), start: whenToDate(match.when), allDay: match.when.assumedTime })
      if (result.caldav !== 'off' && result.caldav !== 'ok') return { ...look, expression: 'confused', chest: 'warning', say: await say('event_failed', { what, when }) }
      return { ...look, created: result.event.localId, say: await say('event_add', { what, when }) }
    }
    case 'event_cancel':
    case 'event_move': {
      const wall = (iso: string) => toWallClock(new Date(iso))
      const all = (await changeableEvents()).map((e) => ({ e, title: e.title, start: wall(e.start), end: wall(e.end), allDay: e.allDay }))
      // "Move it to Friday": the very one that was just put in or read out, else the one that is called that.
      const that = match.target === 'that' ? all.find((x) => x.e.localId !== undefined && x.e.localId === made) ?? all.find((x) => x.title === match.text) : undefined
      const hits = that ? [that] : pickEvents(all, match, wallNow())
      if (!hits.length) return { ...look, expression: 'confused', chest: 'off', gesture: 'none', say: await say('event_none', { what: match.text && !/^(?:next )?(?:event|meeting|appointment|booking)s?$/.test(match.text) ? match.text : 'anything like that' }) }
      if (hits.length > 1) {
        match.asked = 'which'
        return { ...look, expression: 'thinking', chest: 'calendar', gesture: 'none', say: await say('event_which', { items: listWords(hits.slice(0, 4).map((x) => (x.allDay ? `${x.title} ${eventWhen(x.start, true)}` : nextEventPhrase(x.e)))) }) }
      }
      const hit = hits[0]!
      const what = hit.title
      if (match.key === 'event_move' && !match.when && match.seconds === undefined) {
        match.asked = 'when'
        return { ...look, expression: 'thinking', gesture: 'none', say: await say('event_move_when', { what }) }
      }
      const to = match.key === 'event_move' ? movedTo(hit, match) : null
      const when = eventWhen((to ?? hit).start, (to ?? hit).allDay)
      const event: CalendarEvent = hit.e
      const result = dry ? 'ok' : await changeEvent(event, to && { start: fromWallClock(to.start), end: fromWallClock(to.end), allDay: to.allDay })
      const bad = { ...look, expression: 'confused' as const, chest: 'warning', gesture: 'none' as const }
      if (result === 'readonly') return { ...bad, chest: 'calendar', say: await say('event_readonly', { what, where: event.calendar }) }
      if (result === 'repeats') return { ...bad, chest: 'calendar', say: await say('event_repeats', { what }) }
      if (result === 'failed') return { ...bad, say: await say('event_change_failed', { what }) }
      // From here on "it" is this event, whatever words found it.
      Object.assign(match, { text: what, from: undefined, target: 'that' })
      return result === 'half' ? { ...bad, created: event.localId, say: await say('event_half', { what }) } : { ...look, created: event.localId, say: await say(match.key, { what, when }) }
    }
    case 'event_undo': {
      const back = dry ? { title: 'Lunch', result: 'ok' as const } : await undoEventChange()
      if (!back) return { ...look, expression: 'confused', chest: 'off', say: await say('event_undo_none') }
      if (back.result !== 'ok') return { ...look, expression: 'confused', chest: 'warning', say: await say(back.result === 'half' ? 'event_half' : 'event_change_failed', { what: back.title }) }
      return { ...look, say: await say('event_undo', { what: back.title }) }
    }
    case 'false_wake': {
      const marked = robotId ? notMe(robotId, heard, dry) : dry
      return marked ? { ...look, say: await say('false_wake') } : { ...look, expression: 'confused', say: await say('false_wake_none') }
    }
    case 'mode_status': {
      const now = soundNow(settings)
      const mode = now.muted ? 'muted' : { normal: 'talking normally', soft: 'keeping my voice down', visual: 'only showing you things', dnd: 'on do not disturb' }[now.mode]
      return { ...look, say: await say('mode_status', { mode: now.night && !now.muted ? `${mode}, because it's night` : mode }) }
    }
    case 'missed': {
      const missed = missedFor(robotId)
      if (!missed.length) return { ...look, chest: 'check', say: await say('missed_none') }
      if (!dry) markTold(missed, robotId)
      return { ...look, say: await say('missed', { missed: missedSentence(missed) }) }
    }

    // --- lists and notes ---
    case 'list_add': {
      const items = splitItems(match.text ?? '')
      let list = match.list ?? 'shopping'
      // A list that isn't there yet is started with this on it.
      let made = false
      if (list.startsWith('new:')) {
        const name = list.slice(4)
        if (dry) return { ...look, say: await say('list_started', { what: listWords(items), list: listLabel(list) }) }
        try {
          const start = makeList(name)
          list = start.list.id
          made = start.made
        } catch (error) {
          return { ...look, expression: 'confused', chest: 'off', say: error instanceof ListError ? error.message : 'I couldn\'t make that list.' }
        }
      }
      if (!dry) addListItems(list, items)
      match.list = list
      return { ...look, say: await say(made ? 'list_started' : 'list_add', { what: listWords(items), list: listLabel(list) }) }
    }
    case 'list_read': {
      const list = match.list ?? 'shopping'
      const items = listItems(list)
      if (!items.length) return { ...look, say: await say('list_empty', { list: listLabel(list) }) }
      return { ...look, say: await say('list_read', { list: listLabel(list), items: listWords(items.slice(0, 12).map((i) => i.text)), count: countOf(items.length, 'thing') }) }
    }
    case 'list_remove': {
      const lists = match.list ? [match.list] : allLists().map((l) => l.id)
      for (const list of lists) {
        const hit = matchListItems(listItems(list), match.text ?? '')
        if (!hit.length) continue
        if (!dry) removeFromList(list, match.text ?? '')
        const words = { what: listWords(hit.map((i) => i.text)), list: listLabel(list) }
        // The last thing ticked off a list (other than the shopping) is worth a little party.
        if (list !== 'shopping' && listItems(list).length === (dry ? hit.length : 0)) return { ...look, expression: 'excited', chest: 'check', gesture: 'cheer', say: await say('list_done', words) }
        return { ...look, say: await say('list_remove', words) }
      }
      return { ...look, expression: 'confused', chest: 'off', say: await say('list_remove_none', { list: listLabel(lists[0]!) }) }
    }
    case 'list_clear': {
      const list = match.list ?? 'shopping'
      if (!dry) wipeList(list, false)
      return { ...look, say: await say('list_clear', { list: listLabel(list) }) }
    }
    case 'list_new': {
      const name = match.text ?? ''
      if (dry) return { ...look, say: await say('list_new', { list: listLabel(name) }) }
      try {
        const { list, made } = makeList(name)
        return { ...look, say: await say(made ? 'list_new' : 'list_there', { list: listLabel(list.id) }) }
      } catch (error) {
        return { ...look, expression: 'confused', chest: 'off', say: error instanceof ListError ? error.message : 'I couldn\'t make that list.' }
      }
    }
    case 'list_rename': {
      const old = listLabel(match.list ?? '')
      try {
        if (!dry) renameList(match.list ?? '', match.text ?? '')
        return { ...look, say: await say('list_rename', { what: old, list: dry ? `${match.text} list` : listLabel(match.list!) }) }
      } catch (error) {
        return { ...look, expression: 'confused', chest: 'off', say: error instanceof ListError ? error.message : 'I couldn\'t change that.' }
      }
    }
    case 'list_delete': {
      const list = match.list ?? ''
      if (!isOwnList(list)) return { ...look, expression: 'confused', chest: 'off', say: await say('list_unknown', { list: listLabel(list), items: listWords(allLists().map((l) => l.name)) }) }
      const label = listLabel(list)
      const count = listItems(list).length
      if (!dry) wipeList(list, true)
      return { ...look, say: await say('list_delete', { list: label, count: count ? countOf(count, 'thing') : 'nothing' }) }
    }
    case 'list_names': {
      const lists = allLists()
      return { ...look, say: await say('list_names', { count: countOf(lists.length, 'list'), items: listWords(lists.map((l) => { const n = listItems(l.id).length; return `${l.name} with ${n ? countOf(n, 'thing') : 'nothing'}` })) }) }
    }
    case 'list_undo': {
      const back = dry ? { id: 'shopping' } : unwipeList()
      return back && isList(back.id) ? { ...look, say: await say('list_undo', { list: listLabel(back.id) }) } : { ...look, expression: 'confused', chest: 'off', say: await say('list_undo_none') }
    }
    case 'list_unknown':
      return { ...look, expression: 'confused', chest: 'off', say: await say('list_unknown', { list: listLabel(match.text ?? ''), items: listWords(allLists().map((l) => l.name)) }) }
    case 'remember':
      return { ...look, say: (dry ? null : await savedLine(p, robotId, keepMemory(match.text ?? ''))) ?? await say('remember', { what: match.text }) }
    case 'games':
      return { ...look, say: await say('games') }
    case 'recall': {
      if (match.topic) {
        const some = allMemories().filter((m) => m.topic === match.topic).slice(-8)
        if (!some.length) return { ...look, expression: 'thinking', chest: 'off', say: await say('recall_topic_none') }
        return { ...look, say: await say('recall_topic', { items: some.map((m) => m.text.replace(/[.!?]+$/, '')).join('. ') }) }
      }
      const all = memories()
      if (!all.length) return { ...look, say: await say('recall_none') }
      return { ...look, say: await say('recall', { items: all.slice(-6).map((m) => m.text.replace(/[.!?]+$/, '')).join('. '), count: countOf(all.length, 'thing') }) }
    }
    case 'forget': {
      const all = memories()
      const words = (match.target ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 2)
      const hit = match.target === 'all' ? all : !match.target ? all.slice(-1) : all.filter((m) => words.some((w) => m.text.toLowerCase().includes(w)))
      if (!hit.length) return { ...look, expression: 'confused', chest: 'off', say: await say('forget_none') }
      if (!dry) forgetMemories(match.target === 'all' ? '' : match.target ?? '', match.target === 'all')
      return { ...look, say: await say('forget') }
    }

    // --- sound and light ---
    case 'volume_up':
    case 'volume_down': {
      const { voice } = settings
      const volume = Math.max(10, Math.min(100, voice.volume + (match.key === 'volume_up' ? 15 : -15)))
      if (!dry) updateSection('voice', { volume }, who)
      return { ...look, say: await say(match.key) }
    }
    case 'volume_set': {
      const volume = Math.max(0, Math.min(100, match.numbers![0]!))
      if (!dry) updateSection('voice', { volume }, who)
      return { ...look, say: await say('volume_set', { percent: percentWords(volume) }) }
    }
    case 'brighter':
    case 'dimmer': {
      const step = match.key === 'brighter' ? 1 : -1
      if (!dry) {
        updateSection('face', { brightness: Math.max(5, Math.min(100, settings.face.brightness + step * 20)) }, who)
        updateSection('chest', { brightness: Math.max(1, Math.min(100, settings.chest.brightness + step * 15)) }, who)
      }
      return { ...look, say: await say(match.key) }
    }
    case 'brightness_set': {
      const n = Math.max(5, Math.min(100, match.numbers![0]!))
      if (!dry) {
        updateSection('face', { brightness: n }, who)
        updateSection('chest', { brightness: Math.max(1, Math.round(n / 2)) }, who)
      }
      return { ...look, say: await say('brightness_set', { percent: percentWords(n) }) }
    }
    case 'mute':
      if (!dry) updateSection('sound', { muted: true }, who)
      return { ...look, say: await say('mute') }
    case 'unmute':
      if (!dry) updateSection('sound', { muted: false }, who)
      return { ...look, say: await say('unmute') }
    case 'mode_soft':
    case 'mode_visual':
    case 'mode_normal': {
      if (!dry) {
        if (match.key === 'mode_normal') {
          updateSection('sound', { muted: false }, who)
          if (robotId && focusFor(robotId)) await stopFocus(robotId)
        }
        await setSoundMode(who, match.key === 'mode_soft' ? 'soft' : match.key === 'mode_visual' ? 'visual' : 'normal')
      }
      return { ...look, say: await say(match.key) }
    }
    case 'mode_dnd': {
      if (!dry) await setSoundMode(who, 'dnd', match.seconds)
      return { ...look, say: match.seconds ? await say('mode_dnd_for', { duration: spokenDuration(match.seconds) }) : await say('mode_dnd') }
    }

    // --- focus ---
    case 'focus_start': {
      const seconds = match.seconds ?? settings.day.focusMinutes * 60
      const rounds = Math.max(1, Math.min(8, match.numbers?.[0] ?? (match.target === 'set' ? settings.day.focusRounds : 1)))
      if (!dry && robotId) await startFocus(robotId, seconds, rounds)
      return { ...look, say: rounds > 1 ? await say('focus_start_rounds', { duration: spokenDuration(seconds), count: numberWords(rounds) }) : await say('focus_start', { duration: spokenDuration(seconds) }) }
    }
    case 'focus_stop': {
      if (!robotId || !focusFor(robotId)) return { ...look, say: await say('focus_none') }
      if (!dry) await stopFocus(robotId)
      return { ...look, say: await say('focus_stop') }
    }
    case 'focus_pause': {
      const focus = robotId ? focusFor(robotId) : null
      if (!robotId || !focus) return { ...look, expression: 'confused', chest: 'off', say: await say('focus_none') }
      if (focus.pausedLeft !== undefined) return { ...look, say: await say('focus_paused_left', { left: spokenDuration(focusLeft(focus)) }) }
      if (!dry) await pauseFocus(robotId)
      return { ...look, say: await say('focus_pause', { left: spokenDuration(focusLeft(focus)) }) }
    }
    case 'focus_resume': {
      const focus = robotId ? focusFor(robotId) : null
      if (!robotId || !focus) return { ...look, expression: 'confused', chest: 'off', say: await say('focus_none') }
      if (focus.pausedLeft !== undefined && !dry) await resumeFocus(robotId)
      return { ...look, say: await say(focus.phase === 'break' ? 'break_left' : 'focus_resume', { left: spokenDuration(focusLeft(focus)) }) }
    }
    case 'focus_skip': {
      const focus = robotId ? focusFor(robotId) : null
      if (!robotId || !focus) return { ...look, expression: 'confused', chest: 'off', say: await say('focus_none') }
      if (focus.phase !== 'break') return { ...look, expression: 'confused', chest: 'off', say: await say('focus_no_break') }
      const more = (focus.round ?? 1) < (focus.rounds ?? 1)
      if (!dry) await skipBreak(robotId)
      return more ? { ...look, say: await say('focus_skip', { count: numberWords((focus.round ?? 1) + 1), total: numberWords(focus.rounds ?? 1) }) } : { ...look, expression: 'happy', chest: 'check', say: await say('focus_skip_end') }
    }
    case 'focus_status': {
      if (!dry) showTicker(robotId, 'focus')
      const focus = robotId ? focusFor(robotId) : null
      if (!focus) return { ...look, chest: 'off', say: await say('focus_none') }
      const left = spokenDuration(focusLeft(focus))
      if (focus.pausedLeft !== undefined) return { ...look, say: await say('focus_paused_left', { left }) }
      if (focus.phase === 'break') return { ...look, chest: 'cup', say: await say('break_left', { left }) }
      return { ...look, say: (focus.rounds ?? 1) > 1 ? await say('focus_round_left', { count: numberWords(focus.round ?? 1), total: numberWords(focus.rounds ?? 1), left }) : await say('focus_left', { left }) }
    }

    // --- the robot ---
    case 'sleep': {
      let text = await say('sleep')
      if (briefingFor(settings.day, wallNow().getDay()).includes('calendar')) {
        const first = eventsOn((await upcomingEvents().catch(() => ({ events: [] }))).events, 1).find((e) => !e.allDay)
        if (first) text += ` Tomorrow starts with ${first.title} at ${spokenTime(toWallClock(new Date(first.start)))}.`
      }
      // The rest of the good-night routine: the alarm that is set, and tomorrow's weather in a few words.
      if (/night|bed/i.test(heard)) {
        const alarm = pendingReminders({ robotId, kind: 'alarm' }).find((a) => Date.parse(a.dueAt) - Date.now() < 18 * 3600_000)
        text += alarm ? ` Your alarm is set for ${spokenTime(toWallClock(new Date(alarm.dueAt)))}.` : ''
        const tomorrow = settings.weather.enabled ? await getWeather().then((w) => w?.days[1]).catch(() => null) : null
        if (tomorrow) text += ` Tomorrow: ${tomorrow.text.toLowerCase()}, up to ${numberWords(tomorrow.max)} degrees.`
      }
      return { ...look, say: text, after: 'sleep' }
    }
    case 'repeat':
      return { ...look, say: vars.last ? await say('repeat') : await say('repeat_none') }
    case 'help':
      return { ...look, say: await say('help', { commands: 'Ask me the time or the weather, set a timer or a reminder, ask what\'s on today, add things to the shopping list, play a game, or tell me to be quiet. You can ask for two things at once, and say "cancel that" if I get it wrong.' }) }
    case 'switch': {
      const all = await listPersonalities()
      let next: Personality | undefined
      if (match.target === 'next') {
        const i = all.findIndex((x) => x.id === p.id)
        next = all[(i + 1) % all.length]
      } else {
        next = all.find((x) => samePersonality(x.name, match.target ?? '') || x.id === match.target)
      }
      if (!next) return { ...look, expression: 'thinking', gesture: 'none', say: await say('switch_unknown', { personas: listWords(all.map((x) => x.name), 'or') }) }
      if (!dry) {
        updateSection('ai', { personality: next.id }, who)
      }
      const bye = await say('switch', { persona: next.name })
      const hello = await line(next, 'hello', baseVars(next, robotId, who))
      return { ...look, say: `${bye} ${hello}`.trim(), personality: next.id }
    }

    // --- feelings ---
    case 'insult':
      if (robotId && !dry) setFeeling(robotId, 'sulky')
      return { ...look, say: await say('insult') }
    case 'sorry': {
      const was = robotId ? feelingOf(robotId) : null
      if (robotId && !dry) setFeeling(robotId, null)
      return { ...look, expression: was === 'sulky' ? 'happy' : look.expression, say: await say('forgive') }
    }
    case 'talk_start':
      return { ...look, say: await say('talk_start') }
    case 'praise':
    case 'love':
    case 'thanks':
      if (robotId && !dry && match.key !== 'thanks') setFeeling(robotId, 'chuffed')
      return { ...look, say: await say(match.key) }
    case 'goodbye':
      return { ...look, say: await say('goodbye'), after: 'clock' }

    // --- showing off ---
    case 'look_own': {
      // Somebody may have called a saved look "Normal": then that is the one they mean.
      const saved = match.target && !dry ? findLook(listLooks(), match.target) : null
      if (saved) wearLook(saved as Look, who)
      if (!dry) updateSection('face', { followsDay: false }, who)
      return { ...look, say: await say('look_own') }
    }
    case 'look_wear': {
      const looks = dry ? [{ name: 'Evening' }, { name: 'Work' }] : listLooks()
      if (!looks.length) return { ...look, expression: 'confused', chest: 'off', say: await say('look_none') }
      const found = match.target ? findLook(looks, match.target) : dry ? looks[0]! : nextLook(who)
      if (!found) return { ...look, expression: 'confused', chest: 'off', say: await say('look_unknown', { items: listWords(looks.map((l) => l.name)) }) }
      if (!dry) wearLook(found as Look, who)
      return { ...look, say: await say('look_on', { what: found.name }) }
    }
    case 'picture_show': {
      const robot = robotId ? safeRobot(robotId) : null
      const all = dry ? [] : listPictures()
      const found = dry ? null : findPicture(match.target ?? '')
      if (!dry && !found) return { ...look, expression: 'confused', chest: 'off', say: all.length ? await say('picture_unknown', { items: listWords(all.slice(0, 5).map((x) => x.name)) }) : await say('picture_none') }
      if (!dry && !hasPanels(robot)) return { ...look, expression: 'sad', chest: 'off', say: 'I need an update before I can show pictures.' }
      return { ...look, say: await say('picture_show'), then: found ? [[0, { type: 'picture', on: true, picture: found.id, name: found.name, ...(match.text === 'keep' ? {} : { seconds: 30 }) }]] : undefined }
    }
    case 'picture_hide':
      return { ...look, say: await say('picture_hide'), then: !dry && robotId && hasPanels(safeRobot(robotId)) ? [[0, { type: 'picture', on: false }]] : undefined }
    case 'show_face': {
      if (match.target === 'all') {
        // One face every heartbeat or so, so none is skipped.
        const faces = [...expressions.filter((e) => e.key !== 'neutral').map((e) => e.key), 'happy'] as ExpressionKey[]
        return { ...look, expression: 'excited', say: await say('face_parade'), then: faces.map((name, i): Later => [i * 2.2, { type: 'expression', name, seconds: 3 }]) }
      }
      const said = match.target ?? ''
      const named = faceNames[said] ?? expressions.find((e) => e.key === said || e.label.toLowerCase() === said)?.key
      const funny = ['wink', 'dizzy', 'confused', 'surprised', 'excited', 'shy', 'bored', 'scared', 'angry', 'love']
      const key = (named ?? pick(funny)) as ExpressionKey
      const label = expressions.find((e) => e.key === key)?.label.toLowerCase() ?? key
      return { ...look, expression: key, chest: key === 'love' ? 'love' : key === 'sad' ? 'sad' : look.chest, say: await say('face_show', { face: label }), then: [[0, { type: 'expression', name: key, seconds: 6 }]] }
    }
    case 'show_chest': {
      const robot = robotId ? safeRobot(robotId) : null
      const all = allChestAnimations(settings.chest.custom).filter((a) => !['off', 'startup'].includes(a.key))
      if (match.target === 'all') {
        const tour = ['heartbeat', 'happy', 'love', 'sparkle', 'music', 'sun', 'rain', 'storm', 'snow', 'timer', 'calendar', 'cup', 'cake', 'check', 'star', 'rocket', 'flower'].filter((k) => all.some((a) => a.key === k))
        const mine = all.filter((a) => a.key.startsWith('custom')).map((a) => a.key)
        return { ...look, say: await say('chest_tour'), then: [...tour, ...mine].slice(0, 18).map((name, i): Later => [i * 2.6, robot ? drawing(robot, name, 3.5) : { type: 'chest', name, seconds: 3.5 } as Command]) }
      }
      const said = (match.target ?? '').replace(/s$/, '')
      const words: Record<string, string> = { heart: 'heartbeat', smile: 'happy', smiley: 'happy', 'smiley face': 'happy', sparkle: 'sparkle', note: 'music', song: 'music', tick: 'check', 'check mark': 'check', moon: 'night', 'the moon': 'night', lightning: 'storm', thunder: 'storm', clock: 'timer', hourglass: 'timer', bell: 'alarm', coffee: 'cup', tea: 'cup', 'cup of tea': 'cup', water: 'drop', 'water drop': 'drop', raindrop: 'drop', target: 'focus', radar: 'scan', 'sad face': 'sad', cloud: 'cloud', 'the weather': 'weather', 'wi-fi': 'wifi', 'wi fi': 'wifi', birthday: 'cake', 'birthday cake': 'cake', 'christmas tree': 'tree', present: 'gift', 'jack o lantern': 'pumpkin', firework: 'firework', rose: 'flower', brolly: 'umbrella', spaceship: 'rocket' }
      const hit = all.find((a) => a.key === said || a.label.toLowerCase() === said || a.label.toLowerCase() === match.target) ?? all.find((a) => a.key === words[said] || a.key === words[match.target ?? '']) ?? all.find((a) => a.label.toLowerCase().includes(said) && said.length >= 3)
      if (!hit) return { ...look, expression: 'confused', chest: 'off', say: await say('chest_unknown') }
      return { ...look, chest: hit.key, say: await say('chest_show', { what: hit.label.toLowerCase() }), then: [[0, robot ? drawing(robot, hit.key, 12) : { type: 'chest', name: hit.key, seconds: 12 } as Command]] }
    }
    case 'count': {
      const n = match.numbers?.[0] ?? 10
      const down = match.target === 'down'
      const list = Array.from({ length: n + (down ? 1 : 0) }, (_, i) => (down ? n - i : i + 1))
      const then: Later[] = [[0, { type: 'matrix', frames: framesToHex(list.map((v) => numberFrame(v))), ms: 1000, loops: 1, label: down ? `Counting down from ${n}` : `Counting to ${n}` }]]
      if (ticks) then.push([0, { type: 'ticker', on: true, kind: 'count', label: '', total: list.length, from: list[0], down }])
      then.push([list.length + 0.5, { type: 'expression', name: 'excited', seconds: 4 }], [list.length + 0.5, { type: 'chest', name: 'sparkle', seconds: 4 } as Command])
      return { ...look, say: await say('count', { what: down ? `down from ${numberWords(n)}` : `to ${numberWords(n)}` }), then }
    }
    case 'breathe':
      return { ...look, say: await say('breathe'), then: [[0, { type: 'matrix', frames: framesToHex(breathFrames()), ms: 500, loops: 7, label: 'Breathing' }], ticks ? [0, { type: 'ticker', on: true, kind: 'breathe', label: '', total: 56 }] : [0, { type: 'expression', name: 'sleepy', seconds: 56 }], [57, { type: 'expression', name: 'happy', seconds: 4 }], [57, { type: 'chest', name: 'check', seconds: 4 } as Command]] }

    // --- stopwatch, dates, sums ---
    case 'stopwatch_start':
      if (!dry) kvSet(stopwatchKey(robotId), Date.now())
      return { ...look, say: await say('stopwatch_start') }
    case 'stopwatch_stop': {
      const since = kvGet<number | null>(stopwatchKey(robotId), null)
      if (!since) return { ...look, expression: 'confused', chest: 'off', say: await say('stopwatch_none') }
      const checking = /^(how|what|check|read)/i.test(heard.trim().replace(/^(hey|ok|okay|please)\s+/i, ''))
      if (!checking && !dry) kvSet(stopwatchKey(robotId), null)
      if (checking && !dry) showTicker(robotId, 'stopwatch')
      const seconds = Math.max(1, Math.round((Date.now() - since) / 1000))
      return { ...look, chest: checking ? 'timer' : look.chest, card: !checking && settings.face.ticker !== 'off' ? makeCard('STOPWATCH', tickerTime(seconds), 8) ?? undefined : undefined, say: await say(checking ? 'stopwatch_check' : 'stopwatch_stop', { duration: spokenDuration(seconds) }) }
    }
    // --- handy answers ---
    case 'convert': {
      const c = JSON.parse(match.text ?? '{}') as { value: number; from: string; result: number; to: string }
      const whole = Number.isInteger(c.result) && c.result >= 0 && c.result <= 99
      return { ...look, chest: whole ? 'off' : look.chest, card: figure(c.result), say: await say('convert', { what: `${sayNumber(c.value) ?? c.value} ${c.from}`, answer: `${sayNumber(c.result) ?? c.result} ${c.to}` }), then: whole ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(c.result)]), ms: 1000, loops: 0, seconds: 8, label: `${c.result} ${c.to}`.slice(0, 60) }]] : undefined }
    }
    case 'time_in': {
      const place = (match.target ?? '').replace(/^the /, 'the ')
      const there = zonedDate(cityZones[place])
      const here = wallNow()
      const days = Math.round((new Date(there.getFullYear(), there.getMonth(), there.getDate()).getTime() - new Date(here.getFullYear(), here.getMonth(), here.getDate()).getTime()) / 86_400_000)
      return { ...look, card: draw(sketches.clock(there.getHours() * 60 + there.getMinutes(), place, figures(there))), say: await say('time_in', { what: place.replace(/(^|[ -])(?!the )\w/g, (c) => c.toUpperCase()).replace(/^La$/, 'Los Angeles').replace(/^The Uk$/i, 'the UK'), time: spokenTime(there), day: days > 0 ? ', tomorrow' : days < 0 ? ', yesterday' : '' }) }
    }
    case 'moon': {
      const moon = moonOn()
      const until = (d: number) => (d < 0.8 ? 'tonight' : d < 1.5 ? 'tomorrow' : `in ${countOf(Math.round(d), 'day')}`)
      const summary = match.target === 'new' ? `The next new moon is ${until(moon.daysToNew)}.` : moon.phase === 'full' ? 'Have a look outside.' : `The next full moon is ${until(moon.daysToFull)}.`
      const robot = robotId ? safeRobot(robotId) : null
      const south = (settings.weather.latitude ?? 0) < 0
      return { ...look, card: draw(sketches.moon(moon.turn, moon.lit, south)), say: await say('moon', { what: moon.phase, count: String(moon.lit), summary }), then: robot && modernFirmware(robot) ? [[0, { type: 'matrix', frames: framesToHex([moonFrame(new Date(), south)]), ms: 1000, loops: 0, seconds: 10, label: `The moon: ${moon.phase}` }]] : undefined }
    }
    case 'umbrella': {
      const report = settings.weather.enabled ? await getWeather().catch(() => null) : null
      if (!report) return { ...look, expression: 'confused', chest: 'off', say: await say('weather_off') }
      const tomorrow = match.text === 'tomorrow'
      const day = report.days[tomorrow ? 1 : 0] ?? report.days[0]!
      const cold = report.units === 'imperial' ? 54 : 12
      const cool = report.units === 'imperial' ? 64 : 18
      const hot = report.units === 'imperial' ? 82 : 28
      const rain = tomorrow ? day.rainChance : Math.max(day.rainChance, ...report.hours.slice(0, 8).map((h) => h.rainChance))
      const when = tomorrow ? 'tomorrow' : 'today'
      const wet = rain >= 60 ? `Yes, take an umbrella: ${rain} percent chance of rain ${when}.` : rain >= 30 ? `Maybe a small umbrella: ${rain} percent chance of rain ${when}.` : `No umbrella needed ${when}: only ${rain} percent chance of rain.`
      const warm = day.max < cold ? `It only gets to ${numberWords(day.max)} degrees, so a warm coat.` : day.max < cool ? `It gets to ${numberWords(day.max)}, so take a jersey or a jacket.` : day.max >= hot ? `It gets to ${numberWords(day.max)}: shorts, a hat and sunscreen.` : `It gets to ${numberWords(day.max)}, so a t-shirt will do${day.min < cold ? ', with something warm for the morning' : ''}.`
      const rainy = /umbrella|raincoat|rain jacket/.test(match.target ?? '')
      const sunny = /sunscreen|sunblock|hat|shorts/.test(match.target ?? '')
      const summary = rainy ? wet : sunny ? (day.max >= hot || (day.icon === 'sun' && day.max >= cool + 4) ? `Yes: it gets to ${numberWords(day.max)} ${when}. ${rain >= 40 ? 'Rain is possible too.' : ''}`.trim() : `Not really: it only gets to ${numberWords(day.max)} ${when}.`) : `${warm} ${rain >= 30 ? wet.replace(/^Yes, t/, 'T').replace(/^Maybe a/, 'Maybe take a') : ''}`.trim()
      return { ...look, chest: rain >= 30 ? 'rain' : day.max >= hot ? 'sun' : 'weather', say: await say('wear', { summary }) }
    }
    case 'spell': {
      const word = (match.text ?? '').trim()
      const robot = robotId ? safeRobot(robotId) : null
      return { ...look, say: await say('spell', { what: word.replace(/^./, (c) => c.toUpperCase()), answer: word.toUpperCase().replace(/[^A-Z' -]/g, '').split('').map((c) => (c === ' ' ? 'space' : c === '-' ? 'dash' : c === '\'' ? 'apostrophe' : c)).join(', ') }), then: robot && modernFirmware(robot) ? [[0, { type: 'matrix', frames: framesToHex(marqueeFrames(word.toUpperCase()).slice(0, 400)), ms: 110, loops: 2, label: `Spelling: ${word}`.slice(0, 60) }]] : undefined }
    }
    case 'choose':
      return { ...look, say: await say('choose', { what: pick((match.text ?? '').split('|')) }) }

    // --- games and stories ---
    case 'guess_start':
      if (!dry) startGuess(robotId)
      return { ...look, say: await say('guess_start') }
    case 'quiz_start':
    case 'quiz_topics':
    case 'quiz_score':
    case 'twenty_guess':
    case 'twenty_think':
    case 'story':
    case 'story_list':
    case 'story_continue':
    case 'stretch': {
      // "Carry on" with no story waiting, and a focus session on hold: that is what was meant.
      if (match.key === 'story_continue' && robotId && !pausedShow(robotId) && focusFor(robotId)?.pausedLeft !== undefined) return runCommand({ key: 'focus_resume' }, heard, ctx)
      const r = await runPlay(match, { robotId, p, dry, heard: ctx.heard ?? heard, say, draw })
      return r ?? { ...look, say: await say('didnt_catch') }
    }
    case 'riddle': {
      const r = riddles[dry ? 0 : startRiddle(robotId).index]!
      return { ...look, say: await say('riddle_ask', { what: r.ask }) }
    }
    case 'game_answer': {
      const g = activeGame(robotId)
      if (!g) return { ...look, say: await say('didnt_catch') }
      const arrow = (up: boolean): Later => [0, { type: 'matrix', frames: up ? '183c7e1818181818' : '18181818187e3c18', ms: 1000, loops: 0, seconds: 6, label: up ? 'Higher' : 'Lower' }]
      if (g.kind === 'guess') {
        const n = match.numbers![0]!
        g.tries += 1
        g.at = Date.now()
        if (n === g.answer) {
          endGame(robotId)
          return { ...look, expression: 'excited', chest: 'sparkle', gesture: 'cheer', card: draw(sketches.guess(n, 0)), say: await say('guess_right', { count: numberWords(n), tries: countOf(g.tries, 'guess').replace('guesss', 'guesses') }) }
        }
        return { ...look, expression: 'wink', chest: 'off', card: draw(sketches.guess(n, n < g.answer ? 1 : -1)), say: await say(n < g.answer ? 'guess_higher' : 'guess_lower', { count: numberWords(n) }), then: [arrow(n < g.answer)] }
      }
      if (g.kind !== 'riddle') {
        // The quiz and twenty questions keep their own rules.
        const r = await runPlay(match, { robotId, p, dry, heard: ctx.heard ?? heard, say, draw })
        return r ?? { ...look, say: await say('didnt_catch') }
      }
      const r = riddles[g.index]!
      if (match.target === 'give_up' || g.tries >= 2) {
        endGame(robotId)
        const right = match.target !== 'give_up' && riddleRight(g.index, match.text ?? '')
        return right ? { ...look, expression: 'excited', chest: 'check', say: await say('riddle_right', { answer: r.answer }) } : { ...look, expression: 'wink', chest: 'sparkle', say: await say('riddle_answer', { answer: r.answer }) }
      }
      if (riddleRight(g.index, match.text ?? '')) {
        endGame(robotId)
        return { ...look, expression: 'excited', chest: 'check', gesture: 'cheer', say: await say('riddle_right', { answer: r.answer }) }
      }
      g.tries += 1
      g.at = Date.now()
      return { ...look, expression: 'wink', chest: 'thinking', say: await say('riddle_wrong') }
    }
    // --- birthdays, water, a pinned countdown ---
    case 'birthday_add': {
      if (!match.when) return { ...look, expression: 'confused', chest: 'off', say: await say('birthday_bad') }
      const name = /^my /i.test(match.text ?? '') ? match.text! : (match.text ?? '').replace(/(^|[ -])\w/g, (c) => c.toUpperCase())
      const at = match.when.at
      // One fact in its memory: from there it is listed, looked up and brought up when the day comes.
      if (!dry) keepMemory(birthdayFact(name, at.getMonth() + 1, at.getDate()), 'told')
      return { ...look, say: await say('birthday_add', { what: name.replace(/^my /i, 'your '), day: `the ${ordinal(at.getDate())} of ${monthName(at.getMonth())}` }) }
    }
    case 'habit_new': {
      const habit = parseHabit(match.text ?? '', wallNow())
      if (!habit) return { ...look, expression: 'confused', chest: 'off', say: await say('habit_what') }
      const [h, m] = habit.at.split(':').map(Number)
      const at = new Date(2027, 0, 1, h, m)
      if (!dry && !addHabit(habit)) return { ...look, expression: 'confused', chest: 'off', say: await say('habit_full') }
      const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      const days = habit.days.length === 1 ? `every ${names[habit.days[0]!]}` : daysLabel(habit.days).replace('weekdays', 'every weekday').replace('weekends', 'at weekends')
      return { ...look, say: await say('habit_new', { what: habit.text, when: `${days} at ${spokenTime(at)}` }) }
    }
    case 'habit_done': {
      const habit = allHabits().find((h) => h.id === match.target)
      if (!habit) return { ...look, expression: 'confused', chest: 'off', say: await say('habit_unknown') }
      const yes = match.result !== 0
      const kept = dry ? habit : answerHabit(habit.id, yes, match.text) ?? habit
      if (!dry) doneAsking(robotId)
      if (!yes) return { ...look, chest: 'heartbeat', say: await say('habit_no') }
      const { streak, party } = afterYes(kept)
      if (party) return { ...look, expression: 'excited', chest: 'firework', gesture: 'cheer', say: await say('habit_party', { count: streakWords(streak) }) }
      return { ...look, say: await say(streak > 1 ? 'habit_yes' : 'habit_first', { count: streakWords(streak) }) }
    }
    case 'habit_list': {
      const habits = allHabits().filter((h) => !h.paused)
      if (!habits.length) return { ...look, chest: 'off', say: await say('habit_none') }
      const open = habitsLeft()
      const bits = habits.slice(0, 6).map((h) => `${h.text.replace(/^./, (c) => c.toUpperCase())}: ${afterYes(h).streak ? `${streakWords(afterYes(h).streak)} in a row` : 'no streak yet'}.`)
      if (open.length) bits.push(`Still open today: ${listWords(open.slice(0, 6).map((h) => h.text))}.`)
      return { ...look, say: await say('habit_list', { items: bits.join(' ') }) }
    }
    case 'habit_stop': {
      const habit = habitIn(match.text ?? '', allHabits())
      if (!habit) return { ...look, expression: 'confused', chest: 'off', say: await say('habit_unknown') }
      if (!dry) removeHabit(habit.id)
      return { ...look, say: await say('habit_stop') }
    }
    case 'headlines': {
      if (!settings.day.newsFeeds.length) return { ...look, expression: 'confused', chest: 'off', say: await say('headlines_none') }
      const items = dry ? '' : await headlineWords(5)
      return items ? { ...look, say: await say('headlines', { items }) } : { ...look, expression: 'confused', chest: 'off', say: await say('headlines_failed') }
    }
    case 'water_add': {
      const key = `water:${todayKey()}`
      const add = match.numbers?.[0] ?? 1
      const count = kvGet<number>(key, 0) + (dry ? 0 : add)
      if (!dry && add) kvSet(key, count)
      const glasses = countOf(count, 'glass').replace('glasss', 'glasses')
      return { ...look, chest: 'drop', card: draw(sketches.water(count, count - add)), say: await say(!add ? 'water_count' : count === 8 ? 'water_goal' : 'water_add', { count: glasses }), then: count <= 99 ? [[1.5, { type: 'matrix', frames: framesToHex([numberFrame(count)]), ms: 1000, loops: 0, seconds: 6, label: `${count} glasses of water` }]] : undefined }
    }
    case 'countdown_pin': {
      if (match.target === 'off') {
        if (!dry) kvSet('countdown', null)
        return { ...look, chest: 'off', say: await say('countdown_off') }
      }
      let at = match.when?.at ?? null
      const raw = (match.text ?? '').trim()
      if (!at && !guests?.hide.memory) at = findDated(raw)?.next ?? null
      if (!at && raw === 'my birthday' && settings.quirks.ownerBirthday) {
        const [mo, d] = settings.quirks.ownerBirthday.split('-').map(Number)
        at = nextDate(mo!, d!, wallNow())
      }
      // In a shared room "my birthday" is still the owner's, the only one it knows. It says whose it is.
      const what = (at && !knowsWho(who, settings) ? raw.replace(/^my /, `${vars.owner}'s `) : raw.replace(/^my /, 'your ')).replace(/^./, (c) => c.toUpperCase())
      if (!at) return { ...look, expression: 'confused', chest: 'off', say: await say('days_until_unknown', { what: raw.replace(/^my /, 'your ') }) }
      const days = daysUntil(at)
      if (!dry) kvSet('countdown', { label: what, date: `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}` })
      return { ...look, card: draw(sketches.days(days, what)), say: await say('countdown_pin', { what, count: countOf(days, 'day') }), then: days <= 99 ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(days)]), ms: 1000, loops: 0, seconds: 8, label: `${days} days to ${what}`.slice(0, 60) }]] : undefined }
    }

    // --- music ---
    case 'music_play': {
      if (dry || !robotId) return { ...look, say: await say('music_play', { what: match.text || 'your liked songs', where: 'the kitchen speaker' }) }
      try {
        const { result: p, commands } = await holdingCommands(() => playMusic(robotId, match.text ?? ''))
        const said = await say(p.where === 'me' ? 'music_play_here' : 'music_play', { what: p.title, where: p.where })
        if (match.seconds) stopMusicIn(robotId, match.seconds)
        return { ...look, gesture: 'dance', say: match.seconds ? `${said} ${await say('music_timer', { duration: spokenDuration(match.seconds) })}` : said, then: commands.map((c) => [0.3, c]) }
      } catch (error) {
        if (!(error instanceof MusicError)) console.error('[music]', error)
        return { ...look, expression: 'confused', chest: 'off', gesture: 'none', say: await say('music_error', { reason: error instanceof MusicError ? error.message : 'Something went wrong with the music.' }) }
      }
    }
    case 'noise_play': {
      const noise = noises.find((n) => n.key === match.target) ?? noises[0]
      const timed = match.seconds ? ` ${await say('music_timer', { duration: spokenDuration(match.seconds) })}` : ''
      const said = `${await say('noise_play', { what: noise.title })}${timed}`
      if (dry || !robotId) return { ...look, say: said }
      try {
        const { commands } = await holdingCommands(async () => playNoise(robotId, noise.key, match.seconds))
        return { ...look, chest: noise.key === 'rain' ? 'rain' : look.chest, say: said, then: commands.map((c) => [0.3, c]) }
      } catch (error) {
        return { ...look, expression: 'confused', chest: 'off', say: await say('music_error', { reason: error instanceof MusicError ? error.message : 'Something went wrong with the sound.' }) }
      }
    }
    case 'music_timer': {
      if (dry || !robotId) return { ...look, say: await say(match.target === 'left' ? 'music_timer_left' : match.target === 'off' ? 'music_timer_off' : 'music_timer', { duration: spokenDuration(match.seconds ?? 1800), left: 'twenty minutes' }) }
      const left = musicStopsIn(robotId)
      if (match.target === 'left' && left !== null) showTicker(robotId, 'music')
      if (match.target === 'left') return left === null ? { ...look, say: await say(await whatsPlaying(robotId).catch(() => null) ? 'music_timer_none' : 'music_none') } : { ...look, say: await say('music_timer_left', { left: spokenDuration(left < 90 ? left : Math.round(left / 60) * 60) }) }
      if (match.target === 'off') {
        stopMusicIn(robotId, null)
        return { ...look, say: await say(left === null ? 'music_timer_none' : 'music_timer_off') }
      }
      if (!nowPlaying(robotId) && !safeRobot(robotId)?.state.music && !(await whatsPlaying(robotId).catch(() => null))) return { ...look, chest: 'off', say: await say('music_none') }
      stopMusicIn(robotId, match.seconds ?? 1800)
      return { ...look, say: await say('music_timer', { duration: spokenDuration(match.seconds ?? 1800) }) }
    }
    case 'music_stop':
      return (dry || !robotId || (await stopMusic(robotId).catch(() => false))) ? { ...look, say: await say('music_stop') } : { ...look, chest: 'off', say: await say('music_none') }
    case 'music_resume':
    case 'music_next': {
      if (dry || !robotId) return { ...look, say: await say(match.key, { what: 'Sultans of Swing by Dire Straits' }) }
      try {
        const { result: p, commands } = await holdingCommands(() => (match.key === 'music_resume' ? resumeMusic(robotId) : skipMusic(robotId, match.target === 'back')))
        return p ? { ...look, say: await say(match.key, { what: p.title }), then: commands.map((c) => [0.3, c]) } : { ...look, chest: 'off', say: await say('music_none') }
      } catch (error) {
        return { ...look, expression: 'confused', chest: 'off', say: await say('music_error', { reason: error instanceof MusicError ? error.message : 'Something went wrong with the music.' }) }
      }
    }
    case 'music_what': {
      const p = dry || !robotId ? { title: 'Sultans of Swing by Dire Straits' } : await whatsPlaying(robotId).catch(() => null)
      if (!p) return { ...look, chest: 'off', say: await say('music_none') }
      const robot = robotId ? safeRobot(robotId) : null
      if (hasPanels(robot) && 'song' in p && p.song) return { ...look, say: await say('music_what', { what: p.title }), then: [[0, songCommand(p.song, settingsFor(robotId!).face.nowPlaying === 'while' ? 'while' : 'moment', { own: p.source !== 'spotify' })]] }
      return { ...look, say: await say('music_what', { what: p.title }), then: robot && modernFirmware(robot) ? [[0, { type: 'matrix', frames: framesToHex(marqueeFrames(p.title).slice(0, 400)), ms: 75, loops: 1, label: `Now playing: ${p.title}`.slice(0, 60) }]] : undefined }
    }
    case 'music_volume': {
      const step = match.target === 'up' ? 15 : -15
      const to = dry ? 60 : await spotifyVolume(step, robotId).catch(() => null)
      if (to !== null) return { ...look, say: await say('music_volume', { count: String(to) }) }
      if (robotId && nowPlaying(robotId)) {
        const volume = Math.max(10, Math.min(100, settings.voice.volume + step))
        updateSection('voice', { volume }, who)
        return { ...look, say: await say('music_volume', { count: String(volume) }) }
      }
      return { ...look, chest: 'off', say: await say('music_none') }
    }
    case 'stop':
      // "Stop" also stops the music, when there is some.
      if (!dry && robotId && (nowPlaying(robotId) || safeRobot(robotId)?.state.music) && (await stopMusic(robotId).catch(() => false))) return { ...look, say: await say('music_stop') }
      return { ...look, say: await say('stop') }
    case 'sun': {
      const { latitude, longitude } = settings.weather
      if (latitude === null || longitude === null) return { ...look, expression: 'confused', chest: 'off', say: await say('sun_unknown') }
      const tomorrow = match.text === 'tomorrow'
      const sun = sunTimes(latitude, longitude, new Date(Date.now() + (tomorrow ? 86_400_000 : 0)))
      if (!sun.sunrise || !sun.sunset) return { ...look, expression: 'surprised', chest: 'night', say: await say('sun_none') }
      const wall = (d: Date) => spokenTime(zonedDate(timeZone(), d))
      const day = tomorrow ? 'tomorrow' : 'today'
      const minute = (d: Date) => d.getHours() * 60 + d.getMinutes()
      const [rises, sets] = [zonedDate(timeZone(), sun.sunrise), zonedDate(timeZone(), sun.sunset)]
      const path = (at: Date, label: string, line: string) => draw(sketches.sun(minute(at), minute(rises), minute(sets), label, line))
      if (match.target === 'day') return { ...look, chest: 'sun', card: path(wallNow(), 'Daylight', `${Math.floor(sun.daylightMinutes / 60)}H ${Math.round(sun.daylightMinutes) % 60}M`), say: await say('daylight', { duration: spokenDuration(sun.daylightMinutes * 60), time: wall(sun.sunrise), until: wall(sun.sunset) }) }
      if (match.target === 'rise') return { ...look, chest: 'sun', card: path(rises, 'Sunrise', figures(rises)), say: await say('sunrise', { time: wall(sun.sunrise), day }) }
      return { ...look, chest: 'night', card: path(sets, 'Sunset', figures(sets)), say: await say('sunset', { time: wall(sun.sunset), day }) }
    }
    case 'days_until': {
      // Said back with its capitals: "Friday", "the third of March", "Christmas".
      const proper = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|christmas|xmas|halloween|valentine'?s?|boxing|new year'?s?|april)\b/g
      const raw = match.text ?? 'then'
      const what = raw.replace(proper, (w) => w[0]!.toUpperCase() + w.slice(1)).replace(/^(\d{1,2}(?:st|nd|rd|th)? )/, 'the $1')
      let at = match.when?.at
      const birthday = settings.quirks.ownerBirthday
      if (/^my birthday$/.test(raw) && /^\d\d-\d\d$/.test(birthday)) at = nextDate(Number(birthday.slice(0, 2)), Number(birthday.slice(3, 5)), wallNow())
      if (/^your birthday$/.test(raw) && robotId) {
        const born = toWallClock(new Date(getRobot(robotId).firstSeen))
        at = nextDate(born.getMonth() + 1, born.getDate(), wallNow())
      }
      // A date in its memory: "my aunt's birthday", "the school play".
      if (!at && !guests?.hide.memory) at = findDated(raw)?.next
      if (!at) return { ...look, expression: 'confused', chest: 'off', say: await say(raw === 'my birthday' ? 'birthday_unknown' : 'days_until_unknown', { what: what.replace(/^my /, 'your ') }) }
      const today = wallNow()
      const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400_000)
      if (days <= 0) return { ...look, expression: 'excited', chest: 'sparkle', say: await say('days_until_today') }
      const count = days === 1 ? 'one day' : days % 7 === 0 && days >= 14 ? `${numberWords(days / 7)} weeks` : `${numberWords(days)} days`
      const then: Later[] = days <= 99 ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(days)]), ms: 1000, loops: 0, seconds: 6, label: `${days} days` }]] : []
      // In a shared room "my aunt" is still the owner's, the only one it knows. It says whose she is.
      const whose = what.replace(/^my /, knowsWho(who, settings) ? 'your ' : `${vars.owner}'s `)
      // "When is Sam's birthday?" wants the date, not only how long it is.
      if (match.target === 'date') return { ...look, chest: 'cake', card: draw(sketches.days(days, raw)), say: await say('date_known', { what: /^your birthday$/.test(raw) && robotId ? 'My birthday' : whose.replace(/^./, (c) => c.toUpperCase()), day: spokenDay(at.getMonth() + 1, at.getDate()), count }), then }
      return { ...look, expression: days <= 7 ? 'excited' : look.expression, card: draw(sketches.days(days, raw)), say: await say('days_until', { count, what: /^your birthday$/.test(raw) && robotId ? 'my birthday' : whose }), then }
    }
    case 'dates_in': {
      const items = await datesFor(match.dates!, robotId, guests?.hide)
      if (!items) return { ...look, expression: 'thinking', chest: 'calendar', say: await say('dates_none') }
      return { ...look, say: await say('dates_in', { items }) }
    }
    case 'sum': {
      const answer = sayNumber(match.result ?? NaN)
      if (!answer) return { ...look, expression: 'dizzy', chest: 'warning', say: await say('sum_unknown') }
      const n = match.result!
      const then: Later[] = Number.isInteger(n) && n >= 0 && n <= 99 ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(n)]), ms: 1000, loops: 0, seconds: 6, label: `= ${n}` }]] : []
      return { ...look, expression: 'happy', card: figure(n), say: await say('sum', { answer }), then }
    }
    case 'day_summary': {
      const t = wallNow()
      const midnight = new Date(Date.now() - (t.getHours() * 3600 + t.getMinutes() * 60 + t.getSeconds()) * 1000).toISOString()
      const fired = useDb().prepare('SELECT kind, COUNT(*) AS n FROM reminders WHERE fired_at >= ? GROUP BY kind').all(midnight) as { kind: string; n: number }[]
      const count = (kind: string) => fired.find((f) => f.kind === kind)?.n ?? 0
      const parts: string[] = []
      if (count('reminder')) parts.push(countOf(count('reminder'), 'reminder'))
      if (count('timer')) parts.push(countOf(count('timer'), 'timer'))
      if (count('alarm')) parts.push(countOf(count('alarm'), 'alarm'))
      const chats = robotId ? chatsToday(robotId) : 0
      const ticked = listItems('todo', true).filter((i) => i.done).length
      const open = listItems('todo').length
      const bits: string[] = []
      if (parts.length) bits.push(`${listWords(parts)} went off.`)
      if (chats > 1) bits.push(`We talked ${numberWords(chats)} times.`)
      if (ticked) bits.push(`${countOf(ticked, 'thing')} ticked off your to-do list${open ? `, ${numberWords(open)} still to go` : ''}.`)
      else if (open) bits.push(`${countOf(open, 'thing')} still on your to-do list.`)
      const later = pendingReminders({ kind: 'reminder' }).filter((r) => toWallClock(new Date(r.dueAt)).getDate() === t.getDate()).length
      if (later) bits.push(`${countOf(later, 'reminder')} still to come today.`)
      if (!bits.length) return { ...look, expression: 'neutral', chest: 'heartbeat', say: await say('day_summary_quiet') }
      return { ...look, say: await say('day_summary', { summary: bits.join(' ') }) }
    }

    // --- fun and chat ---
    case 'hello': {
      // The first hello of the morning can bring the day's briefing with it.
      const first = robotId && !dry && greetedNow(robotId)
      if (first && settings.day.briefing === 'hello' && wallNow().getHours() >= 5 && wallNow().getHours() < 12 && firstToday('briefing')) {
        return { ...look, chest: 'calendar', say: await briefingText(robotId, p, { heard: true }) }
      }
      // Still cross about being called names: a hello gets a huff until someone says sorry (or it wears off).
      if (robotId && feelingOf(robotId) === 'sulky') return { ...look, expression: 'angry', chest: 'sad', say: await say('sulking') }
      // The first hello later in the day comes with what today still holds.
      const rest = first ? await restOfDay(robotId) : ''
      return { ...look, ...(rest ? { chest: 'calendar' } : {}), say: `${await say('hello')} ${rest}`.trim() }
    }
    case 'coin': {
      const heads = Math.random() < 0.5
      return { ...look, card: draw(sketches.coin(heads)), say: await say('coin', { result: heads ? 'heads' : 'tails' }) }
    }
    case 'dice': {
      const n = 1 + Math.floor(Math.random() * 6)
      return { ...look, card: draw(sketches.dice(n)), say: await say('dice', { result: numberWords(n) }) }
    }
    case 'eightball': {
      const answer = await say('eightball')
      return { ...look, card: draw(sketches.ball(answer)), say: answer }
    }
    case 'pick_number': {
      const [lo = 1, hi = 10] = match.numbers ?? []
      const n = lo + Math.floor(Math.random() * (hi - lo + 1))
      return { ...look, card: draw(sketches.number(n)), say: await say('pick_number', { result: numberWords(n) }) }
    }
    case 'rps': {
      if (!match.text) return { ...look, expression: 'excited', say: await say('rps_ask') }
      const hands = ['rock', 'paper', 'scissors']
      const mine = pick(hands)
      const result = mine === match.text ? 'draw' : (hands.indexOf(match.text) - hands.indexOf(mine) + 3) % 3 === 1 ? 'win' : 'lose'
      return { ...look, expression: result === 'win' ? 'surprised' : result === 'lose' ? 'excited' : 'wink', card: draw(sketches.hand(mine)), say: await say(`rps_${result}`, { mine }) }
    }
    case 'mood': {
      const mood = robotId ? moodFor(getRobot(robotId)) : null
      return { ...look, expression: mood?.expression ?? 'happy', say: await say('mood', { mood: mood ? `${mood.label}, because ${mood.why}` : 'content' }) }
    }
    case 'presence': {
      const robot = robotId ? safeRobot(robotId) : null
      const there = robot ? presenceOf(robot) : null
      if (!there) return { ...look, expression: 'confused', chest: 'off', say: await say('presence_none') }
      return { ...look, expression: there.present ? 'happy' : 'confused', say: await say(there.present ? 'presence_yes' : 'presence_no') }
    }
    case 'guard_start': {
      const robot = robotId ? safeRobot(robotId) : null
      if (!robot || !presenceOf(robot)) return { ...look, expression: 'confused', chest: 'off', say: await say('presence_none') }
      if (!dry) startGuard(robot.id)
      return { ...look, say: await say('guard_on') }
    }
    case 'guard_stop': {
      const g = robotId ? (dry ? null : stopGuard(robotId)) : null
      if (!g) return { ...look, expression: 'confused', say: await say('guard_none') }
      // Anything kept for your return is due now too: the guard saw you first, so the usual welcome didn't happen.
      const kept = robotId ? takeForReturn(robotId) : []
      const also = kept.length ? ` Also, you asked me to remind you: ${kept.join(', and ')}.` : ''
      if (!g.count) return { ...look, say: (await say('guard_clear')) + also }
      return { ...look, expression: 'surprised', chest: 'warning', say: (await say('guard_report', { count: g.count === 1 ? 'once' : g.count === 2 ? 'twice' : `${g.count} times`, time: spokenTime(toWallClock(g.last!)) })) + also }
    }
    case 'remind_back': {
      const robot = robotId ? safeRobot(robotId) : null
      if (!robot || !presenceOf(robot)) return { ...look, expression: 'confused', chest: 'off', say: await say('presence_none') }
      const what = (match.text ?? '').replace(/\bmy\b/g, 'your')
      if (!dry) keepForReturn(what, robot.id)
      return { ...look, say: await say('back_kept', { what }) }
    }
    case 'lamp_on':
    case 'lamp_off':
      if (robotId && !dry) setTimeout(() => lamp(robotId, match.key === 'lamp_on'), 2500)
      return { ...look, say: await say(match.key) }
    case 'stats': {
      const c = charts(1, robotId ?? undefined)
      const d = c.days[0]!
      if (!d.talks) return { ...look, say: await say('stats_none') }
      const n = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
      const bits = [`We've talked ${n(d.talks, 'time')} today`]
      const desk = Math.round((d.present_s ?? 0) / 60)
      if (desk >= 5) bits.push(`you've been at your desk for ${desk >= 90 ? `about ${n(Math.round(desk / 60), 'hour')}` : n(desk, 'minute')}`)
      if (c.totals.streak >= 2) bits.push(`that's ${n(c.totals.streak, 'day')} in a row`)
      return { ...look, say: await say('stats_today', { summary: `${bits.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` }) }
    }
    case 'health': {
      const robot = robotId ? safeRobot(robotId) : null
      const s = robot?.state ?? {}
      const signal = signalWords(s.rssi)
      const up = s.uptime ?? 0
      const mins = Math.max(1, Math.round(up / 60))
      const upWords = up >= 2 * 86400 ? `${Math.round(up / 86400)} days` : up >= 2 * 3600 ? `${Math.round(up / 3600)} hours` : mins === 1 ? 'a minute' : `${mins} minutes`
      const summary = `My Wi-Fi is ${signal.label}, and I've been running for ${upWords}.`
      const lowMemory = typeof s.freeMemory === 'number' && s.freeMemory < 60_000
      const recent = robot ? listReports(20, robot.id).filter((r) => r.level !== 'info' && Date.now() - Date.parse(r.createdAt) < 86400_000) : []
      const reason = signal.state === 'bad' ? 'my Wi-Fi signal is weak, so I may be slow to answer.' : lowMemory ? 'I\'m running low on memory. A restart would help.' : recent.length ? `I had ${recent.length === 1 ? 'a problem' : `${recent.length} problems`} in the last day. The Diagnostics page has the details.` : ''
      return reason ? { ...look, expression: 'confused', chest: 'warning', say: await say('health_bad', { reason, summary }) } : { ...look, expression: 'happy', chest: 'check', say: await say('health_good', { summary }) }
    }
    case 'speedtest': {
      if (dry) return { ...look, say: await say('speedtest_start') }
      const started = startSpeedTest(robotId, true, { asked: true })
      if (!started.ok) return { ...look, expression: started.why === 'busy' ? 'neutral' : 'confused', chest: 'off', say: await say(`speedtest_${started.why}`) }
      return { ...look, say: await say('speedtest_start') }
    }
    case 'version':
    case 'update_self': {
      const robot = robotId ? safeRobot(robotId) : null
      // "0.10.0" is said "0 point 10".
      const spoken = (v: string) => v.replace(/\.0$/, '').split('.').join(' point ')
      const about = aboutRobot(robotId)
      const what = spoken(about.version)
      const card = match.key === 'version' ? factCard('version', about, settings) ?? undefined : undefined
      if (about.virtual) return { ...look, expression: 'happy', card, say: await say('version_virtual', { what }) }
      const answer = spoken(FIRMWARE_VERSION)
      const state = robot ? updateState(robot) : 'current'
      if (state === 'cable') return { ...look, expression: 'sad', chest: 'warning', card, say: await say('version_cable', { what, answer }) }
      if (state !== 'wifi') return { ...look, expression: 'happy', card, say: await say('version_current', { what }) }
      if (match.key === 'version') return { ...look, card, say: await say('version_behind', { what, answer }) }
      // After the words: the update takes the robot's whole attention.
      if (robot && !dry) setTimeout(() => { try { startUpdate(getRobot(robot.id)) } catch (error) { problem('update', error) } }, 7000)
      return { ...look, say: await say('update_start', { answer }) }
    }
    case 'address':
    case 'portal': {
      const about = aboutRobot(who)
      // The virtual robot has no address of its own, but its server has.
      const fact = match.key === 'portal' || about.virtual ? 'portal' : 'address'
      const value = about[fact]
      if (!value) return { ...look, expression: 'confused', chest: 'warning', say: await say('address_unknown') }
      return { ...look, card: factCard(fact, about, settings) ?? undefined, say: await say(match.key === 'portal' ? 'portal' : about.virtual ? 'address_virtual' : 'address', { what: sayAddress(value) }) }
    }
    case 'network': {
      const about = aboutRobot(who)
      if (about.virtual) return { ...look, chest: 'off', say: await say('network_virtual') }
      if (!about.wifi) return { ...look, expression: 'confused', chest: 'warning', say: await say('network_unknown') }
      return { ...look, card: factCard('wifi', about, settings) ?? undefined, say: await say('network', { what: about.wifi, summary: signalWords(safeRobot(who!)?.state.rssi).label }) }
    }
    case 'days_together':
      return { ...look, say: await say('days_together', { days: daysWords(robotId ? daysTogether(getRobot(robotId)) : 0) }) }
    case 'show_off': {
      // Its party piece (the Demo page). The robot plays it by itself once the words are said.
      if (!robotId) return { ...look, say: dry ? await say('show') : `${await say('show')} (In the portal this is pretend: the show plays on a robot.)` }
      if (!canShow(getRobot(robotId))) return { ...look, expression: 'sad', chest: 'warning', say: await say('show_cant') }
      return { ...look, say: await say('show'), then: dry ? [] : [[0.2, showCommand()]] }
    }
    default:
      return { ...look, say: await say(def.replies[0]!) }
  }
}

// --- things the AI asked for ----------------------------------------------------------------------

/**
 * Carries out what the AI decided to do alongside its words: a reminder, a timer, a list item, or a
 * built-in skill. A skill's own answer is handed back to be said after the AI's.
 */
async function runActions(robotId: string | null, actions: AiAction[], heard: string, p: Personality, as?: string | null): Promise<{ outcomes: Outcome[]; matches: CommandMatch[]; created?: number }> {
  const outcomes: Outcome[] = []
  const matches: CommandMatch[] = []
  let created: number | undefined
  const settings = settingsFor(robotId ?? as)
  for (const a of actions.slice(0, 5)) {
    try {
      const at = a.when ? new Date(a.when) : null
      const due = at && !Number.isNaN(at.getTime()) ? fromWallClock(at) : a.minutes > 0 ? new Date(Date.now() + a.minutes * 60_000) : null
      if (a.type === 'reminder' && due && due.getTime() > Date.now() - 60_000) created = addReminder({ robotId, kind: 'reminder', text: a.text || 'it\'s time', dueAt: due, source: 'ai' }).id
      else if (a.type === 'alarm' && due) created = addReminder({ robotId, kind: 'alarm', text: a.text, dueAt: due, source: 'ai' }).id
      else if (a.type === 'timer' && a.minutes > 0 && robotId) addReminder({ robotId, kind: 'timer', text: a.text, dueAt: new Date(Date.now() + a.minutes * 60_000), seconds: Math.round(a.minutes * 60), source: 'ai' })
      else if (a.type === 'calendar_event' && due) await addLocalEvent({ title: a.text || 'Something', start: due, end: a.minutes > 0 ? new Date(due.getTime() + a.minutes * 60_000) : undefined, source: 'ai' })
      else if (a.type === 'shopping_add' && a.text) addListItems('shopping', splitItems(a.text))
      else if (a.type === 'todo_add' && a.text) addListItems('todo', [a.text])
      // Something it was asked to keep is "told"; something it picked up by itself is "learned".
      else if (a.type === 'remember' && a.text) keepMemory(a.text, /\b(remember|don'?t forget|note that|keep in mind|make a note)\b/i.test(heard) ? 'told' : 'learned', isTopic(a.about) ? a.about : undefined)
      else if (a.type === 'forget' && a.text) forgetMemories(a.text, false, true)
      else if (a.type === 'do' && a.text) {
        // One of its own skills, asked for in the AI's plain words.
        const u = understand(a.text, { robotName: settings.ai.robotName, personalityNames: (await listPersonalities()).map((x) => x.name), now: wallNow(), clock: Date.now(), musicPlaying: robotId ? Boolean(nowPlaying(robotId)) : false, known: known(robotId) })
        for (const match of (u?.matches ?? []).slice(0, 2)) {
          // The AI is the one answering; a skill that would hand back to it has nothing to add.
          if ((match.key === 'remind_set' || match.key === 'event_add') && !match.when) continue
          const r = await runCommand(match, a.text, { robotId, as, p, dry: false, heard: a.text, ai: true })
          outcomes.push(r)
          matches.push(match)
          if (r.created) created = r.created
        }
      }
    } catch (error) {
      console.error('[ai action]', a.type, error)
    }
  }
  return { outcomes, matches, created }
}

/** What follows the words waits until they have been said (about 70 ms a letter, plus the time to make the voice). */
export function queueLater(robotId: string | null, then: Later[] | undefined, said: string) {
  if (!robotId || !then?.length) return
  const robot = getRobot(robotId)
  const wait = 2000 + said.length * 70
  for (const [at, c] of then) {
    if (c.type === 'matrix' && !modernFirmware(robot)) continue
    setTimeout(() => queueCommand(robotId, c, 'system'), wait + at * 1000)
  }
}

/** Does a reply end by asking something? Then the microphone should open again. */
const asks = (say: string) => /\?["')\]]?\s*$/.test(say.trim())

/** When the AI can't be asked, the robot says why in its own words, and what it can still do. */
const downLine: Record<string, string> = { off: 'brain_off', no_key: 'ai_no_key', bad_key: 'ai_bad_key', offline: 'ai_offline', own_offline: 'ai_own_offline', own_unset: 'ai_own_unset', busy: 'ai_busy', budget: 'ai_budget', error: 'error' }

/** The reply to something heard (or typed in the portal). */
export async function respond(robotId: string | null, heard: string, hooks: ReplyHooks = {}): Promise<RobotReply> {
  const who = robotId ?? hooks.as ?? null
  const settings = settingsFor(who)
  const p = await personalityFor(who)
  const names = (await listPersonalities()).map((x) => x.name)
  // Talking to it shows you noticed: whatever was ringing stops.
  if (robotId) acknowledge(robotId)
  // A story or a stretch stops when someone speaks; "carry on" picks it up again.
  if (robotId) {
    waitingShows.delete(robotId)
    showTurn.set(robotId, (showTurn.get(robotId) ?? 0) + 1)
    if (performing(robotId)) stopShow(robotId)
  }
  /** Hands a finished reply to whoever is making its voice, a sentence at a time. */
  const deliver = (reply: RobotReply): RobotReply => {
    hooks.onLook?.(reply)
    if (hooks.onSentence) for (const piece of spokenPieces(reply.say)) hooks.onSentence(piece)
    return reply
  }
  // A command of your own comes first, so you can replace a built-in one.
  const own = activeGame(robotId) || guestAsking()?.own === false ? null : matchOwn(heard, settings.ai.robotName)
  if (own) {
    const r = await runRoutine(own, { robotId, as: hooks.as, p })
    const spoken = speechify(r.say, { gestures: gestureKeys, maxSentences: 12 })
    lasts.delete(lastKey(robotId))
    queueLater(robotId, r.then, spoken.text)
    if (robotId && r.show) waitingShows.set(robotId, r.show)
    return deliver({ heard, say: spoken.text, expression: r.expression, chest: r.chest, gesture: r.gesture, source: 'command', command: 'own', own: own.phrases[0], personality: p.id, after: r.after, card: r.card, closes: r.closes })
  }
  const last = lasts.get(lastKey(robotId)) ?? null
  const game = activeGame(robotId)
  // In a game the answers are short and odd ("B", "fifty", "a piano"), so only exact commands count there.
  const work = () => understand(heard, { robotName: settings.ai.robotName, personalityNames: names, now: wallNow(), clock: Date.now(), corrections: settings.chat.corrections, last, musicPlaying: robotId ? Boolean(nowPlaying(robotId)) : false, known: known(robotId) })
  let understood = game ? null : work()
  // A name that isn't in the house: it may be a lamp from five minutes ago.
  const nowhere = () => understood?.matches.length === 1 && understood.matches[0]!.home?.trouble === 'unknown'
  if (nowhere() && await lookAgain()) understood = work()
  // What the AI gets if it comes to that: the sentence with the owner's corrections and the name put right.
  const text = understood?.text ?? fixName(applyCorrections(heard.trim(), settings.chat.corrections), settings.ai.robotName)
  let matches: CommandMatch[] = understood?.matches ?? []
  if (game) {
    const exact = matchCommand(heard, settings.ai.robotName, names, wallNow(), known(robotId))
    matches = exact ? [exact] : []
  }
  // "I'm back" to a robot on guard ends the watch (and gets the report), whatever else it could mean.
  if (robotId && guarding(robotId) && /^(i'?m|i am) (back|here|home)( now)?$/.test(normalizeHeard(heard, settings.ai.robotName))) matches = [{ key: 'guard_stop' }]
  // In the middle of a game, a number, a letter or a guess is an answer, not something new.
  if (game) {
    let match: CommandMatch | null = matches[0] ?? null
    const said = normalizeHeard(heard, settings.ai.robotName).replace(/^(?:is it|it'?s|i guess|i say|i think|maybe|how about|what about|i'?ll say) /, '').replace(/^(?:an? |the )/, '')
    const stops = match && ['stop', 'sleep', 'goodbye', 'mute', 'music_stop'].includes(match.key)
    if (stops) endGame(robotId)
    else if (game.kind === 'guess' && numberOf(said) !== null) match = { key: 'game_answer', numbers: [numberOf(said)!] }
    else if (game.kind !== 'guess' && game.kind !== 'riddle' && playAnswer(game, heard, said) && (!match || match.key !== 'quiz_start')) match = playAnswer(game, heard, said)
    // In twenty questions everything else is part of the game too: a question to answer, or not a yes or a no.
    else if (!match && (game.kind === 'twenty_guess' || game.kind === 'twenty_think')) match = { key: 'game_answer', text: heard }
    else if (game.kind === 'riddle' && (!match || match.key === 'repeat') && (givesUp(said) || said.split(' ').length <= 6)) match = match?.key === 'repeat' ? match : { key: 'game_answer', text: said, target: givesUp(said) ? 'give_up' : undefined }
    matches = match ? [match] : []
  }
  // "Yes" to "did you do your exercises?", or "I took my pills" by itself.
  if (!game) {
    const habit = habitAnswer(heard, robotId, settings.ai.robotName)
    if (habit) matches = [habit]
  }
  // "Remind me to call mum when I'm back from lunch": no time the fixed rules understand, so the AI gets a go.
  if (settings.ai.provider !== 'none' && matches.some((m) => (m.key === 'remind_set' || m.key === 'event_add') && !m.when)) matches = []
  // "Turn on the charm" may be about no device at all.
  if (aiReady(settings) && nowhere()) matches = []
  // "What happened on the 3rd of August?" with nothing of its own on that day: the AI may know something.
  if (settings.ai.provider !== 'none' && matches.length === 1 && matches[0]!.dates && !matches[0]!.dates.only) {
    const { hide } = demoForId(robotId, settings)
    if (!hide.memory && !(await datesFor(matches[0]!.dates, robotId, hide))) matches = []
  }

  // No news sites picked, but an AI that can look on the web: that one, then.
  if (matches.length === 1 && matches[0]!.key === 'headlines' && !settings.day.newsFeeds.length && settings.ai.provider !== 'none' && canSearch(settings)) matches = []

  if (matches.length) {
    const done: { match: CommandMatch; r: Outcome }[] = []
    let ctxLast = last
    for (const match of matches.slice(0, 4)) {
      const r = await runCommand(match, heard, { robotId, as: hooks.as, p, dry: false, last: understood?.via === 'follow-up' || done.length ? ctxLast : null, heard })
      done.push({ match, r })
      ctxLast = { match, at: Date.now(), result: match.key === 'sum' ? match.result : undefined, created: r.created }
    }
    // "Make it four" keeps pointing at the thing that was made, not at the change to it.
    lasts.set(lastKey(robotId), ctxLast!)
    const longOnes = ['habit_list', 'story', 'hello', 'quiz_start', 'game_answer', 'stretch', 'twenty_guess', 'twenty_think']
    const parts = done.map(({ match, r }) => speechify(r.say, { gestures: gestureKeys, maxSentences: match.key === 'story' || match.key === 'stretch' ? 60 : match.key === 'briefing' || match.key === 'headlines' ? 18 : longOnes.includes(match.key) ? 10 : 6 }))
    const say = parts.map((s) => s.text).filter(Boolean).join(' ')
    queueLater(robotId, done.flatMap(({ r }) => r.then ?? []), say)
    // The look of the last thing done; a gesture from any of them.
    const r = done.at(-1)!.r
    const gesture = done.map(({ r: x }, i) => (x.gesture !== 'none' ? x.gesture : parts[i]!.gesture ?? 'none')).find((g) => g !== 'none') ?? 'none'
    const after = done.map(({ r: x }) => x.after).find(Boolean)
    const show = done.map(({ r: x }) => x.show).find(Boolean)
    const card = done.map(({ r: x }) => x.card).find(Boolean)
    if (robotId && show) waitingShows.set(robotId, show)
    return deliver({
      heard,
      say,
      expression: r.expression,
      chest: r.chest,
      gesture,
      source: 'command',
      command: done.map(({ match }) => match.key).join('+'),
      personality: r.personality ?? p.id,
      after,
      card,
      closes: done.some(({ r: x }) => x.closes) || undefined,
      via: game ? 'exact' : understood?.via,
      understoodAs: text !== heard.trim() ? text : undefined,
      listen: settings.chat.listenAfterQuestion && after !== 'sleep' && !show && (asks(say) || Boolean(activeGame(robotId))),
    })
  }

  // Not a command: something to talk about. What came before no longer has a "that" to cancel.
  lasts.delete(lastKey(robotId))
  const notes = [settings.ai.persona]
  try {
    // A conversation that ended before a restart still gets its diary line.
    if (robotId && !(demoForId(robotId, settings).on && demoForId(robotId, settings).hide.memory)) void writeDiary(robotId).catch(() => {})
    const asked = (screen?: string) => cardAsked(screen, who, settings, demoForId(robotId, settings).on) ?? undefined
    const { actions, screen, ...answer } = await askAi(robotId, text, { personality: p, notes, onLook: (l) => hooks.onLook?.({ expression: l.expression, chest: l.chest, gesture: l.gesture, card: asked(l.screen) }), onSentence: hooks.onSentence, signal: hooks.signal })
    // With guests around, the AI can't be talked into touching the owner's things either.
    const guests = demoForId(robotId, settings)
    const allowed = guests.on ? actions.filter((a) => !(privateActions[a.type] && guests.hide[privateActions[a.type]!]) && !(a.type === 'reminder' && guests.hide.reminders && !(a.minutes > 0 && a.minutes <= DEMO_REMINDER_MINUTES) && !(a.when && new Date(a.when).getTime() - wallNow().getTime() <= DEMO_REMINDER_MINUTES * 60_000))) : actions
    const did = await runActions(robotId, allowed, heard, p)
    // What a skill has to say comes after the AI's own words.
    const extra = did.outcomes.map((r) => speechify(r.say, { gestures: gestureKeys, maxSentences: 6 }).text).filter(Boolean)
    if (hooks.onSentence) for (const piece of extra.flatMap((e) => spokenPieces(e))) hooks.onSentence(piece)
    // Something to look up: it has said it will, and now the answer is found and said.
    const search = actions.find((a) => a.type === 'look_up' && a.text.trim())
    let found = ''
    let searched: { searches: number; cents: number | null } | null = null
    if (search && canSearch(settings) && !hooks.signal?.aborted) {
      hooks.onWait?.(true)
      const pieces: string[] = []
      try {
        const looked = await lookUp(search.text, { robotId: who, personality: p, signal: hooks.signal, onSentence: (piece) => {
          hooks.onWait?.(false)
          pieces.push(piece)
          hooks.onSentence?.(piece)
        } })
        found = looked.say
        searched = { searches: looked.searches, cents: looked.cents }
      } catch (error) {
        if (!hooks.signal?.aborted) {
          // What it had begun to say stands; otherwise it owns up.
          found = pieces.join(' ')
          if (!found) {
            found = speechify(await line(p, 'look_up_failed', baseVars(p, robotId, who))).text
            hooks.onSentence?.(found)
          }
          if (!(error instanceof AiDown)) console.error('[look up]', error)
        }
      } finally {
        hooks.onWait?.(false)
      }
    }
    let say = [answer.say, ...extra, found].filter(Boolean).join(' ')
    if (!say) {
      say = actions.length ? 'Done.' : 'Hmm, I lost my words there.'
      hooks.onSentence?.(say)
    }
    queueLater(robotId, did.outcomes.flatMap((r) => r.then ?? []), say)
    const lastDone = did.matches.at(-1)
    if (lastDone) lasts.set(lastKey(robotId), { match: lastDone, at: Date.now(), created: did.created })
    else if (did.created) {
      // A reminder the AI set can be cancelled or moved with a word, like one the rules set.
      const made = actions.find((a) => a.type === 'reminder' || a.type === 'alarm')
      const kept = pendingReminders().find((r) => r.id === did.created)
      if (made && kept) {
        const when = { at: toWallClock(new Date(kept.dueAt)), rest: made.text, repeat: '' as const, assumedTime: false }
        lasts.set(lastKey(robotId), { match: { key: made.type === 'alarm' ? 'alarm_set' : 'remind_set', text: made.text, when }, at: Date.now(), created: did.created })
      }
    }
    if (robotId && !(guests.on && guests.hide.memory)) diaryLater(robotId)
    // A skill's look wins over the AI's, since its words come last; plain looks are livened up from the words.
    const skill = did.outcomes.at(-1)
    const look = lookFor(say, { expression: skill?.expression ?? answer.expression, chest: skill?.chest ?? answer.chest, gesture: skill && skill.gesture !== 'none' ? skill.gesture : answer.gesture })
    const after = did.outcomes.map((r) => r.after).find(Boolean)
    const show = did.outcomes.map((r) => r.show).find(Boolean)
    if (robotId && show) waitingShows.set(robotId, show)
    return {
      heard,
      say,
      ...look,
      source: 'ai',
      understoodAs: text !== heard.trim() ? text : undefined,
      command: [...did.matches.map((m) => m.key), ...(searched ? ['look_up'] : [])].join('+') || undefined,
      personality: p.id,
      after,
      closes: did.outcomes.some((r) => r.closes) || undefined,
      card: did.outcomes.map((r) => r.card).find(Boolean) ?? asked(screen),
      listen: settings.chat.listenAfterQuestion && after !== 'sleep' && asks(say),
      ai: { provider: answer.provider, model: answer.model, via: answer.via, cents: searched?.cents != null || answer.cents != null ? (answer.cents ?? 0) + (searched?.cents ?? 0) : null, firstMs: answer.firstMs, totalMs: answer.totalMs, usage: answer.usage },
      searches: searched?.searches || undefined,
    }
  } catch (error) {
    // Cut off before it had said a word: nothing went wrong, and there is nothing to say.
    if (hooks.signal?.aborted) return { heard, say: '', expression: 'neutral', chest: 'off', gesture: 'none', source: 'system', personality: p.id }
    const down = error instanceof AiDown ? error : new AiDown('error', settings.ai.provider, error instanceof Error ? error.message : String(error))
    if (down.reason === 'error') console.error('[ai]', down.message)
    // Said in character, with what still works; the portal gets the plain reason as well.
    const say = speechify(await line(p, downLine[down.reason] ?? 'error', baseVars(p, robotId, who))).text || 'I can\'t think right now.'
    const off = down.reason === 'off'
    return deliver({ heard, say, expression: off ? 'sleepy' : 'sad', chest: 'warning', gesture: off ? 'none' : 'droop', source: 'system', personality: p.id, problem: downMessage(down) })
  }
}

// A story or a stretch that a reply promised, kept until the reply itself is on its way to the robot.
const waitingShows = new Map<string, NonNullable<Outcome['show']>>()
// Counts the things said to each robot, so a story that took a while to write isn't told over something newer.
const showTurn = new Map<string, number>()

/**
 * Starts what a reply promised (a story, a stretch) once the reply is on its way. `after` is what it
 * follows: the robot's spoken reply, or the command that carries the reply.
 */
function armShow(robotId: string, after: 'reply' | number): void {
  const show = waitingShows.get(robotId)
  waitingShows.delete(robotId)
  if (!show) return
  if (show === 'resume') resumeShow(robotId, after)
  else if (show instanceof Promise) {
    const turn = showTurn.get(robotId)
    void show.then((plan) => {
      // Someone said something else while it was being written: let it go.
      if (plan && showTurn.get(robotId) === turn && !performing(robotId)) startShow(robotId, plan, 'reply')
    }).catch((error) => problem('story', error))
  } else if ('banterWith' in show) startBanter(robotId, show.banterWith, { topic: show.topic, after })
  else startShow(robotId, show, after)
}

/** "Didn't catch that", in character. */
const misses = new Map<string, { n: number; at: number }>()
export async function didntCatch(robotId: string | null): Promise<RobotReply> {
  const p = await personalityFor(robotId)
  // The third miss in a row (within two minutes) comes with a tip, and a sadder face.
  const last = misses.get(robotId ?? '')
  const n = last && Date.now() - last.at < 120_000 ? last.n + 1 : 1
  misses.set(robotId ?? '', { n: n >= 3 ? 0 : n, at: Date.now() })
  const say = speechify(await line(p, n >= 3 ? 'didnt_catch_again' : 'didnt_catch', baseVars(p, robotId))).text || 'Sorry, I didn\'t catch that.'
  return { heard: '', say, expression: n >= 3 ? 'sad' : 'confused', chest: n >= 3 ? 'warning' : 'off', gesture: n >= 3 ? 'droop' : 'none', source: 'system', personality: p.id }
}

/** Example values for every placeholder, for the cheat sheet. */
const sampleVars: Vars = {
  devices: 'the kitchen lights',
  done: 'The kitchen lights are on.',
  a: 'Venus',
  b: 'Mercury',
  c: 'Mars',
  score: 'three out of four',
  tries: 'five guesses',
  title: 'The Brave Little Screw',
  topic: 'space',
  topics: 'animals, science and space',
  total: 'four',
  hint: 'It is an animal.',
  where: 'the kitchen speaker',
  reason: 'No Spotify player is on.',
  day: 'today',
  until: 'seven in the evening',
  weather: 'It\'s twenty-two degrees and partly cloudy.',
  duration: 'five minutes',
  left: 'three minutes',
  result: 'heads',
  last: 'It\'s twenty past three.',
  persona: 'Grumble',
  personas: 'Pico, Grumble or Moss',
  commands: 'Ask me the time or the weather, set a timer or a reminder, or ask what\'s on today.',
  what: 'call mum',
  when: 'at half past three',
  items: 'milk, eggs and bread',
  count: 'three things',
  list: 'shopping list',
  events: 'stand-up at nine and lunch with Sam at one',
  event: 'stand-up at nine',
  missed: 'A reminder: call mum.',
  percent: 'fifty',
  temp: 'thirty-three',
  mine: 'paper',
  mood: 'cosy, because it\'s raining outside',
  days: 'twelve days',
  face: 'surprised',
  answer: 'a hundred and eight',
  summary: 'Two reminders and one timer went off. We talked five times.',
  down: '245 megabits',
  up: '38 megabits',
  ping: '12 milliseconds',
}

/** Every reply key filled in for one personality, for the cheat sheet. */
export async function sampleReplies(personalityId: string, robotId: string | null = null) {
  const p = await getPersonality(personalityId)
  const vars = { ...baseVars(p, null, robotId), ...sampleVars }
  const out: Record<string, { lines: string[]; fromPico: boolean }> = {}
  const pico = await getPersonality('pico')
  for (const key of allReplyKeys) {
    const own = p.replies[key]
    const lines = own?.length ? own : defaultReplies[key] ?? pico.replies[key] ?? []
    // A placeholder means something else from one reply to the next, so each reply can have its own examples.
    const v = { ...vars, ...(key === 'dice' ? { result: 'four' } : {}), ...sampleVarsFor[key] }
    out[key] = { lines: lines.map((l) => speechify(fillTemplate(l, v)).text), fromPico: !own?.length }
  }
  return { personality: p, replies: out }
}

// The reply each robot is in the middle of, so that it can be cut short.
const talking = new Map<string, { abort: AbortController; stop: () => void; cut: (playedBytes?: number) => void; playing: () => boolean }>()

/**
 * Someone stopped the robot while it was talking (the talk button, a touch, the knob). The rest of
 * the reply is dropped: the AI is told to stop, no more sentences are voiced, and anything still
 * waiting to be said is taken off its list.
 */
export function interruptRobot(robotId: string, playedBytes?: number): boolean {
  // Only a reply the robot has begun to play can be cut short. The news may arrive late, when the
  // robot is already waiting for its next answer: that one is left alone.
  const now = talking.get(robotId)?.playing() ? talking.get(robotId) : undefined
  if (now) {
    now.cut(playedBytes)
    now.abort.abort()
    now.stop()
    talking.delete(robotId)
  }
  // A story or a stretch stops where it was, and can be carried on.
  waitingShows.delete(robotId)
  const showed = stopShow(robotId)
  listenRuns.delete(robotId)
  over.delete(robotId)
  // What goes with the reply goes too: the microphone opening again, chatter, things typed in the
  // portal. A reminder, a timer or an alarm that is waiting its turn is still said.
  const dropped = useDb().prepare("UPDATE commands SET status = 'expired', error = 'Interrupted' WHERE robot_id = ? AND status = 'queued' AND (type = 'listen' OR (type = 'say' AND source != 'system'))").run(robotId).changes
  return Boolean(now) || showed || Number(dropped) > 0
}

/** "Yes" after it asked about a habit, or "I did my exercises" out of the blue. */
function habitAnswer(heard: string, robotId: string | null, robotName: string): CommandMatch | null {
  const said = normalizeHeard(heard, robotName)
  const asked = askedHabit(robotId)
  const yes = asked ? yesOrNo(said) : null
  if (asked && yes !== null) return { key: 'habit_done', target: asked.habit.id, text: asked.on, result: Number(yes) }
  const own = /^(?:yes |yeah |no |yep )?i(?:'ve| have)? (?:just |already |also )?((?:didn'?t|did not|haven'?t|have not|forgot to|skipped) )?((?:did|do|done|had|have|took|take|taken|went|go|gone|drank|drink|ate|eat|read|wrote|write|ran|run|made|make|got|get|slept|practi[sc]\w+|\w+ed) ?.*)$/.exec(said)
  const habit = own && habitSaid(own[2]!)
  return habit ? { key: 'habit_done', target: habit.id, result: own[1] ? 0 : 1 } : null
}

// How many times in a row a robot has listened again by itself, so an empty room can't keep it going.
const listenRuns = new Map<string, number>()
// When the server last opened a robot's microphone by itself, after asking something.
const askedToListen = new Map<string, number>()
/** Opens the microphone again after a question, unless this has gone on too long. */
export function listenAgain(robotId: string, reply: RobotReply, heard: string, queue = true): boolean {
  const run = listenRuns.get(robotId) ?? 0
  // Nothing heard ends it at once; a game may go on longer than a chat.
  const most = activeGame(robotId) ? 30 : 4
  const talk = startsTalk(reply)
  if ((!reply.listen && !talk) || !heard || run >= most) {
    listenRuns.delete(robotId)
    return false
  }
  listenRuns.set(robotId, run + 1)
  askedToListen.set(robotId, Date.now())
  if (!queue) return true
  queueCommand(robotId, talk ? { type: 'listen', talk: true } : { type: 'listen' }, 'system')
  return true
}

// --- conversations ----------------------------------------------------------------------------------

/**
 * How a robot came to be listening: someone tapped it for one question, began a conversation, went
 * on with one, or answered something it had asked. Robots from before conversations don't say.
 */
export const askedWays = ['tap', 'talk', 'more', 'answer'] as const
export type Asked = (typeof askedWays)[number]
export type Again = 'talk' | 'answer' | null

/** A television can keep a conversation going too: this many turns and it is over. */
const MOST_TURNS = 60
const turns = new Map<string, number>()
/** Conversations that ended with a reply the robot was already speaking: it hears so when it next listens. */
const over = new Set<string>()

/** What closes a conversation: being told so, going to sleep, and things that need its speaker or its peace. */
const closing = new Set(['stop', 'false_wake', 'sleep', 'goodbye', 'mute', 'mode_visual', 'mode_dnd', 'focus_start', 'story', 'story_continue', 'stretch', 'show_off', 'breathe', 'count', 'speedtest', 'update_self', 'update_all', 'banter', 'guard_start', 'noise_play', 'music_play', 'music_resume', 'music_next'])
export const closesTalk = (key: string): boolean => closing.has(key)
const keysOf = (reply: Pick<RobotReply, 'command'>) => (reply.command ?? '').split('+')
const startsTalk = (reply: Pick<RobotReply, 'command'>) => keysOf(reply).includes('talk_start')
const staysOpen = (robotId: string, reply: RobotReply): boolean => !reply.closes && reply.after !== 'sleep' && !waitingShows.has(robotId) && !keysOf(reply).some((k) => closing.has(k))

/** Whether the microphone opens again once this has been said, and what for. */
function whatNext(robotId: string, reply: RobotReply, heard: string, asked: Asked): Again {
  const talking = asked === 'talk' || asked === 'more' || startsTalk(reply)
  if (heard && talking && staysOpen(robotId, reply)) {
    const n = asked === 'more' ? (turns.get(robotId) ?? 0) + 1 : 1
    turns.set(robotId, n)
    if (n < MOST_TURNS) return 'talk'
  }
  turns.delete(robotId)
  return !talking && listenAgain(robotId, reply, heard, false) ? 'answer' : null
}

/** The conversation this robot is going on with has ended meanwhile: whatever it is recording isn't meant for it. */
export function talkIsOver(robotId: string, asked: Asked | undefined): boolean {
  const ended = over.delete(robotId)
  return ended && asked === 'more'
}

function scrollWhenSilent(robotId: string, say: string) {
  if (say && modernFirmware(getRobot(robotId))) {
    queueCommand(robotId, { type: 'matrix', frames: framesToHex(marqueeFrames(say)), ms: 75, loops: 1, label: `"${say.slice(0, 40)}"` }, 'system')
  }
}

/**
 * Works out the answer to something a robot heard, makes its voice and logs the exchange. A muted
 * robot gets no sound: the words scroll across its chest instead.
 *
 * With "sentence by sentence" on, the robot is answered as soon as the first sentence has a voice;
 * the rest of the reply is added to the same sound while it plays.
 */
export interface ReplyTo {
  /** How the robot came to be listening, when it says so. It then listens again by itself (`again`). */
  asked?: Asked
  /** What comes after the words, called when that is known: possibly while the robot is speaking. */
  onNext?: (again: Again) => void
  /** How the question came in, for "why this answer?". */
  hearing?: Hearing
  /** Nobody spoke, and the robot has a tone for that (shared/tones.ts): no "I didn't catch that" on top. */
  letGo?: boolean
}

/** Puts a card on its face by itself. Firmware from before cards shows the text when it is one short line. */
function showCard(robotId: string, card: ScreenCard) {
  queueCommand(robotId, { type: 'text', text: card.lines.join(''), seconds: card.seconds, card }, 'system')
}

/** What is known about a sentence before it is answered: how it was heard, and how long that took. */
export type Hearing = Pick<TalkTrace, 'how' | 'pauseMs' | 'hearMs' | 'whisper'>

/** Follows a reply while it is made, for "why did it say that?" under the conversation. */
function follow(hearing: Hearing = {}) {
  const began = Date.now()
  let sentence = 0
  let voice = 0
  return {
    /** The first words of the answer are known. */
    words: () => { sentence ||= Date.now() },
    /** They have a voice. */
    voiced: () => { voice ||= Date.now() },
    trace: (r: RobotReply): TalkTrace => ({
      ...hearing,
      by: r.command === 'own' ? 'own' : r.source,
      commands: r.command && r.command !== 'own' ? r.command.split('+') : undefined,
      via: r.via,
      own: r.own,
      understoodAs: r.understoodAs,
      confused: (r.source === 'command' && r.command !== 'own' && r.expression === 'confused') || undefined,
      thinkMs: sentence ? sentence - began : undefined,
      voiceMs: voice && sentence ? voice - sentence : undefined,
      ai: r.ai ? { provider: r.ai.provider, model: r.ai.model, cents: r.ai.cents, instead: r.ai.via === 'other' || undefined } : undefined,
      searches: r.searches,
      problem: r.problem,
    }),
  }
}

export interface SpokenAnswer extends RobotReply {
  audio: { id: string; bytes: number; sampleRate: number; live?: boolean } | null
}

export async function replyToRobot(robotId: string, heard: string, playRate = 16000, started = Date.now(), opts: ReplyTo = {}): Promise<SpokenAnswer> {
  const { asked: how } = opts
  /** What comes after the words, now that all of the reply is known. */
  const next = (reply: RobotReply): Pick<RobotReply, 'again' | 'open'> => {
    if (!how) {
      listenAgain(robotId, reply, heard)
      return {}
    }
    const again = whatNext(robotId, reply, heard, how)
    opts.onNext?.(again)
    return { again, open: Boolean(heard) && staysOpen(robotId, reply) }
  }
  const settings = settingsFor(robotId)
  const wasMuted = settings.sound.muted
  // It opened the microphone itself after a question and nobody answered: the room may be empty,
  // so it lets the matter rest instead of saying "I didn't catch that" to nobody.
  const asked = askedToListen.get(robotId)
  askedToListen.delete(robotId)
  if (!heard && (opts.letGo || (asked && Date.now() - asked < 45_000) || (how && how !== 'tap'))) {
    listenRuns.delete(robotId)
    turns.delete(robotId)
    opts.onNext?.(null)
    return { heard: '', say: '', expression: 'neutral', chest: 'off', gesture: 'none', source: 'system', personality: (await personalityFor(robotId)).id, audio: null }
  }
  const steps = follow({ ...opts.hearing, ...(asked && Date.now() - asked < 45_000 ? { how: 'followup' as const } : {}) })
  if (!heard || wasMuted || !settings.chat.sentenceBySentence) {
    const reply = heard ? await respond(robotId, heard) : await didntCatch(robotId)
    steps.words()
    // "Mute" is still answered out loud, and so is "unmute".
    const silent = wasMuted && settingsFor(robotId).sound.muted
    const audio = silent ? null : await speechForRobot(reply.say, await voiceFor(robotId), playRate).catch(() => null)
    if (audio) steps.voiced()
    if (heard) saveConversation(robotId, heard, reply.say, reply.expression, Date.now() - started, reply.command ?? 'ai', steps.trace(reply))
    if (silent) scrollWhenSilent(robotId, reply.say)
    const then = next(reply)
    armShow(robotId, 'reply')
    return { ...reply, ...then, ...(then.again === 'talk' ? { after: undefined } : {}), audio }
  }

  const speaker = speakLive(await voiceFor(robotId), playRate)
  void speaker.first.then((ok) => ok && steps.voiced())
  const abort = new AbortController()
  let look: { expression?: string; chest?: string; gesture?: string; card?: ScreenCard } = {}
  const sentences: string[] = []
  // A reply is usually written long before it has been spoken, so being cut short has to work
  // after the history has its line too: the line is then shortened to what was actually said.
  let whole: string | null = null
  let said: string | null = null
  const mine = {
    abort,
    stop: () => speaker.stop(),
    playing: () => speaker.clip.startedAt > 0,
    cut: (playedBytes?: number) => {
      said = speaker.heardSoFar(playedBytes)
      if (said && whole !== null && said.length < whole.length) shortenConversation(robotId, heard, whole, said)
    },
  }
  talking.set(robotId, mine)
  const pending = respond(robotId, heard, {
    signal: abort.signal,
    onLook: (l) => { look = { ...l } },
    onSentence: (s) => {
      if (abort.signal.aborted) return
      steps.words()
      sentences.push(s)
      speaker.say(s)
    },
    onWait: (waiting) => (waiting ? speaker.hold() : speaker.release()),
  }).finally(() => { if (talking.get(robotId) === mine) setTimeout(() => { if (talking.get(robotId) === mine) talking.delete(robotId) }, 60_000).unref?.() })
  // Whatever happens to the reply, the sound is closed off, so the robot isn't left waiting for more.
  const closed = pending.then(() => speaker.finish(), () => speaker.finish())
  const audioOf = () => ({ id: speaker.clip.id, bytes: speaker.clip.bytes, sampleRate: speaker.clip.sampleRate, live: !speaker.clip.done })
  const winner: 'voice' | 'no-voice' | 'reply' = await Promise.race([speaker.first.then((ok) => (ok ? 'voice' : 'no-voice')), pending.then(() => 'reply' as const, () => 'reply' as const)])

  if (winner === 'voice') {
    // The first sentence can be played and the AI is still talking: answer the robot now.
    const firstMs = Date.now() - started
    const p = await personalityFor(robotId)
    const inTalk = how === 'talk' || how === 'more'
    const shown = look.card
    void pending.then(async (reply) => {
      await closed
      // Cut short: what it got to say is what was said, and nothing follows.
      if (abort.signal.aborted) {
        if (sentences.length) saveConversation(robotId, heard, said || sentences.join(' '), reply.expression, firstMs, reply.command ?? 'ai', steps.trace(reply))
        waitingShows.delete(robotId)
        return
      }
      saveConversation(robotId, heard, reply.say, reply.expression, firstMs, reply.command ?? 'ai', steps.trace(reply))
      whole = reply.say
      // The robot already has its answer, so what comes after the words is sent as commands. In a
      // conversation it was told to go on listening before the reply was known to its end.
      const again = how ? whatNext(robotId, reply, heard, how) : undefined
      if (inTalk && again !== 'talk') over.add(robotId)
      opts.onNext?.(again ?? null)
      // A skill the AI called on had something for the screen, after the robot was given its answer.
      if (reply.card && !shown) showCard(robotId, reply.card)
      if (again === 'talk') return void armShow(robotId, 'reply')
      if (reply.after === 'sleep') queueCommand(robotId, { type: 'sleep' }, 'system')
      else if (reply.after === 'clock') queueCommand(robotId, { type: 'clock', on: true, seconds: 10 }, 'system')
      else if (reply.after === 'weather' && modernFirmware(getRobot(robotId))) queueCommand(robotId, { type: 'clock', on: true, seconds: 12, face: 'weather' }, 'system')
      if (!how) listenAgain(robotId, reply, heard)
      else if (again === 'answer' && !opts.onNext) queueCommand(robotId, { type: 'listen' }, 'system')
      armShow(robotId, 'reply')
    }).catch((error) => problem('reply', error))
    return { heard, say: sentences.join(' '), ...lookFor(sentences[0] ?? '', look), card: shown, source: 'ai', personality: p.id, ...(how ? { again: inTalk ? 'talk' as const : null, open: true } : {}), audio: audioOf() }
  }

  const reply = await pending
  // The whole reply is known (a built-in command answers at once); its voice may still be in the making.
  const voiced = winner === 'no-voice' ? false : await speaker.first
  if (reply.say) saveConversation(robotId, heard, reply.say, reply.expression, Date.now() - started, reply.command ?? 'ai', steps.trace(reply))
  const then = abort.signal.aborted ? {} : next(reply)
  if (abort.signal.aborted) waitingShows.delete(robotId)
  else armShow(robotId, 'reply')
  return { ...reply, ...then, ...(then.again === 'talk' ? { after: undefined } : {}), audio: voiced ? audioOf() : null }
}

/** What the robot would say to a phrase, without doing anything (the cheat sheet's "try it" box). */
export async function previewReply(text: string, personalityId?: string, robotId: string | null = null) {
  const settings = settingsFor(robotId)
  const p = await getPersonality(personalityId || settings.ai.personality)
  const all = await listPersonalities()
  const own = matchOwn(text, settings.ai.robotName)
  if (own) return { command: 'own', title: `Your own: “${own.phrases[0]}”`, heard: text, say: speechify((await runRoutine(own, { robotId: null, as: robotId, p, dry: true })).say).text, personality: p.name, note: routineNote(own) || undefined }
  const understood = understand(text, { robotName: settings.ai.robotName, personalityNames: all.map((x) => x.name), now: wallNow(), clock: Date.now(), corrections: settings.chat.corrections, known: known(robotId) })
  if (!understood) return { command: null, heard: text, say: null, note: 'Not a built-in command, so the AI answers this one, in character.' }
  const defs = understood.matches.map((m) => commandFor(m.key)!)
  if (settings.ai.provider !== 'none' && understood.matches.some((m) => (m.key === 'remind_set' || m.key === 'event_add') && !m.when)) {
    return { command: null, heard: text, say: null, note: `Sounds like "${defs[0]!.title}", but without a time I understand, so the AI works out the rest.` }
  }
  const said: string[] = []
  for (const match of understood.matches) said.push(speechify((await runCommand(match, text, { robotId: null, as: robotId, p, dry: true, heard: text })).say, { gestures: gestureKeys, maxSentences: 10 }).text)
  const how = { exact: '', respelled: 'Understood after putting a misheard word right.', sound: 'Understood by how it sounds.', 'follow-up': '' }[understood.via]
  return { command: understood.matches.map((m) => m.key).join('+'), title: defs.map((d) => d.title).join(', then '), heard: text, say: said.join(' '), personality: p.name, via: understood.via, note: how || undefined }
}

/**
 * A sentence typed in the portal (or spoken into a phone there) as if it was said to this robot. Everything happens for real: the
 * timer starts, the reminder is kept, and the robot answers out loud (or on its chest, when muted).
 */
export async function tellRobot(robotId: string, text: string, hearing: Hearing = { how: 'typed' }, started = Date.now()) {
  const settings = settingsFor(robotId)
  const wasMuted = settings.sound.muted
  // The voice is made while the AI is still writing, so it is ready sooner.
  const speaker = wasMuted ? null : speakLive(await voiceFor(robotId))
  const steps = follow(hearing)
  void speaker?.first.then((ok) => ok && steps.voiced())
  const reply = await respond(robotId, text, { onSentence: (s) => {
    steps.words()
    speaker?.say(s)
  } }).finally(() => void speaker?.finish())
  const silent = wasMuted && settingsFor(robotId).sound.muted
  const robot = getRobot(robotId)
  const say = queueCommand(robotId, { type: 'say', text: reply.say.slice(0, 1000) || '...', expression: reply.expression as ExpressionKey, chest: reply.chest, gesture: reply.gesture as GestureKey, ...(reply.card ? { card: reply.card } : {}) }, 'portal')
  // The robot is not handed the words before their voice is there.
  const release = holdCommand(say.id)
  try {
    if (!silent && speaker) {
      if (await speaker.first) setCommandAudio(say.id, { id: speaker.clip.id, bytes: speaker.clip.bytes, sampleRate: speaker.clip.sampleRate })
    } else if (!silent) {
      // It was muted when this began and the sentence ended that ("unmute"): the answer is said after all.
      const clip = await speechForRobot(reply.say, await voiceFor(robotId)).catch(() => null)
      if (clip) setCommandAudio(say.id, clip)
    } else scrollWhenSilent(robotId, reply.say)
  } finally {
    release()
  }
  armShow(robotId, say.id)
  if (reply.after === 'sleep') queueCommand(robotId, { type: 'sleep' }, 'system')
  else if (reply.after === 'clock') queueCommand(robotId, { type: 'clock', on: true, seconds: 10 }, 'system')
  else if (reply.after === 'weather' && modernFirmware(robot)) queueCommand(robotId, { type: 'clock', on: true, seconds: 12, face: 'weather' }, 'system')
  saveConversation(robotId, text, reply.say, reply.expression, Date.now() - started, reply.command ?? 'ai', steps.trace(reply))
  return { ...reply, ms: Date.now() - started, silent }
}
