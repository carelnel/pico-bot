// "Ready to demo?": one look, before leaving the house, at everything a demo somewhere else depends
// on. Each line says what is wrong in plain words and where to fix it. A robot without a
// microphone and speaker is not a problem: it does the silent show (face, chest and arms).
import { privateGroups, showActs } from '../../shared/demo'
import { aiName } from '../../shared/models'
import type { RobotSummary } from '../../shared/protocol'
import type { HouseSettings } from '../../shared/robotSettings'
import { usageOn } from './ai'
import { lastAwayTest } from './away'
import type { DemoLeftovers, DemoState } from './demo'
import { awaySeen, canShow, demoFor, demoLeftovers } from './demo'
import { listReports } from './diagnostics'
import { allMemories } from './memory'
import { pendingReminders } from './reminders'
import { listRobots } from './robots'
import { isVirtual } from './virtual'
import { getSettings, settingsFor } from './settings'
import { speechStatus } from './speech'
import { compareVersions } from './updates'

export interface ReadyItem {
  key: string
  label: string
  /** good: fine. warn: works, but look at it. bad: the demo will not work as planned. info: good to know. */
  state: 'good' | 'warn' | 'bad' | 'info'
  detail: string
  /** A page where it is fixed. */
  to?: string
  /** Something the Demo page can do about it there and then. */
  action?: 'try-away' | 'add-wifi'
}

export interface RobotReady {
  id: string
  name: string
  online: boolean
  lastSeen: string | null
  link: string | null
  ssid: string | null
  rssi: number | null
  mode: string | null
  networks: string[]
  canShow: boolean
  parts: { chest: boolean; arms: boolean; sound: boolean; touch: boolean }
  demo: DemoState
  /** ready: go. almost: it works, with something to look at. not: it will let you down. */
  verdict: 'ready' | 'almost' | 'not'
  items: ReadyItem[]
  /** Which acts of the show it can play with what is fitted. */
  acts: { key: string; plays: boolean; note: string }[]
  leftovers: DemoLeftovers | null
}

const days = (ms: number) => {
  const d = Math.floor(ms / 86400_000)
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`
}

function robotReady(robot: RobotSummary, settings: HouseSettings): RobotReady {
  const caps = robot.capabilities as { matrix?: string; audio?: boolean; servos?: boolean; touch?: string }
  const parts = { chest: Boolean(caps.matrix && caps.matrix !== 'none'), arms: Boolean(caps.servos), sound: Boolean(caps.audio), touch: Boolean(caps.touch && caps.touch !== 'none') }
  const items: ReadyItem[] = []
  const showable = canShow(robot)
  const { away } = settings

  items.push(robot.online
    ? { key: 'on', label: 'Switched on', state: 'good', detail: 'It is checking in right now.' }
    : { key: 'on', label: 'Switched on', state: 'bad', detail: 'It is off or out of reach, so nothing below can be checked. Switch it on at home first.' })

  items.push(showable
    ? { key: 'show', label: 'Knows the show', state: 'good', detail: 'It plays the show by itself, even with no connection at all.' }
    : { key: 'show', label: 'Knows the show', state: 'bad', detail: 'Its firmware is too old to play the show or to behave itself on a weak connection. Update it on its page.', to: `/robots/${robot.id}?tab=wifi` })

  // The robot in the browser goes nowhere: what it is good for is rehearsing the show from this page.
  const virtual = isVirtual(robot.id)
  const networks = robot.state.networks ?? []
  if (virtual) items.push({ key: 'virtual', label: 'In your browser', state: 'info', detail: 'This is the virtual robot. It plays the show on the Virtual robot page, so you can rehearse before the real one travels; it has no Wi-Fi or away address to check.', to: '/virtual' })
  else {
    // The away address: without one it still performs, but it can't talk to the server from the office.
    const test = lastAwayTest()
    const hasAway = away.enabled && Boolean(away.url)
    const awayAble = /^\d/.test(robot.firmware ?? '') && compareVersions(robot.firmware!, '0.12.0') >= 0
    if (!hasAway) {
      items.push({ key: 'away', label: 'A way home from the office', state: 'warn', detail: `No away address is set up. Somewhere else it can't reach this server: it still plays the show and reacts to ${parts.touch ? 'a tap on its head' : 'its button'}, but it won't talk, tell the time or take commands from this page.`, to: '/away' })
    } else if (!awayAble) {
      items.push({ key: 'away', label: 'A way home from the office', state: 'bad', detail: 'Its firmware is from before the away address existed. Update it on its page.', to: `/robots/${robot.id}?tab=wifi` })
    } else {
      const seen = awaySeen(robot.id)
      const tested = test && test.url === away.url ? test : null
      if (robot.online && robot.state.link === 'away') items.push({ key: 'away', label: 'A way home from the office', state: 'good', detail: 'It is using the away address right now.' })
      else if (seen && Date.now() - seen < 30 * 86400_000) items.push({ key: 'away', label: 'A way home from the office', state: tested && !tested.ok ? 'warn' : 'good', detail: tested && !tested.ok ? `It came in through the away address ${days(Date.now() - seen)}, but the last test of the address failed. Test it again.` : `Rehearsed: it last came in through the away address ${days(Date.now() - seen)}.`, to: '/away', action: 'try-away' })
      else if (tested?.ok) items.push({ key: 'away', label: 'A way home from the office', state: 'warn', detail: 'The away address passed its test, but this robot has never used it. Try it once before you go: it takes ten seconds.', to: '/away', action: 'try-away' })
      else items.push({ key: 'away', label: 'A way home from the office', state: 'bad', detail: tested ? 'The last test of the away address failed. Fix that first.' : 'The away address has never been tested. Test it on the Away page.', to: '/away' })
    }

    // The Wi-Fi it will find there: usually the phone's hotspot.
    const others = networks.filter((n) => n !== robot.state.ssid)
    if (awayAble || showable) {
      items.push(others.length
        ? { key: 'wifi', label: 'Wi-Fi for the office', state: 'good', detail: `Besides ${robot.state.ssid ?? 'your home Wi-Fi'} it knows ${others.map((n) => `"${n}"`).join(', ')}. Hotspot on 2.4 GHz (iPhone: "Maximise Compatibility").`, action: 'add-wifi' }
        : { key: 'wifi', label: 'Wi-Fi for the office', state: hasAway ? 'bad' : 'warn', detail: `It only knows ${robot.state.ssid ? `"${robot.state.ssid}"` : 'your home Wi-Fi'}. Teach it your phone's hotspot now, while it is still at home.`, action: 'add-wifi' })
    }
  }

  items.push(parts.sound
    ? { key: 'sound', label: 'Voice', state: 'info', detail: 'Microphone and speaker fitted: it talks, and the show has its little tunes.' }
    : { key: 'sound', label: 'Voice', state: 'info', detail: 'No microphone and speaker fitted. That is fine: it does the silent show with its face, chest and arms, and you drive it from this page.' })
  if (!parts.arms) items.push({ key: 'arms', label: 'Arms', state: 'info', detail: 'No arm servos fitted: the show leaves the waving out.' })
  if (!parts.chest) items.push({ key: 'chest', label: 'Chest lights', state: 'info', detail: 'No chest lights fitted: the light show act plays on its face only.' })

  const trouble = listReports(60, robot.id).filter((r) => (r.level === 'crash' || r.level === 'error') && Date.now() - Date.parse(r.createdAt) < 86400_000)
  if (trouble.length) items.push({ key: 'health', label: 'Recent trouble', state: 'warn', detail: `${trouble.length} problem${trouble.length === 1 ? '' : 's'} in the last day. The newest: ${trouble[0]!.title}.`, to: '/diagnostics' })
  else if (robot.state.resetCause === 'brownout') items.push({ key: 'health', label: 'Power', state: 'warn', detail: 'It last restarted because its power dipped. Take the power supply and cable it runs well on at home.', to: '/diagnostics' })

  const real = items.filter((i) => i.state !== 'info')
  const verdict = real.some((i) => i.state === 'bad') ? 'not' : real.some((i) => i.state === 'warn') ? 'almost' : 'ready'
  const acts = showActs.map((a) => {
    const missing = [a.key === 'dance' && !parts.arms ? 'no arms: chest and face only' : '', a.key === 'lights' && !parts.chest ? 'no chest lights' : ''].filter(Boolean)
    return { key: a.key, plays: !(a.key === 'lights' && !parts.chest), note: missing.join(', ') }
  })
  return {
    id: robot.id, name: robot.name, online: robot.online, lastSeen: robot.lastSeen, link: robot.online ? (robot.state.link ?? 'home') : null,
    ssid: robot.state.ssid ?? null, rssi: robot.state.rssi ?? null, mode: robot.state.mode ?? null, networks, canShow: showable, parts,
    demo: demoFor(robot, settings), verdict, items, acts, leftovers: demoLeftovers(robot.id),
  }
}

/** What the server itself brings to a demo: a voice, a brain, and what it will keep quiet about. */
async function serverReady(settings: HouseSettings, robots: RobotSummary[]): Promise<ReadyItem[]> {
  const items: ReadyItem[] = []
  const talks = robots.some((r) => (r.capabilities as { audio?: boolean }).audio)
  if (talks) {
    const speech = await speechStatus()
    const voices = ((speech.detail ?? {}) as { voicesInstalled?: string[] }).voicesInstalled ?? []
    items.push(!speech.ok
      ? { key: 'speech', label: 'Speech', state: 'bad', detail: 'The speech service is not answering, so it can\'t hear or talk. On the server: pico-bot status.', to: '/about' }
      : voices.length
        ? { key: 'speech', label: 'Speech', state: 'good', detail: 'The speech service is running and has a voice.' }
        : { key: 'speech', label: 'Speech', state: 'bad', detail: 'No voice is installed yet.', to: '/voice' })
    const { chat } = settings
    // Every robot has a brain of its own choosing: the ones without get a word.
    const talkers = robots.filter((r) => (r.capabilities as { audio?: boolean }).audio)
    const without = talkers.filter((r) => !aiReady(settingsFor(r.id)))
    const brains = [...new Set(talkers.map((r) => (aiName(settingsFor(r.id).ai.provider))))]
    if (without.length && without.length < talkers.length) items.push({ key: 'ai', label: 'Brain (AI)', state: 'warn', detail: `${without.map((r) => r.name).join(' and ')} ${without.length > 1 ? 'have' : 'has'} no AI set up, so ${without.length > 1 ? 'they answer' : 'it answers'} the built-in commands only.`, to: '/ai' })
    else if (without.length) items.push({ key: 'ai', label: 'Brain (AI)', state: 'warn', detail: 'No AI is set up: it answers its built-in commands (the time, jokes, timers, games) but can\'t hold a conversation.', to: '/ai' })
    else {
      const spent = usageOn().cents
      items.push(chat.dailyCents > 0 && spent >= chat.dailyCents * 0.7
        ? { key: 'ai', label: 'Brain (AI)', state: 'warn', detail: `Today's AI budget is nearly used up (${Math.round(spent)} of ${chat.dailyCents} cents). A lively audience could run it dry: raise it for the day.`, to: '/ai' }
        : { key: 'ai', label: 'Brain (AI)', state: 'good', detail: `${brains.join(' and ')} ${brains.length > 1 ? 'are' : 'is'} set up for real conversation.` })
    }
    if (robots.some((r) => settingsFor(r.id).wake.enabled) && settings.away.enabled && settings.away.wake) items.push({ key: 'data', label: 'Phone data', state: 'info', detail: 'The wake word keeps working away from home, which sends its microphone to your server the whole time: about 115 MB an hour of your phone\'s data. Switch it off on the Away page to use the talk button instead.', to: '/away' })
  }

  const kept = privateGroups.filter((g) => settings.demo.hide[g.key])
  const counts = [`${pendingReminders().filter((r) => r.kind !== 'timer').length} reminders and alarms`, `${allMemories().length} memories`, settings.calendar.enabled ? `${settings.calendar.feeds.length} calendar${settings.calendar.feeds.length === 1 ? '' : 's'}` : ''].filter(Boolean)
  items.push(kept.length === privateGroups.length
    ? { key: 'private', label: 'Your private things', state: 'good', detail: `In a demo it keeps all of it to itself (${counts.join(', ')}), and tells you what it held back once you are home.` }
    : kept.length
      ? { key: 'private', label: 'Your private things', state: 'warn', detail: `Kept private: ${kept.map((g) => g.label.toLowerCase()).join(', ')}. Not kept private: ${privateGroups.filter((g) => !settings.demo.hide[g.key]).map((g) => g.label.toLowerCase()).join(', ')}.` }
      : { key: 'private', label: 'Your private things', state: 'warn', detail: 'Nothing is kept private: anyone in the room can ask it for your calendar, reminders, lists and memories.' })
  items.push({ key: 'portal', label: 'This page, at the office', state: 'info', detail: 'The portal is never on the public away address. To use this page from your phone or laptop there, switch on Tailscale or Twingate on it, as you do now from outside.' })
  return items
}

export async function demoReadiness(settings: HouseSettings = getSettings()): Promise<{ robots: RobotReady[]; server: ReadyItem[] }> {
  const robots = listRobots('paired')
  return { robots: robots.map((r) => robotReady(r, settings)), server: await serverReady(settings, robots) }
}
