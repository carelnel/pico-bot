// What the robot says back to someone: a built-in voice command when the words are one (fast, no AI),
// otherwise the AI, in character. Both robots and the portal's "Talk to it" box come through here.
import { matchOwn, runOwn } from './own'
import type { CommandMatch } from '../../shared/commands'
import { allReplyKeys, faceNames, matchCommand, normalizeHeard, numberIn as numberOf, nextDate, numberWords, samePersonality, splitItems, spokenDuration, spokenTime, voiceCommands } from '../../shared/commands'
import { allChestAnimations } from '../../shared/chest'
import type { Command } from '../../shared/protocol'
import { zonedDate } from '../../shared/clock'
import { sunTimes } from '../../shared/sun'
import { cityZones, moonFrame, moonOn, quiz, riddles, stories } from '../../shared/extras'
import { activeGame, endGame, givesUp, quizChoice, quizScore, riddleRight, startGuess, startQuiz, startRiddle } from './games'
import { birthdays, daysUntil, monthName, ordinal } from './people'
import { holdingCommands, MusicError, nowPlaying, playMusic, resumeMusic, skipMusic, spotifyVolume, stopMusic, whatsPlaying } from './music'
import type { ExpressionKey, GestureKey } from '../../shared/face'
import { expressions, gestureKeys } from '../../shared/face'
import { framesToHex, marqueeFrames, numberFrame } from '../../shared/marquee'
import type { Personality } from '../../shared/personality'
import { fillTemplate, speechify } from '../../shared/personality'
import { defaultReplies } from '../../shared/replies'
import type { Repeat } from '../../shared/when'
import { repeatWords, spokenWhen } from '../../shared/when'
import type { AiAction } from './ai'
import { askAi } from './ai'
import { addLocalEvent, upcomingEvents } from './calendar'
import type { Vars } from './character'
import { baseVars, line, listWords, personalityFor, pick, voiceFor } from './character'
import { agendaWords, briefingText, eventsOn, firstToday, focusFor, nextEvent, nextEventPhrase, startFocus, stopFocus, weatherSentence } from './day'
import { acknowledge, markTold, missedFor, missedSentence, modernFirmware, setSoundMode, soundNow } from './notify'
import { getPersonality, listPersonalities } from './personality'
import { kvGet, kvSet, useDb } from './db'
import { chatsToday, daysTogether, daysWords, feelingOf, greetedNow, moodFor, setFeeling, presenceOf } from './quirks'
import { addListItems, addMemory, addReminder, cancelMatching, cancelReminder, clearList, forgetMemories, fromWallClock, lastFired, listItems, listNames, matchListItems, memories, pendingReminders, removeFromList, toWallClock } from './reminders'
import { getRobot, queueCommand, robotOverrides, saveConversation, updateRobot } from './robots'
import { getSettings, timeZone, updateSection } from './settings'
import { keepForReturn, lamp, startGuard, stopGuard, guarding, takeForReturn } from './care'
import { listReports, problem, signalWords } from './diagnostics'
import { FIRMWARE_VERSION } from './firmware'
import { charts } from './stats'
import { startUpdate, updateState } from './updates'
import { setCommandAudio, speechForRobot } from './speech'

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
}

type Outcome = Omit<RobotReply, 'heard' | 'source' | 'personality'> & {
  personality?: string
  /** Things to do once it has said its piece: a parade of faces, numbers on its chest. */
  then?: Later[]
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

const stopwatchKey = (robotId: string | null) => `stopwatch:${robotId ?? 'portal'}`

interface Ctx {
  robotId: string | null
  p: Personality
  /** The cheat sheet's "try it": say what would happen, change nothing. */
  dry: boolean
}

const wallNow = () => zonedDate(timeZone())
const safeRobot = (id: string) => {
  try {
    return getRobot(id)
  } catch {
    return null
  }
}
const countOf = (n: number, one: string, many = `${one}s`) => (n === 1 ? `one ${one}` : `${numberWords(n)} ${many}`)
const percentWords = (n: number) => numberWords(Math.round(n))

/** "at half past three", or "every weekday at eight" for one that repeats. */
function whenWords(at: Date, repeat: Repeat = ''): string {
  if (repeat) return `${repeatWords[repeat]} at ${spokenTime(at)}`
  return spokenWhen(at, wallNow())
}

function timerLabel(r: { text: string; dueAt: string }): string {
  const left = spokenDuration(Math.max(0, (Date.parse(r.dueAt) - Date.now()) / 1000))
  return r.text ? `${r.text}, ${left} left` : `${left} left`
}

// --- the commands ---------------------------------------------------------------------------------

async function runCommand(match: CommandMatch, heard: string, ctx: Ctx): Promise<Outcome> {
  const { robotId, p, dry } = ctx
  // An answer in a game has no entry of its own in the list of things to say.
  const found = voiceCommands.find((c) => c.key === match.key)
  const def = found!
  const look = { expression: found?.expression ?? ('happy' as ExpressionKey), chest: found?.chest ?? 'off', gesture: found?.gesture ?? ('none' as GestureKey) }
  const vars: Vars = baseVars(p, robotId)
  // Answer "good morning" with good morning, whatever the clock says.
  const greeted = /good (morning|afternoon|evening)/i.exec(heard)
  if (greeted) vars.greeting = `Good ${greeted[1]!.toLowerCase()}`
  const say = async (key: string, extra: Vars = {}) => line(p, key, { ...vars, ...extra })
  const settings = getSettings()

  switch (match.key) {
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
        addReminder({ robotId, kind: 'timer', text: match.text ?? '', dueAt: new Date(Date.now() + match.seconds! * 1000), seconds: match.seconds })
      }
      return { ...look, chest: 'timer', say: said }
    }
    case 'timer_left': {
      const timers = robotId ? pendingReminders({ robotId, kind: 'timer' }) : []
      const named = match.text ? timers.find((t) => t.text && (t.text.includes(match.text!) || match.text!.includes(t.text))) : undefined
      const t = named ?? timers[0]
      if (t) return { ...look, say: await say('timer_left', { left: spokenDuration(Math.max(0, (Date.parse(t.dueAt) - Date.now()) / 1000)) }) }
      const focus = robotId ? focusFor(robotId) : null
      if (focus) return { ...look, chest: 'focus', say: await say('focus_left', { left: spokenDuration(Math.max(0, (Date.parse(focus.endsAt) - Date.now()) / 1000)) }) }
      return { ...look, say: await say('timer_none') }
    }
    case 'timer_list': {
      const timers = robotId ? pendingReminders({ robotId, kind: 'timer' }) : []
      if (!timers.length) return { ...look, say: await say('timer_none') }
      return { ...look, say: await say('timer_list', { items: listWords(timers.map(timerLabel)) }) }
    }
    case 'timer_cancel': {
      if (!robotId) return { ...look, say: await say('timer_none') }
      const timers = pendingReminders({ robotId, kind: 'timer' })
      const which = match.target ?? 'next'
      const hit = which === 'all' ? timers : which === 'next' ? timers.slice(0, 1) : timers.filter((t) => t.text && (t.text.includes(which) || which.includes(t.text)))
      if (!hit.length) return { ...look, say: await say('timer_none') }
      if (!dry) for (const t of hit) cancelMatching(robotId, 'timer', t.text || 'next')
      return { ...look, say: await say('timer_cancel') }
    }

    // --- reminders and alarms ---
    case 'remind_set': {
      if (!match.when) return { ...look, expression: 'confused', chest: 'off', say: await say('remind_when') }
      const what = match.text || 'it\'s time'
      if (!dry) addReminder({ robotId, kind: 'reminder', text: what, dueAt: fromWallClock(match.when.at), repeat: match.when.repeat })
      // "In ten minutes" is answered the way it was asked, not as a time of day.
      const soon = match.when.inSeconds && match.when.inSeconds <= 3 * 3600 ? `in ${spokenDuration(match.when.inSeconds)}` : null
      return { ...look, say: await say('remind_set', { what, when: soon ?? whenWords(match.when.at, match.when.repeat) }) }
    }
    case 'remind_list': {
      const list = pendingReminders({ robotId, kind: 'reminder' })
      if (!list.length) return { ...look, say: await say('remind_none') }
      const items = listWords(list.slice(0, 5).map((r) => `${r.text} ${whenWords(toWallClock(new Date(r.dueAt)), r.repeat)}`))
      return { ...look, say: await say('remind_list', { count: countOf(list.length, 'reminder'), items }) }
    }
    case 'remind_cancel': {
      const pending = pendingReminders({ robotId, kind: 'reminder' })
      const which = match.target ?? 'next'
      const words = which.toLowerCase().split(/\s+/).filter((w) => w.length > 2)
      const hit = which === 'all' ? pending : which === 'next' ? pending.slice(0, 1) : pending.filter((r) => words.some((w) => r.text.toLowerCase().includes(w)))
      if (!hit.length) return { ...look, expression: 'confused', say: await say(pending.length ? 'remind_cancel_none' : 'remind_none') }
      if (!dry) cancelMatching(robotId, 'reminder', which)
      return { ...look, say: await say('remind_cancel', { what: hit.length > 2 ? countOf(hit.length, 'reminder') : listWords(hit.map((r) => r.text)), count: countOf(hit.length, 'reminder') }) }
    }
    case 'alarm_set': {
      if (!dry) addReminder({ robotId, kind: 'alarm', text: match.text ?? '', dueAt: fromWallClock(match.when!.at), repeat: match.when!.repeat })
      return { ...look, say: await say('alarm_set', { when: whenWords(match.when!.at, match.when!.repeat).replace(/^at /, '') }) }
    }
    case 'alarm_list': {
      const list = pendingReminders({ robotId, kind: 'alarm' })
      if (!list.length) return { ...look, say: await say('alarm_none') }
      return { ...look, say: await say('alarm_list', { items: listWords(list.slice(0, 5).map((r) => `${r.text ? `${r.text}, ` : ''}${whenWords(toWallClock(new Date(r.dueAt)), r.repeat).replace(/^at /, '')}`)), count: countOf(list.length, 'alarm') }) }
    }
    case 'alarm_cancel': {
      const list = pendingReminders({ robotId, kind: 'alarm' })
      if (!list.length) return { ...look, say: await say('alarm_none') }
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
      if (!events.length) return { ...look, say: await say('agenda_none', { when: offset ? 'tomorrow' : 'today' }) }
      return { ...look, say: await say('agenda', { when: offset ? 'Tomorrow' : 'Today', events: agendaWords(events) }) }
    }
    case 'next_event': {
      const next = nextEvent((await upcomingEvents()).events)
      if (!next) return { ...look, say: await say('next_none') }
      return { ...look, say: await say('next_event', { event: nextEventPhrase(next) }) }
    }
    case 'briefing':
      return { ...look, say: await briefingText(robotId, p), after: settings.clock.enabled && settings.weather.enabled ? 'weather' : undefined }
    case 'event_add': {
      if (!match.when) return { ...look, expression: 'confused', chest: 'off', say: await say('event_when') }
      const what = match.text || 'something'
      const when = match.when.assumedTime ? spokenWhen(match.when.at, wallNow()).replace(/ at .*$/, '').replace(/^at .*$/, 'today') : spokenWhen(match.when.at, wallNow())
      if (dry) return { ...look, say: await say('event_add', { what, when }) }
      const result = await addLocalEvent({ title: what.replace(/^./, (c) => c.toUpperCase()), start: fromWallClock(match.when.at), allDay: match.when.assumedTime })
      if (result.caldav !== 'off' && result.caldav !== 'ok') return { ...look, expression: 'confused', chest: 'warning', say: await say('event_failed', { what, when }) }
      return { ...look, say: await say('event_add', { what, when }) }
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
      const list = match.list ?? 'shopping'
      const items = splitItems(match.text ?? '')
      if (!dry) addListItems(list, items)
      return { ...look, say: await say('list_add', { what: listWords(items), list: listNames[list] }) }
    }
    case 'list_read': {
      const list = match.list ?? 'shopping'
      const items = listItems(list)
      if (!items.length) return { ...look, say: await say('list_empty', { list: listNames[list] }) }
      return { ...look, say: await say('list_read', { list: listNames[list], items: listWords(items.slice(0, 12).map((i) => i.text)), count: countOf(items.length, 'thing') }) }
    }
    case 'list_remove': {
      const lists = match.list ? [match.list] : ['shopping', 'todo']
      for (const list of lists) {
        const hit = matchListItems(listItems(list), match.text ?? '')
        if (!hit.length) continue
        if (!dry) removeFromList(list, match.text ?? '')
        // The last thing ticked off a to-do list is worth a little party.
        if (list === 'todo' && listItems(list).length === (dry ? hit.length : 0)) return { ...look, expression: 'excited', chest: 'check', gesture: 'cheer', say: await say('list_done', { what: listWords(hit.map((i) => i.text)), list: listNames[list] }) }
        return { ...look, say: await say('list_remove', { what: listWords(hit.map((i) => i.text)), list: listNames[list] }) }
      }
      return { ...look, expression: 'confused', chest: 'off', say: await say('list_remove_none', { list: listNames[lists[0]!] }) }
    }
    case 'list_clear': {
      const list = match.list ?? 'shopping'
      if (!dry) clearList(list)
      return { ...look, say: await say('list_clear', { list: listNames[list] }) }
    }
    case 'remember':
      if (!dry) addMemory(match.text ?? '')
      return { ...look, say: await say('remember', { what: match.text }) }
    case 'recall': {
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
      if (!dry) updateSection('voice', { volume })
      return { ...look, say: await say(match.key) }
    }
    case 'volume_set': {
      const volume = Math.max(0, Math.min(100, match.numbers![0]!))
      if (!dry) updateSection('voice', { volume })
      return { ...look, say: await say('volume_set', { percent: percentWords(volume) }) }
    }
    case 'brighter':
    case 'dimmer': {
      const step = match.key === 'brighter' ? 1 : -1
      if (!dry) {
        updateSection('face', { brightness: Math.max(5, Math.min(100, settings.face.brightness + step * 20)) })
        updateSection('chest', { brightness: Math.max(1, Math.min(100, settings.chest.brightness + step * 15)) })
      }
      return { ...look, say: await say(match.key) }
    }
    case 'brightness_set': {
      const n = Math.max(5, Math.min(100, match.numbers![0]!))
      if (!dry) {
        updateSection('face', { brightness: n })
        updateSection('chest', { brightness: Math.max(1, Math.round(n / 2)) })
      }
      return { ...look, say: await say('brightness_set', { percent: percentWords(n) }) }
    }
    case 'mute':
      if (!dry) updateSection('sound', { muted: true })
      return { ...look, say: await say('mute') }
    case 'unmute':
      if (!dry) updateSection('sound', { muted: false })
      return { ...look, say: await say('unmute') }
    case 'mode_soft':
    case 'mode_visual':
    case 'mode_normal': {
      if (!dry) {
        if (match.key === 'mode_normal') {
          updateSection('sound', { muted: false })
          if (robotId && focusFor(robotId)) await stopFocus(robotId)
        }
        await setSoundMode(match.key === 'mode_soft' ? 'soft' : match.key === 'mode_visual' ? 'visual' : 'normal')
      }
      return { ...look, say: await say(match.key) }
    }
    case 'mode_dnd': {
      if (!dry) await setSoundMode('dnd', match.seconds)
      return { ...look, say: match.seconds ? await say('mode_dnd_for', { duration: spokenDuration(match.seconds) }) : await say('mode_dnd') }
    }

    // --- focus ---
    case 'focus_start': {
      const seconds = match.seconds ?? settings.day.focusMinutes * 60
      if (!dry && robotId) await startFocus(robotId, seconds)
      return { ...look, say: await say('focus_start', { duration: spokenDuration(seconds) }) }
    }
    case 'focus_stop': {
      if (!robotId || !focusFor(robotId)) return { ...look, say: await say('focus_none') }
      if (!dry) await stopFocus(robotId)
      return { ...look, say: await say('focus_stop') }
    }

    // --- the robot ---
    case 'sleep': {
      let text = await say('sleep')
      if (settings.day.briefingCalendar) {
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
      return { ...look, say: await say('help', { commands: 'Ask me the time or the weather, set a timer or a reminder, ask what\'s on today, add things to the shopping list, or tell me to be quiet.' }) }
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
        if (robotId) updateRobot(robotId, { overrides: { ...robotOverrides(robotId), personality: next.id } })
        else updateSection('ai', { personality: next.id })
      }
      const bye = await say('switch', { persona: next.name })
      const hello = await line(next, 'hello', { ...baseVars(next, robotId) })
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
    case 'praise':
    case 'love':
    case 'thanks':
      if (robotId && !dry && match.key !== 'thanks') setFeeling(robotId, 'chuffed')
      return { ...look, say: await say(match.key) }
    case 'goodbye':
      return { ...look, say: await say('goodbye'), after: 'clock' }

    // --- showing off ---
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
      then.push([list.length + 0.5, { type: 'expression', name: 'excited', seconds: 4 }], [list.length + 0.5, { type: 'chest', name: 'sparkle', seconds: 4 } as Command])
      return { ...look, say: await say('count', { what: down ? `down from ${numberWords(n)}` : `to ${numberWords(n)}` }), then }
    }
    case 'breathe':
      return { ...look, say: await say('breathe'), then: [[0, { type: 'matrix', frames: framesToHex(breathFrames()), ms: 500, loops: 7, label: 'Breathing' }], [0, { type: 'expression', name: 'sleepy', seconds: 56 }], [57, { type: 'expression', name: 'happy', seconds: 4 }], [57, { type: 'chest', name: 'check', seconds: 4 } as Command]] }

    // --- stopwatch, dates, sums ---
    case 'stopwatch_start':
      if (!dry) kvSet(stopwatchKey(robotId), Date.now())
      return { ...look, say: await say('stopwatch_start') }
    case 'stopwatch_stop': {
      const since = kvGet<number | null>(stopwatchKey(robotId), null)
      if (!since) return { ...look, expression: 'confused', chest: 'off', say: await say('stopwatch_none') }
      const checking = /^(how|what|check|read)/i.test(heard.trim().replace(/^(hey|ok|okay|please)\s+/i, ''))
      if (!checking && !dry) kvSet(stopwatchKey(robotId), null)
      const seconds = Math.max(1, Math.round((Date.now() - since) / 1000))
      return { ...look, chest: checking ? 'timer' : look.chest, say: await say(checking ? 'stopwatch_check' : 'stopwatch_stop', { duration: spokenDuration(seconds) }) }
    }
    // --- handy answers ---
    case 'convert': {
      const c = JSON.parse(match.text ?? '{}') as { value: number; from: string; result: number; to: string }
      const whole = Number.isInteger(c.result) && c.result >= 0 && c.result <= 99
      return { ...look, chest: whole ? 'off' : look.chest, say: await say('convert', { what: `${sayNumber(c.value) ?? c.value} ${c.from}`, answer: `${sayNumber(c.result) ?? c.result} ${c.to}` }), then: whole ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(c.result)]), ms: 1000, loops: 0, seconds: 8, label: `${c.result} ${c.to}`.slice(0, 60) }]] : undefined }
    }
    case 'time_in': {
      const place = (match.target ?? '').replace(/^the /, 'the ')
      const there = zonedDate(cityZones[place])
      const here = wallNow()
      const days = Math.round((new Date(there.getFullYear(), there.getMonth(), there.getDate()).getTime() - new Date(here.getFullYear(), here.getMonth(), here.getDate()).getTime()) / 86_400_000)
      return { ...look, say: await say('time_in', { what: place.replace(/(^|[ -])(?!the )\w/g, (c) => c.toUpperCase()).replace(/^La$/, 'Los Angeles').replace(/^The Uk$/i, 'the UK'), time: spokenTime(there), day: days > 0 ? ', tomorrow' : days < 0 ? ', yesterday' : '' }) }
    }
    case 'moon': {
      const moon = moonOn()
      const until = (d: number) => (d < 0.8 ? 'tonight' : d < 1.5 ? 'tomorrow' : `in ${countOf(Math.round(d), 'day')}`)
      const summary = match.target === 'new' ? `The next new moon is ${until(moon.daysToNew)}.` : moon.phase === 'full' ? 'Have a look outside.' : `The next full moon is ${until(moon.daysToFull)}.`
      const robot = robotId ? safeRobot(robotId) : null
      return { ...look, say: await say('moon', { what: moon.phase, count: String(moon.lit), summary }), then: robot && modernFirmware(robot) ? [[0, { type: 'matrix', frames: framesToHex([moonFrame()]), ms: 1000, loops: 0, seconds: 10, label: `The moon: ${moon.phase}` }]] : undefined }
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
    case 'quiz_start': {
      const q = quiz[dry ? 0 : startQuiz(robotId).index]!
      return { ...look, say: await say('quiz_ask', { what: q.ask, a: q.options[0], b: q.options[1], c: q.options[2] }) }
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
          return { ...look, expression: 'excited', chest: 'sparkle', gesture: 'cheer', say: await say('guess_right', { count: numberWords(n), tries: countOf(g.tries, 'guess').replace('guesss', 'guesses') }) }
        }
        return { ...look, expression: 'wink', chest: 'off', say: await say(n < g.answer ? 'guess_higher' : 'guess_lower', { count: numberWords(n) }), then: [arrow(n < g.answer)] }
      }
      if (g.kind === 'quiz') {
        const q = quiz[g.index]!
        endGame(robotId)
        const right = match.numbers![0] === q.right
        const s = quizScore(right)
        const score = `${numberWords(s.right)} out of ${numberWords(s.total)}`
        return right ? { ...look, expression: 'excited', chest: 'check', gesture: 'cheer', say: await say('quiz_right', { answer: q.options[q.right], score }) } : { ...look, expression: 'sad', chest: 'off', say: await say('quiz_wrong', { answer: q.options[q.right], score }) }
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
    case 'story': {
      const s = pick(stories)
      return { ...look, say: await say('story', { title: s.title, summary: s.text }) }
    }

    // --- birthdays, water, a pinned countdown ---
    case 'birthday_add': {
      if (!match.when) return { ...look, expression: 'confused', chest: 'off', say: await say('birthday_bad') }
      const name = (match.text ?? '').replace(/(^|[ -])\w/g, (c) => c.toUpperCase())
      const at = match.when.at
      if (!dry) kvSet('birthdays', [...birthdays().filter((b) => b.name.toLowerCase() !== name.toLowerCase()), { name, month: at.getMonth() + 1, day: at.getDate() }].slice(-60))
      return { ...look, say: await say('birthday_add', { what: name, day: `the ${ordinal(at.getDate())} of ${monthName(at.getMonth())}` }) }
    }
    case 'water_add': {
      const key = `water:${todayKey()}`
      const add = match.numbers?.[0] ?? 1
      const count = kvGet<number>(key, 0) + (dry ? 0 : add)
      if (!dry && add) kvSet(key, count)
      const glasses = countOf(count, 'glass').replace('glasss', 'glasses')
      return { ...look, chest: 'drop', say: await say(!add ? 'water_count' : count === 8 ? 'water_goal' : 'water_add', { count: glasses }), then: count <= 99 ? [[1.5, { type: 'matrix', frames: framesToHex([numberFrame(count)]), ms: 1000, loops: 0, seconds: 6, label: `${count} glasses of water` }]] : undefined }
    }
    case 'countdown_pin': {
      if (match.target === 'off') {
        if (!dry) kvSet('countdown', null)
        return { ...look, chest: 'off', say: await say('countdown_off') }
      }
      let at = match.when?.at ?? null
      const raw = (match.text ?? '').trim()
      const person = /^(.+?)(?:'s|s') birthday$/.exec(raw)
      if (!at && person) {
        const b = birthdays().find((x) => x.name.toLowerCase() === person[1]!.toLowerCase())
        if (b) at = nextDate(b.month, b.day, wallNow())
      }
      if (!at && raw === 'my birthday' && settings.quirks.ownerBirthday) {
        const [mo, d] = settings.quirks.ownerBirthday.split('-').map(Number)
        at = nextDate(mo!, d!, wallNow())
      }
      const what = raw.replace(/^my /, 'your ').replace(/^./, (c) => c.toUpperCase())
      if (!at) return { ...look, expression: 'confused', chest: 'off', say: await say('days_until_unknown', { what: raw.replace(/^my /, 'your ') }) }
      const days = daysUntil(at)
      if (!dry) kvSet('countdown', { label: what, date: `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}` })
      return { ...look, say: await say('countdown_pin', { what, count: countOf(days, 'day') }), then: days <= 99 ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(days)]), ms: 1000, loops: 0, seconds: 8, label: `${days} days to ${what}`.slice(0, 60) }]] : undefined }
    }

    // --- music ---
    case 'music_play': {
      if (dry || !robotId) return { ...look, say: await say('music_play', { what: match.text || 'your liked songs', where: 'the kitchen speaker' }) }
      try {
        const { result: p, commands } = await holdingCommands(() => playMusic(robotId, match.text ?? ''))
        return { ...look, gesture: 'dance', say: await say(p.where === 'me' ? 'music_play_here' : 'music_play', { what: p.title, where: p.where }), then: commands.map((c) => [0.3, c]) }
      } catch (error) {
        if (!(error instanceof MusicError)) console.error('[music]', error)
        return { ...look, expression: 'confused', chest: 'off', gesture: 'none', say: await say('music_error', { reason: error instanceof MusicError ? error.message : 'Something went wrong with the music.' }) }
      }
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
      return { ...look, say: await say('music_what', { what: p.title }), then: robot && modernFirmware(robot) ? [[0, { type: 'matrix', frames: framesToHex(marqueeFrames(p.title).slice(0, 400)), ms: 75, loops: 1, label: `Now playing: ${p.title}`.slice(0, 60) }]] : undefined }
    }
    case 'music_volume': {
      const step = match.target === 'up' ? 15 : -15
      const to = dry ? 60 : await spotifyVolume(step).catch(() => null)
      if (to !== null) return { ...look, say: await say('music_volume', { count: String(to) }) }
      if (robotId && nowPlaying(robotId)) {
        const volume = Math.max(10, Math.min(100, settings.voice.volume + step))
        updateSection('voice', { volume })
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
      if (match.target === 'day') return { ...look, chest: 'sun', say: await say('daylight', { duration: spokenDuration(sun.daylightMinutes * 60), time: wall(sun.sunrise), until: wall(sun.sunset) }) }
      if (match.target === 'rise') return { ...look, chest: 'sun', say: await say('sunrise', { time: wall(sun.sunrise), day }) }
      return { ...look, chest: 'night', say: await say('sunset', { time: wall(sun.sunset), day }) }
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
      const theirs = /^(.+?)(?:'s|s') birthday$/.exec(raw)
      const known = theirs && birthdays().find((b) => b.name.toLowerCase() === theirs[1]!.toLowerCase())
      if (!at && known) at = nextDate(known.month, known.day, wallNow())
      if (!at) return { ...look, expression: 'confused', chest: 'off', say: await say(raw === 'my birthday' ? 'birthday_unknown' : 'days_until_unknown', { what: what.replace(/^my /, 'your ') }) }
      const today = wallNow()
      const days = Math.round((new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400_000)
      if (days <= 0) return { ...look, expression: 'excited', chest: 'sparkle', say: await say('days_until_today') }
      const count = days === 1 ? 'one day' : days % 7 === 0 && days >= 14 ? `${numberWords(days / 7)} weeks` : `${numberWords(days)} days`
      const then: Later[] = days <= 99 ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(days)]), ms: 1000, loops: 0, seconds: 6, label: `${days} days` }]] : []
      return { ...look, expression: days <= 7 ? 'excited' : look.expression, say: await say('days_until', { count, what: what.replace(/^my /, 'your ').replace(/^your birthday$/, robotId ? 'my birthday' : 'your birthday') }), then }
    }
    case 'sum': {
      const answer = sayNumber(match.result ?? NaN)
      if (!answer) return { ...look, expression: 'dizzy', chest: 'warning', say: await say('sum_unknown') }
      const n = match.result!
      const then: Later[] = Number.isInteger(n) && n >= 0 && n <= 99 ? [[0, { type: 'matrix', frames: framesToHex([numberFrame(n)]), ms: 1000, loops: 0, seconds: 6, label: `= ${n}` }]] : []
      return { ...look, expression: 'happy', say: await say('sum', { answer }), then }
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
      if (robotId && !dry && greetedNow(robotId) && settings.day.briefing === 'hello' && wallNow().getHours() >= 5 && wallNow().getHours() < 12 && firstToday('briefing')) {
        return { ...look, chest: 'calendar', say: await briefingText(robotId, p) }
      }
      // Still cross about being called names: a hello gets a huff until someone says sorry (or it wears off).
      if (robotId && feelingOf(robotId) === 'sulky') return { ...look, expression: 'angry', chest: 'sad', say: await say('sulking') }
      return { ...look, say: await say('hello') }
    }
    case 'coin':
      return { ...look, say: await say('coin', { result: Math.random() < 0.5 ? 'heads' : 'tails' }) }
    case 'dice':
      return { ...look, say: await say('dice', { result: numberWords(1 + Math.floor(Math.random() * 6)) }) }
    case 'pick_number': {
      const [lo = 1, hi = 10] = match.numbers ?? []
      return { ...look, say: await say('pick_number', { result: numberWords(lo + Math.floor(Math.random() * (hi - lo + 1))) }) }
    }
    case 'rps': {
      if (!match.text) return { ...look, expression: 'excited', say: await say('rps_ask') }
      const hands = ['rock', 'paper', 'scissors']
      const mine = pick(hands)
      const result = mine === match.text ? 'draw' : (hands.indexOf(match.text) - hands.indexOf(mine) + 3) % 3 === 1 ? 'win' : 'lose'
      return { ...look, expression: result === 'win' ? 'surprised' : result === 'lose' ? 'excited' : 'wink', say: await say(`rps_${result}`, { mine }) }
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
    case 'version':
    case 'update_self': {
      const robot = robotId ? safeRobot(robotId) : null
      // "0.10.0" is said "0 point 10".
      const spoken = (v: string) => v.replace(/\.0$/, '').split('.').join(' point ')
      const what = spoken(robot?.firmware && /^\d/.test(robot.firmware) ? robot.firmware : FIRMWARE_VERSION)
      const answer = spoken(FIRMWARE_VERSION)
      const state = robot ? updateState(robot) : 'current'
      if (state === 'cable') return { ...look, expression: 'sad', chest: 'warning', say: await say('version_cable', { what, answer }) }
      if (state !== 'wifi') return { ...look, expression: 'happy', say: await say('version_current', { what }) }
      if (match.key === 'version') return { ...look, say: await say('version_behind', { what, answer }) }
      // After the words: the update takes the robot's whole attention.
      if (robot && !dry) setTimeout(() => { try { startUpdate(getRobot(robot.id)) } catch (error) { problem('update', error) } }, 7000)
      return { ...look, say: await say('update_start', { answer }) }
    }
    case 'days_together':
      return { ...look, say: await say('days_together', { days: daysWords(robotId ? daysTogether(getRobot(robotId)) : 0) }) }
    default:
      return { ...look, say: await say(def.replies[0]!) }
  }
}

// --- things the AI asked for ----------------------------------------------------------------------

/** Carries out what the AI decided to do alongside its words: a reminder, a timer, a list item. */
async function runActions(robotId: string | null, actions: AiAction[]): Promise<void> {
  for (const a of actions.slice(0, 5)) {
    try {
      const at = a.when ? new Date(a.when) : null
      const due = at && !Number.isNaN(at.getTime()) ? fromWallClock(at) : a.minutes > 0 ? new Date(Date.now() + a.minutes * 60_000) : null
      if (a.type === 'reminder' && due && due.getTime() > Date.now() - 60_000) addReminder({ robotId, kind: 'reminder', text: a.text || 'it\'s time', dueAt: due, source: 'ai' })
      else if (a.type === 'alarm' && due) addReminder({ robotId, kind: 'alarm', text: a.text, dueAt: due, source: 'ai' })
      else if (a.type === 'timer' && a.minutes > 0 && robotId) addReminder({ robotId, kind: 'timer', text: a.text, dueAt: new Date(Date.now() + a.minutes * 60_000), seconds: Math.round(a.minutes * 60), source: 'ai' })
      else if (a.type === 'calendar_event' && due) await addLocalEvent({ title: a.text || 'Something', start: due, end: a.minutes > 0 ? new Date(due.getTime() + a.minutes * 60_000) : undefined, source: 'ai' })
      else if (a.type === 'shopping_add' && a.text) addListItems('shopping', splitItems(a.text))
      else if (a.type === 'todo_add' && a.text) addListItems('todo', [a.text])
      else if (a.type === 'remember' && a.text) addMemory(a.text)
    } catch (error) {
      console.error('[ai action]', a.type, error)
    }
  }
}

/** The reply to something heard (or typed in the portal). */
export async function respond(robotId: string | null, heard: string): Promise<RobotReply> {
  const settings = getSettings()
  const p = await personalityFor(robotId)
  const names = (await listPersonalities()).map((x) => x.name)
  // Talking to it shows you noticed: whatever was ringing stops.
  if (robotId) acknowledge(robotId)
  // A command of your own comes first, so you can replace a built-in one.
  const own = activeGame(robotId) ? null : matchOwn(heard)
  if (own) {
    const r = await runOwn(own)
    const spoken = speechify(r.say, { gestures: gestureKeys, maxSentences: 6 })
    return { heard, say: spoken.text, expression: r.expression, chest: r.chest, gesture: r.gesture, source: 'command', command: 'own', personality: p.id }
  }
  let match = matchCommand(heard, settings.ai.robotName, names, wallNow())
  // "I'm back" to a robot on guard ends the watch (and gets the report), whatever else it could mean.
  if (robotId && guarding(robotId) && /^(i'?m|i am) (back|here|home)( now)?$/.test(normalizeHeard(heard, settings.ai.robotName))) match = { key: 'guard_stop' }
  // In the middle of a game, a number, a letter or a guess is an answer, not something new.
  const game = activeGame(robotId)
  if (game) {
    const said = normalizeHeard(heard, settings.ai.robotName).replace(/^(?:is it|it'?s|i guess|i say|i think|maybe|how about|what about|i'?ll say) /, '').replace(/^(?:an? |the )/, '')
    const stops = match && ['stop', 'sleep', 'goodbye', 'mute', 'music_stop'].includes(match.key)
    if (stops) endGame(robotId)
    else if (game.kind === 'guess' && numberOf(said) !== null) match = { key: 'game_answer', numbers: [numberOf(said)!] }
    else if (game.kind === 'quiz' && quizChoice(game.index, heard) !== null && (!match || match.key !== 'quiz_start')) match = { key: 'game_answer', numbers: [quizChoice(game.index, heard)!] }
    else if (game.kind === 'riddle' && (!match || match.key === 'repeat') && (givesUp(said) || said.split(' ').length <= 6)) match = match?.key === 'repeat' ? match : { key: 'game_answer', text: said, target: givesUp(said) ? 'give_up' : undefined }
  }
  // "Remind me to call mum when I'm back from lunch": no time the fixed rules understand, so the AI gets a go.
  if (match && (match.key === 'remind_set' || match.key === 'event_add') && !match.when && settings.ai.provider !== 'none') match = null

  if (match) {
    const r = await runCommand(match, heard, { robotId, p, dry: false })
    const spoken = speechify(r.say, { gestures: gestureKeys, maxSentences: match.key === 'briefing' || match.key === 'story' || match.key === 'hello' ? 10 : 6 })
    // What follows the words waits until they have been said (about 70 ms a letter, plus the time to make the voice).
    if (robotId && r.then?.length) {
      const robot = getRobot(robotId)
      const wait = 2000 + spoken.text.length * 70
      for (const [at, c] of r.then) {
        if (c.type === 'matrix' && !modernFirmware(robot)) continue
        setTimeout(() => queueCommand(robotId, c, 'system'), wait + at * 1000)
      }
    }
    return {
      heard,
      say: spoken.text,
      expression: r.expression,
      chest: r.chest,
      gesture: r.gesture !== 'none' ? r.gesture : spoken.gesture ?? 'none',
      source: 'command',
      command: match.key,
      personality: r.personality ?? p.id,
      after: r.after,
    }
  }

  if (settings.ai.provider === 'none') {
    return { heard, say: speechify(await line(p, 'brain_off', baseVars(p, robotId))).text, expression: 'sleepy', chest: 'warning', gesture: 'none', source: 'system', personality: p.id }
  }
  const notes = [settings.ai.persona, robotId ? robotOverrides(robotId).persona ?? '' : '']
  try {
    const { actions, ...reply } = await askAi(robotId, heard, { personality: p, notes })
    await runActions(robotId, actions)
    return { heard, ...reply, source: 'ai', personality: p.id }
  } catch (error) {
    const message = (error as { statusMessage?: string }).statusMessage
    // A problem the owner can fix (no key, wrong key) is said plainly; anything else in character.
    const say = message && /key|portal/i.test(message) ? message : speechify(await line(p, 'error', baseVars(p, robotId))).text
    return { heard, say, expression: 'sad', chest: 'warning', gesture: 'droop', source: 'system', personality: p.id }
  }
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
  a: 'Venus',
  b: 'Mercury',
  c: 'Mars',
  score: 'three out of four',
  tries: 'five guesses',
  title: 'The Brave Little Screw',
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
}

/** Every reply key filled in for one personality, for the cheat sheet. */
export async function sampleReplies(personalityId: string) {
  const p = await getPersonality(personalityId)
  const vars = { ...baseVars(p, null), ...sampleVars }
  const out: Record<string, { lines: string[]; fromPico: boolean }> = {}
  const pico = await getPersonality('pico')
  for (const key of allReplyKeys) {
    const own = p.replies[key]
    const lines = own?.length ? own : defaultReplies[key] ?? pico.replies[key] ?? []
    const v = key === 'dice' ? { ...vars, result: 'four' } : vars
    out[key] = { lines: lines.map((l) => speechify(fillTemplate(l, v)).text), fromPico: !own?.length }
  }
  return { personality: p, replies: out }
}

/**
 * Works out the answer to something a robot heard, makes its voice and logs the exchange. A muted
 * robot gets no sound: the words scroll across its chest instead.
 */
export async function replyToRobot(robotId: string, heard: string, playRate = 16000, started = Date.now()) {
  const wasMuted = getSettings().sound.muted
  const reply = heard ? await respond(robotId, heard) : await didntCatch(robotId)
  // "Mute" is still answered out loud, and so is "unmute".
  const silent = wasMuted && getSettings().sound.muted
  const audio = silent ? null : await speechForRobot(reply.say, await voiceFor(robotId), playRate).catch(() => null)
  if (heard) saveConversation(robotId, heard, reply.say, reply.expression, Date.now() - started, reply.command ?? 'ai')
  if (silent && reply.say && modernFirmware(getRobot(robotId))) {
    queueCommand(robotId, { type: 'matrix', frames: framesToHex(marqueeFrames(reply.say)), ms: 75, loops: 1, label: `"${reply.say.slice(0, 40)}"` }, 'system')
  }
  return { ...reply, audio }
}

/** What the robot would say to a phrase, without doing anything (the cheat sheet's "try it" box). */
export async function previewReply(text: string, personalityId?: string) {
  const settings = getSettings()
  const p = await getPersonality(personalityId || settings.ai.personality)
  const all = await listPersonalities()
  const own = matchOwn(text)
  if (own) return { command: 'own', title: `Your own: “${own.phrases[0]}”`, heard: text, say: (await runOwn(own, true)).say, personality: p.name }
  const match = matchCommand(text, settings.ai.robotName, all.map((x) => x.name), wallNow())
  if (!match) return { command: null, heard: text, say: null, note: 'Not a built-in command, so the AI answers this one, in character.' }
  const def = voiceCommands.find((c) => c.key === match.key)!
  if ((match.key === 'remind_set' || match.key === 'event_add') && !match.when && settings.ai.provider !== 'none') {
    return { command: null, heard: text, say: null, note: `Sounds like "${def.title}", but without a time I understand, so the AI works out the rest.` }
  }
  const r = await runCommand(match, text, { robotId: null, p, dry: true })
  return { command: match.key, title: def.title, heard: text, say: speechify(r.say, { gestures: gestureKeys, maxSentences: 10 }).text, personality: p.name }
}

/**
 * A sentence typed in the portal as if it was said to this robot. Everything happens for real: the
 * timer starts, the reminder is kept, and the robot answers out loud (or on its chest, when muted).
 */
export async function tellRobot(robotId: string, text: string) {
  const started = Date.now()
  const wasMuted = getSettings().sound.muted
  const reply = await respond(robotId, text)
  const silent = wasMuted && getSettings().sound.muted
  const robot = getRobot(robotId)
  const say = queueCommand(robotId, { type: 'say', text: reply.say.slice(0, 1000) || '...', expression: reply.expression as ExpressionKey, chest: reply.chest, gesture: reply.gesture as GestureKey }, 'portal')
  if (!silent) {
    const clip = await speechForRobot(reply.say, await voiceFor(robotId)).catch(() => null)
    if (clip) setCommandAudio(say.id, clip)
  } else if (reply.say && modernFirmware(robot)) {
    queueCommand(robotId, { type: 'matrix', frames: framesToHex(marqueeFrames(reply.say)), ms: 75, loops: 1, label: `"${reply.say.slice(0, 40)}"` }, 'system')
  }
  if (reply.after === 'sleep') queueCommand(robotId, { type: 'sleep' }, 'system')
  else if (reply.after === 'clock') queueCommand(robotId, { type: 'clock', on: true, seconds: 10 }, 'system')
  else if (reply.after === 'weather' && modernFirmware(robot)) queueCommand(robotId, { type: 'clock', on: true, seconds: 12, face: 'weather' }, 'system')
  saveConversation(robotId, text, reply.say, reply.expression, Date.now() - started, reply.command ?? 'ai')
  return { ...reply, ms: Date.now() - started, silent }
}
