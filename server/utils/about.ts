// What the robot knows about itself: the version it runs, its address, its Wi-Fi, how long it has
// been on. The built-in commands say these and the AI is told them, so it never has to guess (or,
// worse, search the web for "the newest firmware" and come back with somebody else's).
import type { ScreenCard } from '../../shared/card'
import { figureCard, makeCard } from '../../shared/card'
import type { RobotSummary } from '../../shared/protocol'
import type { Settings } from '../../shared/settings'
import { signalWords } from '../../shared/signal'
import { boards } from '../../shared/boards'
import { serverUrlFor } from './discovery'
import { FIRMWARE_VERSION } from './firmware'
import { getRobot } from './robots'
import { updateState } from './updates'

/** The facts that can be put on its screen. The AI names one; the value is always filled in here. */
export const screenFacts = ['version', 'address', 'wifi', 'portal'] as const
export type ScreenFact = (typeof screenFacts)[number]

/** Facts about the home network: not for an audience (demo mode). */
export const networkFacts: readonly ScreenFact[] = ['address', 'wifi', 'portal']

export interface About {
  virtual: boolean
  version: string
  newest: string
  address: string | null
  wifi: string | null
  /** Where the portal is, without "http://". */
  portal: string | null
}

const find = (id: string | null): RobotSummary | null => {
  try {
    return id ? getRobot(id) : null
  } catch {
    return null
  }
}

export function aboutRobot(robotId: string | null): About {
  const robot = find(robotId)
  const virtual = Boolean(robot?.virtual)
  const url = serverUrlFor(robot?.ip || '127.0.0.1')
  return {
    virtual,
    // The virtual robot is part of the portal's own page, so it is always as new as the server.
    version: !virtual && robot?.firmware && /^\d/.test(robot.firmware) ? robot.firmware : FIRMWARE_VERSION,
    newest: FIRMWARE_VERSION,
    address: virtual ? null : (robot?.state.ip || robot?.ip || null),
    wifi: virtual ? null : (robot?.state.ssid || null),
    portal: url ? url.replace(/^https?:\/\//, '') : null,
  }
}

const cards: Record<ScreenFact, { title: string; seconds: number }> = {
  version: { title: 'VERSION', seconds: 5 },
  // Long enough to type it over.
  address: { title: 'ADDRESS', seconds: 12 },
  wifi: { title: 'WI-FI', seconds: 8 },
  portal: { title: 'PORTAL', seconds: 12 },
}

/** The card for one of its facts, or null when it doesn't know it or shows nothing on its screen. */
export function factCard(fact: ScreenFact, about: About, settings: Settings): ScreenCard | null {
  const value = about[fact]
  return settings.chat.onScreen === 'off' || !value ? null : makeCard(cards[fact].title, value, cards[fact].seconds)
}

/** What the AI asked for in "screen": one of the facts by name, or a figure when the settings allow those. */
export function cardAsked(asked: string | undefined, robotId: string | null, settings: Settings, guests: boolean): ScreenCard | null {
  const want = (asked ?? '').trim()
  if (!want || settings.chat.onScreen === 'off') return null
  const fact = screenFacts.find((f) => f === want.toLowerCase())
  if (fact) return guests && networkFacts.includes(fact) ? null : factCard(fact, aboutRobot(robotId), settings)
  if (settings.chat.onScreen !== 'answers') return null
  // A figure it made up out of the network's facts is still one of the network's facts.
  if (guests && /\d+\.\d+\.\d+/.test(want)) return null
  return figureCard(want)
}

/** "192.168.1.42" the way it is said, so the voice doesn't read it as a sum of money. */
export const sayAddress = (address: string) => address.replace(/:(\d+)$/, ', port $1').replace(/\.(?=\d)/g, ' dot ')

function upWords(seconds: number): string {
  if (seconds >= 2 * 86400) return `${Math.round(seconds / 86400)} days`
  if (seconds >= 2 * 3600) return `${Math.round(seconds / 3600)} hours`
  return `${Math.max(1, Math.round(seconds / 60))} minutes`
}

/** The same for the AI's prompt. With guests around it is not told anything about the home network. */
export function aboutForPrompt(robotId: string | null, settings: Settings, guests: boolean): string {
  const robot = find(robotId)
  const about = aboutRobot(robotId)
  const s = robot?.state ?? {}
  const out: string[] = []
  if (about.virtual) out.push('You are the virtual robot: you live in a page of the portal, in a web browser, not in a body on a desk. You have no Wi-Fi and no address of your own.', `You run what the server runs, version ${about.version}. That is the newest version you know of.`)
  else {
    const state = robot ? updateState(robot) : 'current'
    out.push(`Your firmware is version ${about.version}. ${state === 'wifi' || state === 'cable' ? `Version ${about.newest} is ready to install${state === 'wifi' ? ' ("update yourself")' : ', by cable this once'}.` : 'That is the newest version there is for you.'}`)
    const board = boards.find((b) => b.key === robot?.board)
    if (board) out.push(`Your brain board is a ${board.label}.`)
    if (!guests) {
      if (about.address) out.push(`Your IP address is ${about.address}.`)
      if (about.wifi) out.push(`You are on the Wi-Fi network "${about.wifi}".`)
    }
    if (typeof s.rssi === 'number') out.push(`Your Wi-Fi signal is ${signalWords(s.rssi).label}.`)
  }
  if (typeof s.uptime === 'number') out.push(`You have been switched on for ${upWords(s.uptime)}.`)
  if (!guests && about.portal) out.push(`Your settings are in the portal, at ${about.portal}.`)
  const model = settings.ai.provider === 'openai' ? settings.ai.openaiModel : settings.ai.anthropicModel
  if (settings.ai.provider !== 'none' && model) out.push(`Your answers are thought up by the AI model ${model}.`)
  if (guests) out.push('Your address and the name of the Wi-Fi are not for guests: say so with a wink if someone asks.')
  return `# Facts about yourself (true right now)\n${out.map((l) => `- ${l}`).join('\n')}`
}

/** How the AI may use the screen, for the part of its instructions that doesn't change. */
export function screenRules(settings: Settings): string {
  const facts = 'Questions about yourself (your version, your address, your Wi-Fi, the portal, how long you have been on) are answered from the "Facts about yourself" below. Never look those up on the web and never guess: if a fact isn\'t there, say you don\'t know it. Say an address with "dot" between the numbers.'
  const none = 'Always leave "screen" empty.'
  const own = `"screen" puts something on your round screen in big letters, in place of your eyes, while you say it. When someone asks for one of these facts about you, put its name there and nothing else: ${screenFacts.join(', ')}. The right value is filled in for you.`
  const figures = 'You may also use it when the whole point of a question is one figure (a height, a distance, a year, a temperature, the answer to a sum): put just that figure and its unit there, twelve characters at most, like "8,849 m". Not when a number merely comes up.'
  const face = 'In every other reply leave "screen" empty. People like to see your face, so ordinary conversation never has text on it.'
  const mode = settings.chat.onScreen
  return `# Yourself and your screen\n${[facts, ...(mode === 'off' ? [none] : [own, ...(mode === 'answers' ? [figures] : []), face])].join('\n')}`
}
