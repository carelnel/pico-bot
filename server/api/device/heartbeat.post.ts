import { heartbeatSchema } from '../../../shared/protocol'
import { eyesFor } from '../../../shared/look'
import { focusing, wakeLightFor } from '../../utils/day'
import { onBackOnline, onPresence, onRobotEvent, restingLook } from '../../utils/quirks'
import { authenticateRobot, finishCommand, logEvent, returnCommands, takeCommands, touchRobot } from '../../utils/robots'
import { clockTime } from '../../../shared/clock'
import { POLL_MS, robotConfig, settingsFor, timeZone, updateSection } from '../../utils/settings'
import { commandAudio } from '../../utils/speech'
import { buttonPending, onButton } from '../../utils/buttons'
import { onMusicEnd, onMusicTouch } from '../../utils/music'
import { deliverSong } from '../../utils/songs'
import { deliverTicker } from '../../utils/ticker'
import { interruptRobot } from '../../utils/respond'
import { robotWeatherNow } from '../../utils/weather'
import { checkUpdate, onHealth, report, setUpdate, updateOf } from '../../utils/diagnostics'
import { countHeartbeat, tally } from '../../utils/stats'
import { onEventHook } from '../../utils/hooks'
import { viaDoor } from '../../utils/door'
import { SHOW_POLL_MS, performing, showOnDone, showOnHeartbeat } from '../../utils/perform'
import { stopBanter } from '../../utils/banter'
import { demoFor, noteAway, noteDemo } from '../../utils/demo'
import { writeDiary } from '../../utils/ai'
import { isVirtual, virtualSessionOk } from '../../utils/virtual'

// Every couple of seconds: the robot says how it is, hands in the results of earlier commands, and
// gets new ones (and its settings, when they changed).
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  // A virtual robot has one body at a time: the page that started last. An older one is told to stop.
  const virtual = isVirtual(robot.id)
  if (virtual && !virtualSessionOk(robot.id, getHeader(event, 'x-virtual-session'))) throw createError({ statusCode: 409, statusMessage: 'This virtual robot is now running in another window.' })
  const body = heartbeatSchema.safeParse((await readBody(event)) ?? {})
  if (!body.success) throw createError({ statusCode: 400, statusMessage: `That heartbeat isn't valid: ${body.error.issues[0]?.message}` })
  const { state, done, events, configVersion } = body.data
  for (const d of done ?? []) {
    finishCommand(robot.id, d.id, d.ok, d.error ?? undefined)
    // A step of a story or a stretch is over: the next one may go out.
    showOnDone(robot.id, d.id, d.ok)
    // An update that didn't work says why; one that did is confirmed when the new version reports in.
    const u = updateOf(robot.id)
    if (u && u.commandId === d.id) {
      if (!d.ok) {
        setUpdate(robot.id, { ...u, state: 'failed', error: d.error ?? 'The robot could not fetch the files.', finishedAt: new Date().toISOString() })
        report('error', `${robot.name}'s update to ${u.version} failed`, d.error ?? null, robot.id)
      } else setUpdate(robot.id, { ...u, state: 'restarting', step: u.total })
    }
  }
  // A browser tab is no measure of a robot's health (a tab in the background checks in late), and it has nothing to update.
  if (!virtual) {
    onHealth(robot, state, POLL_MS)
    countHeartbeat(robot.id, state)
    checkUpdate(robot, state?.firmware)
  }
  for (const e of events ?? []) logEvent(robot.id, e.type, e.detail ?? undefined)
  // A tap on either one ends the chat two robots are having.
  if (events?.some((e) => e.type === 'touch' || e.type === 'press')) stopBanter(robot.id)
  // A tap or the talk button stops whatever is ringing, and may get a hello out of it.
  // (A touch button on its base has its own say in that: it silences what rings, or does what it is set to.)
  for (const e of events ?? []) {
    if (e.type === 'press') void onButton(robot, e.detail ?? '').catch((error) => console.error('[button]', error))
    else void onRobotEvent(robot, e.type).catch((error) => console.error('[robot event]', error))
  }
  for (const e of events ?? []) {
    if (e.type === 'touch') tally(robot.id, 'pats')
    else if (e.type === 'volume') tally(robot.id, 'knob')
    else if (e.type === 'presence' && e.detail === '1') tally(robot.id, 'arrivals')
    // Something the robot thought worth writing down: Wi-Fi lost and found, a sound that would not play.
    else if (e.type === 'log') {
      const [title = '', ...rest] = (e.detail ?? '').split('|')
      // What a self-test found is asked for, so every one is kept; "all fine" is news, not a problem.
      const test = /^(Self-test|Check-up)\b/.test(title)
      report(/^(Self-test|Check-up)$/.test(title) ? 'info' : 'warn', `${robot.name}: ${title}`, rest.join('|') || null, robot.id, 'robot', test)
    }
    onEventHook(robot, e.type, e.detail ?? undefined)
    // Stopped mid-sentence (the talk button, a touch, the knob): the rest of the reply is dropped.
    if (e.type === 'interrupt') interruptRobot(robot.id, e.detail ? Number(e.detail) : undefined)
    if (e.type === 'music_end') onMusicEnd(robot.id)
    else if (e.type === 'touch') onMusicTouch(robot.id)
    else if (e.type === 'presence') void onPresence(robot, e.detail === '1').catch((error) => console.error('[presence]', error))
    else if (e.type === 'volume') {
      // The knob on the robot: its volume and mute become its settings, so the portal and the voice agree.
      const [level, muted] = (e.detail ?? '').split(',').map(Number)
      const now = settingsFor(robot.id)
      if (Number.isFinite(level) && level !== now.voice.volume) updateSection('voice', { volume: Math.max(0, Math.min(100, Math.round(level!))) }, robot.id)
      if ((muted === 1) !== now.sound.muted) updateSection('sound', { muted: muted === 1 }, robot.id)
    }
  }
  if (!robot.online) onBackOnline(robot)
  // Someone walking away is not the robot being used.
  // How it came in is this server's to say, not the robot's: through the door means encrypted, and
  // only through the door can it be away (another tunnel than Funnel carries no mark, so there its word counts).
  const door = viaDoor(event)
  const link = !door ? 'home' : door.away || state?.link === 'away' ? 'away' : 'door'
  touchRobot(robot.id, state ? { ...state, secure: Boolean(door), link } : state, getRequestIP(event, { xForwardedFor: true }), Boolean(events?.some((e) => !(e.type === 'presence' && e.detail !== '1'))))
  // Away from home, or the Demo page's switch: it is among other people (server/utils/demo.ts).
  const seenNow = { id: robot.id, state: { ...robot.state, link } }
  const settings = settingsFor(robot.id)
  noteAway(robot.id, link)
  // What was said before the demo still gets its diary line; what is said during it never does.
  if (noteDemo(seenNow, settings) === 'began' && settings.demo.hide.memory) void writeDiary(robot.id, true).catch(() => null)
  const config = robotConfig(settings, { demo: demoFor(seenNow, settings).on, focus: focusing(robot.id), ...restingLook(robot), bright: wakeLightFor(robot.id), converses: Boolean(robot.capabilities.talk) })
  // A story or a stretch in progress hands over its next step here.
  await showOnHeartbeat(robot.id, state?.mode).catch((error) => console.error('[show]', error))
  const taken = takeCommands(robot.id, demoFor(seenNow, settings).on)
  // The robot gave up on this check-in (its connection is gone): what was taken for it goes back
  // on the list for the next one, instead of being sent into thin air.
  if (taken.length && (event.node.req.socket?.destroyed || event.node.res.destroyed)) {
    returnCommands(robot.id, taken.map((c) => c.id))
    return { commands: [] }
  }
  const commands = taken.map((c) => ({ id: c.id, ...deliverTicker(robot.id, deliverSong(robot.id, c.payload)), ...(c.type === 'say' ? { audio: commandAudio(c.id) ?? null, eyes: eyesFor(c.payload.type === 'say' ? c.payload.text : '') } : {}) }))
  // The wall clock, for the clock faces: [year, month, day, hour, minute, second, weekday (0 = Monday)].
  const t = clockTime(timeZone())
  // The weather, for the chest's "Current weather" and the weather faces (null: none set up yet).
  const weather = robotWeatherNow()
  // How far its wall clock is from UTC, in minutes: kept on the robot for when it can't reach this server.
  const utcOffset = Math.round((Date.UTC(t.y, t.mo - 1, t.d, t.h, t.m, t.s) - Date.now()) / 60_000)
  // While it performs, it checks in more often, so the pause between two steps is a breath. The same
  // while the answer to a button is being made: nobody likes to press something and wait.
  return { commands, pollMs: performing(robot.id) ? SHOW_POLL_MS : buttonPending(robot.id) ? 400 : POLL_MS, time: [t.y, t.mo, t.d, t.h, t.m, t.s, t.wd], utcOffset, weather, ...(configVersion !== config.version ? { config } : {}) }
})
