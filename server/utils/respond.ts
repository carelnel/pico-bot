// What the robot says back to someone: a built-in voice command when the words are one (fast, no AI),
// otherwise the AI, in character. Both robots and the portal's "Talk to it" box come through here.
import type { CommandMatch } from '../../shared/commands'
import { allReplyKeys, matchCommand, numberWords, samePersonality, splitItems, spokenDuration, spokenTime, voiceCommands } from '../../shared/commands'
import { zonedDate } from '../../shared/clock'
import type { ExpressionKey, GestureKey } from '../../shared/face'
import { gestureKeys } from '../../shared/face'
import { framesToHex, marqueeFrames } from '../../shared/marquee'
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
import { daysTogether, daysWords, greetedNow, moodFor } from './quirks'
import { addListItems, addMemory, addReminder, cancelMatching, cancelReminder, clearList, forgetMemories, fromWallClock, lastFired, listItems, listNames, memories, pendingReminders, removeFromList, toWallClock } from './reminders'
import { getRobot, queueCommand, robotOverrides, saveConversation, updateRobot } from './robots'
import { getSettings, timeZone, updateSection } from './settings'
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

type Outcome = Omit<RobotReply, 'heard' | 'source' | 'personality'> & { personality?: string }

interface Ctx {
  robotId: string | null
  p: Personality
  /** The cheat sheet's "try it": say what would happen, change nothing. */
  dry: boolean
}

const wallNow = () => zonedDate(timeZone())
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
  const def = voiceCommands.find((c) => c.key === match.key)!
  const look = { expression: def.expression, chest: def.chest, gesture: def.gesture ?? 'none' }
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
      const minutes = settings.day.snoozeMinutes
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
        const words = (match.text ?? '').toLowerCase().split(/\s+/).filter((w) => w.length > 2)
        const hit = listItems(list).filter((i) => i.text.toLowerCase() === (match.text ?? '').toLowerCase() || words.some((w) => i.text.toLowerCase().includes(w)))
        if (!hit.length) continue
        if (!dry) removeFromList(list, match.text ?? '')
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

    // --- fun and chat ---
    case 'hello': {
      // The first hello of the morning can bring the day's briefing with it.
      if (robotId && !dry && greetedNow(robotId) && settings.day.briefing === 'hello' && wallNow().getHours() >= 5 && wallNow().getHours() < 12 && firstToday('briefing')) {
        return { ...look, chest: 'calendar', say: await briefingText(robotId, p) }
      }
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
  let match = matchCommand(heard, settings.ai.robotName, names, wallNow())
  // "Remind me to call mum when I'm back from lunch": no time the fixed rules understand, so the AI gets a go.
  if (match && (match.key === 'remind_set' || match.key === 'event_add') && !match.when && settings.ai.provider !== 'none') match = null

  if (match) {
    const r = await runCommand(match, heard, { robotId, p, dry: false })
    const spoken = speechify(r.say, { gestures: gestureKeys, maxSentences: match.key === 'briefing' || match.key === 'hello' ? 10 : 6 })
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
    return { heard, say, expression: 'sad', chest: 'warning', gesture: 'none', source: 'system', personality: p.id }
  }
}

/** "Didn't catch that", in character. */
export async function didntCatch(robotId: string | null): Promise<RobotReply> {
  const p = await personalityFor(robotId)
  return { heard: '', say: speechify(await line(p, 'didnt_catch', baseVars(p, robotId))).text || 'Sorry, I didn\'t catch that.', expression: 'sad', chest: 'off', gesture: 'none', source: 'system', personality: p.id }
}

/** Example values for every placeholder, for the cheat sheet. */
const sampleVars: Vars = {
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
  if (heard) saveConversation(robotId, heard, reply.say, reply.expression, Date.now() - started)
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
  saveConversation(robotId, text, reply.say, reply.expression, Date.now() - started)
  return { ...reply, ms: Date.now() - started, silent }
}
