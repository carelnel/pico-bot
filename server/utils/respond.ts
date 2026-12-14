// What the robot says back to someone: a built-in voice command when the words are one (fast, no AI),
// otherwise the AI, in character. Both robots and the portal's "Talk to it" box come through here.
import type { CommandMatch } from '../../shared/commands'
import { greetingFor, matchCommand, numberWords, samePersonality, spokenDate, spokenDuration, spokenTime, voiceCommands } from '../../shared/commands'
import type { Personality } from '../../shared/personality'
import { fillTemplate, speechify } from '../../shared/personality'
import { gestureKeys } from '../../shared/face'
import { askAi } from './ai'
import { getPersonality, listPersonalities } from './personality'
import { conversations, queueCommand, robotOverrides, saveConversation, updateRobot } from './robots'
import { zonedDate } from '../../shared/clock'
import { getSettings, timeZone, updateSection } from './settings'
import { setCommandAudio, speechForRobot } from './speech'
import { getWeather } from './weather'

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
  /** Something to do after speaking. */
  after?: 'sleep' | 'clock'
}

/** The personality a robot uses: its own, or the shared one. */
export async function personalityFor(robotId: string | null): Promise<Personality> {
  const settings = getSettings()
  const own = robotId ? robotOverrides(robotId).personality : undefined
  return getPersonality(own || settings.ai.personality)
}

/** The voice a reply is spoken in: the robot's own, else the personality's suggestion, else the shared one. */
export async function voiceFor(robotId: string | null, personality?: Personality) {
  const settings = getSettings()
  const overrides = robotId ? robotOverrides(robotId) : {}
  const p = personality ?? (await personalityFor(robotId))
  return {
    voice: overrides.ttsVoice || p.voice || settings.voice.ttsVoice,
    speaker: overrides.speaker ?? (p.voice && !overrides.ttsVoice ? 0 : settings.voice.speaker),
    speed: Math.min(2, Math.max(0.5, settings.voice.speed * (p.speed ?? 1))),
  }
}

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]!

/** A line from the personality, or from Pico when this one has no line for it. */
async function line(p: Personality, key: string, vars: Record<string, string | number | undefined>): Promise<string> {
  let options = p.replies[key]
  if (!options?.length) options = (await getPersonality('pico')).replies[key]
  if (!options?.length) return ''
  return fillTemplate(pick(options), vars)
}

function baseVars(p: Personality, robotId: string | null) {
  const settings = getSettings()
  const { ai } = settings
  const now = zonedDate(timeZone(settings))
  return {
    name: ai.robotName,
    owner: ai.ownerName || p.owner,
    greeting: greetingFor(now),
    time: spokenTime(now),
    date: spokenDate(now),
    persona: p.name,
    last: robotId ? conversations(robotId, 1)[0]?.reply : undefined,
  }
}

async function weatherSentence(): Promise<{ text: string; icon: string } | null> {
  const report = await getWeather().catch(() => null)
  if (!report) return null
  const deg = (n: number) => `${numberWords(n)} degrees`
  const now = report.current
  const today = report.days[0]
  let text = `It's ${deg(now.temperature)} and ${now.text}`
  if (Math.abs(now.feelsLike - now.temperature) >= 3) text += `, feels more like ${numberWords(now.feelsLike)}`
  text += '.'
  if (today) {
    text += ` Today, ${numberWords(today.min)} to ${numberWords(today.max)}`
    text += today.rainChance >= 30 ? `, with a ${numberWords(Math.round(today.rainChance / 10) * 10)} percent chance of rain.` : ', and it should stay dry.'
  }
  return { text, icon: now.icon }
}

// --- timers ---------------------------------------------------------------------------------------
// One per robot, kept in memory: a restart of the server forgets them.

const timers = new Map<string, { endsAt: number; seconds: number; handle: ReturnType<typeof setTimeout> }>()

export function timerFor(robotId: string) {
  const t = timers.get(robotId)
  return t ? { endsAt: new Date(t.endsAt).toISOString(), secondsLeft: Math.max(0, Math.round((t.endsAt - Date.now()) / 1000)), seconds: t.seconds } : null
}

export function cancelTimer(robotId: string): boolean {
  const t = timers.get(robotId)
  if (!t) return false
  clearTimeout(t.handle)
  timers.delete(robotId)
  return true
}

export function startTimer(robotId: string, seconds: number): void {
  cancelTimer(robotId)
  const handle = setTimeout(() => {
    timers.delete(robotId)
    void timerDone(robotId).catch((error) => console.error('[timer]', error))
  }, seconds * 1000)
  timers.set(robotId, { endsAt: Date.now() + seconds * 1000, seconds, handle })
}

async function timerDone(robotId: string) {
  const p = await personalityFor(robotId)
  const text = speechify(await line(p, 'timer_done', baseVars(p, robotId))).text || 'Your timer is done!'
  const record = queueCommand(robotId, { type: 'say', text, expression: 'surprised', chest: 'notification', gesture: 'flap' }, 'system')
  try {
    setCommandAudio(record.id, await speechForRobot(text, await voiceFor(robotId, p)))
  } catch {
    // No speech service: the robot still shows the words.
  }
}

// --- the commands ---------------------------------------------------------------------------------

async function runCommand(match: CommandMatch, heard: string, robotId: string | null, p: Personality): Promise<Omit<RobotReply, 'heard' | 'source' | 'personality'> & { personality?: string }> {
  const def = voiceCommands.find((c) => c.key === match.key)!
  const look = { expression: def.expression, chest: def.chest, gesture: def.gesture ?? 'none' }
  const vars: Record<string, string | number | undefined> = baseVars(p, robotId)
  // Answer "good morning" with good morning, whatever the clock says.
  const greeted = /good (morning|afternoon|evening)/i.exec(heard)
  if (greeted) vars.greeting = `Good ${greeted[1]!.toLowerCase()}`
  const say = async (key: string, extra: Record<string, string | number | undefined> = {}) => line(p, key, { ...vars, ...extra })

  switch (match.key) {
    case 'weather': {
      const w = await weatherSentence()
      if (!w) return { ...look, expression: 'thinking', chest: 'cloud', say: await say('weather_off') }
      return { ...look, chest: w.icon, say: await say('weather', { weather: w.text }) }
    }
    case 'timer_set': {
      if (!robotId) return { ...look, say: `${await say('timer_set', { duration: spokenDuration(match.seconds!) })} (In the portal this is pretend: timers run on robots.)` }
      startTimer(robotId, match.seconds!)
      return { ...look, say: await say('timer_set', { duration: spokenDuration(match.seconds!) }) }
    }
    case 'timer_left': {
      const t = robotId ? timerFor(robotId) : null
      if (!t) return { ...look, say: await say('timer_none') }
      return { ...look, say: await say('timer_left', { left: spokenDuration(t.secondsLeft) }) }
    }
    case 'timer_cancel': {
      if (!robotId || !cancelTimer(robotId)) return { ...look, say: await say('timer_none') }
      return { ...look, say: await say('timer_cancel') }
    }
    case 'volume_up':
    case 'volume_down': {
      const { voice } = getSettings()
      const volume = Math.max(10, Math.min(100, voice.volume + (match.key === 'volume_up' ? 15 : -15)))
      updateSection('voice', { volume })
      return { ...look, say: await say(match.key) }
    }
    case 'sleep':
      return { ...look, say: await say('sleep'), after: 'sleep' }
    case 'time':
    case 'date':
      // Say it, then show the clock face for a few seconds.
      return { ...look, say: await say(match.key), after: getSettings().clock.enabled ? 'clock' : undefined }
    case 'coin':
      return { ...look, say: await say('coin', { result: Math.random() < 0.5 ? 'heads' : 'tails' }) }
    case 'dice':
      return { ...look, say: await say('dice', { result: numberWords(1 + Math.floor(Math.random() * 6)) }) }
    case 'repeat':
      return { ...look, say: vars.last ? await say('repeat') : await say('repeat_none') }
    case 'help':
      return { ...look, say: await say('help', { commands: 'Ask me the time or the weather, set a timer, flip a coin, ask for a joke, or tell me to go to sleep.' }) }
    case 'switch': {
      const all = await listPersonalities()
      let next: Personality | undefined
      if (match.target === 'next') {
        const i = all.findIndex((x) => x.id === p.id)
        next = all[(i + 1) % all.length]
      } else {
        next = all.find((x) => samePersonality(x.name, match.target ?? '') || x.id === match.target)
      }
      if (!next) return { ...look, expression: 'thinking', gesture: 'none', say: await say('switch_unknown', { personas: listNames(all.map((x) => x.name)) }) }
      if (robotId) {
        updateRobot(robotId, { overrides: { ...robotOverrides(robotId), personality: next.id } })
      } else {
        updateSection('ai', { personality: next.id })
      }
      const bye = await say('switch', { persona: next.name })
      const hello = await line(next, 'hello', { ...baseVars(next, robotId) })
      return { ...look, say: `${bye} ${hello}`.trim(), personality: next.id }
    }
    default:
      return { ...look, say: await say(def.replies[0]!) }
  }
}

const listNames = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0] ?? '')

/** The reply to something heard (or typed in the portal). */
export async function respond(robotId: string | null, heard: string): Promise<RobotReply> {
  const settings = getSettings()
  const p = await personalityFor(robotId)
  const names = (await listPersonalities()).map((x) => x.name)
  const match = matchCommand(heard, settings.ai.robotName, names)

  if (match) {
    const r = await runCommand(match, heard, robotId, p)
    const spoken = speechify(r.say, { gestures: gestureKeys, maxSentences: 6 })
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
    const reply = await askAi(robotId, heard, { personality: p, notes })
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

/** Every reply key filled in for one personality, for the cheat sheet. */
export async function sampleReplies(personalityId: string) {
  const p = await getPersonality(personalityId)
  const vars = {
    ...baseVars(p, null),
    weather: 'It\'s twenty-two degrees and partly cloudy.',
    duration: 'five minutes',
    left: 'three minutes',
    result: 'heads',
    last: 'It\'s twenty past three.',
    persona: 'Grumble',
    personas: 'Pico, Grumble or Moss',
    commands: 'Ask me the time or the weather, set a timer, flip a coin, ask for a joke, or tell me to go to sleep.',
  }
  const out: Record<string, { lines: string[]; fromPico: boolean }> = {}
  const pico = await getPersonality('pico')
  for (const key of new Set([...voiceCommands.flatMap((c) => c.replies), 'didnt_catch', 'brain_off', 'error'])) {
    const own = p.replies[key]
    const lines = own?.length ? own : pico.replies[key] ?? []
    const v = key === 'dice' ? { ...vars, result: 'four' } : vars
    out[key] = { lines: lines.map((l) => speechify(fillTemplate(l, v)).text), fromPico: !own?.length }
  }
  return { personality: p, replies: out }
}

/** Works out the answer to something a robot heard, makes its voice and logs the exchange. */
export async function replyToRobot(robotId: string, heard: string, playRate = 16000, started = Date.now()) {
  const reply = heard ? await respond(robotId, heard) : await didntCatch(robotId)
  const audio = await speechForRobot(reply.say, await voiceFor(robotId), playRate).catch(() => null)
  if (heard) saveConversation(robotId, heard, reply.say, reply.expression, Date.now() - started)
  return { ...reply, audio }
}

/** What the robot would say to a phrase, without doing anything (the cheat sheet's "try it" box). */
export async function previewReply(text: string, personalityId?: string) {
  const settings = getSettings()
  const p = await getPersonality(personalityId || settings.ai.personality)
  const all = await listPersonalities()
  const match = matchCommand(text, settings.ai.robotName, all.map((x) => x.name))
  if (!match) return { command: null, heard: text, say: null, note: 'Not a built-in command, so the AI answers this one, in character.' }
  const def = voiceCommands.find((c) => c.key === match.key)!
  const { replies } = await sampleReplies(p.id)
  let key = def.replies[0]!
  const vars: Record<string, string> = {}
  if (match.key === 'timer_set') vars.duration = spokenDuration(match.seconds!)
  if (match.key === 'switch') {
    const next = match.target === 'next' ? undefined : all.find((x) => samePersonality(x.name, match.target ?? ''))
    if (match.target !== 'next' && !next) key = 'switch_unknown'
    vars.persona = next?.name ?? 'the next one'
  }
  const options = p.replies[key]?.length ? p.replies[key]! : (await getPersonality('pico')).replies[key] ?? []
  const say = options.length ? speechify(fillTemplate(pick(options), { ...baseVars(p, null), weather: 'It\'s twenty-two degrees and partly cloudy.', result: 'heads', left: 'three minutes', last: 'It\'s twenty past three.', personas: all.map((x) => x.name).join(', '), commands: 'Ask me the time or the weather, set a timer…', ...vars })).text : replies[key]?.lines[0]
  return { command: match.key, title: def.title, heard: text, say, personality: p.name }
}
