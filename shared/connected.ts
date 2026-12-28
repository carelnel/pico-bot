// Which of the robot's parts are really connected, as far as anyone can tell. The robot looks
// (firmware/probe.py) and sends a row per part; this says it in words, with the wires to check.
import type { Board, FittedParts, PartGuide } from './boards'
import { fittedGuides, pinDefs, pinName } from './boards'

export const partKeys = ['screen', 'chest', 'mic', 'speaker', 'arms', 'sensor', 'knob', 'touch', 'buttons'] as const
export type PartKey = (typeof partKeys)[number]

/**
 * found: it answered. missing: it should answer and doesn't. fault: it is there, but something is
 * wrong. ask: it can't answer, so somebody has to look or listen. off: the robot isn't set up for it.
 */
export const partStates = ['found', 'missing', 'fault', 'ask', 'off'] as const
export type PartState = (typeof partStates)[number]

export interface FoundPart { part: PartKey; state: PartState; detail: string }
/** `pins`: which pin each wire is on, as the robot has it. `seen`: what a person said about a part that can't answer. */
export interface FoundParts { at: string; parts: FoundPart[]; pins: Record<string, number>; seen: Partial<Record<PartKey, { works: boolean; at: string }>> }

interface About { label: string; look: string; question: string; lost: string; wrong?: string }

export const partAbout: Record<PartKey, About> = {
  screen: { label: 'Face screen', look: 'Watch its face: red, green and blue, and then THIS WAY UP.', question: 'Did you see that?', lost: 'If the screen is dark, check the BL wire and the power first.' },
  chest: { label: 'Chest lights', look: 'Watch its chest: all lights on, an arrow pointing up, and a line moving down.', question: 'Did you see that?', lost: 'Run board test 4 (on the Help page): it finds swapped wires.' },
  mic: { label: 'Microphone', look: '', question: '', lost: 'Check VDD, GND and L/R first, and then the SD wire.' },
  speaker: { label: 'Amplifier and speaker', look: 'Listen: four notes, each higher than the last.', question: 'Did you hear them?', lost: 'Most likely first: Vin not on 5 V or GND loose, header pins that are pushed in but not soldered, a speaker wire that is loose in its terminal, or SD joined to GND, which switches the amplifier off.', wrong: 'A steady beep or a hiss, whatever it plays, points at BCLK, LRC or DIN: check that each one sits on the pin below and is soldered at the amplifier.' },
  arms: { label: 'Arms', look: 'Watch its arms: the left one goes up and down, and then the right one.', question: 'Did both move?', lost: 'Check that the plugs are the right way round and that the red wires get 5 V.' },
  sensor: { label: 'Presence sensor', look: 'Wave at it for six seconds.', question: 'Did its face say SOMEONE?', lost: 'Check its power first. It needs a few seconds after switching on, so try once more.' },
  knob: { label: 'Volume knob', look: 'Turn it and push it within six seconds.', question: 'Did the number on its face change?', lost: 'Check that + goes to 3V3 and that GND is connected.' },
  touch: { label: 'Touch sensor', look: 'Touch it within six seconds.', question: 'Did its face say FELT IT?', lost: 'Check its power first.' },
  buttons: { label: 'Touch buttons', look: 'Touch each button within ten seconds.', question: 'Did its face show a + for each one?', lost: 'Check VCC (3V3) and GND on the ones that do not answer.' },
}

/** Parts that are switched on or off over Wi-Fi with one choice. */
export interface Switch { key: 'audio' | 'servos' | 'matrix' | 'touch'; parts: PartKey[]; label: string; what: string; on: { value: string | boolean; label: string }[]; none: string | false }
export const switches: Switch[] = [
  { key: 'audio', parts: ['mic', 'speaker'], label: 'Microphone and speaker', what: 'the microphone and speaker', on: [{ value: true, label: 'Switch on' }], none: false },
  { key: 'matrix', parts: ['chest'], label: 'Chest lights', what: 'the chest lights', on: [{ value: 'max7219', label: 'Red (MAX7219)' }, { value: 'ws2812', label: 'Colour (WS2812)' }], none: 'none' },
  { key: 'servos', parts: ['arms'], label: 'Arms', what: 'the arms', on: [{ value: true, label: 'Switch on' }], none: false },
  { key: 'touch', parts: ['touch'], label: 'Touch sensor', what: 'the touch sensor', on: [{ value: 'pad', label: 'Touch pad (TTP223)' }, { value: 'cst816s', label: 'Touch screen' }], none: 'none' },
]

/** What a robot isn't set up for, by what it says of itself. */
export function partsOff(capabilities: Record<string, unknown>): PartKey[] {
  const c = capabilities
  const no = (key: string) => c[key] !== undefined && (!c[key] || c[key] === 'none')
  const of: [PartKey, string][] = [['chest', 'matrix'], ['mic', 'audio'], ['speaker', 'audio'], ['arms', 'servos'], ['sensor', 'presence'], ['knob', 'knob'], ['touch', 'touch'], ['buttons', 'buttons']]
  return of.filter(([, key]) => no(key)).map(([part]) => part)
}

/** Where a part stands once what a person saw is counted in. */
export function standing(p: FoundPart, seen?: { works: boolean }): PartState {
  if (p.state !== 'ask' || !seen) return p.state
  return seen.works ? 'found' : 'missing'
}

const guideKeys: Record<PartKey, PartGuide['key'][]> = {
  screen: ['screen'], chest: ['max7219', 'ws2812'], mic: ['mic'], speaker: ['amp'], arms: ['servos'], sensor: ['presence'], knob: ['knob'], touch: ['touch', 'touchscreen'], buttons: ['buttons'],
}

/** The wires of one part: where each goes on this board, and its power. */
export function partWires(part: PartKey, b: Board | undefined, capabilities: Record<string, unknown>, pins: Record<string, number>): { wires: { from: string; to: string }[]; supply: string } {
  const matrix = capabilities.matrix === 'ws2812' || capabilities.matrix === 'none' ? capabilities.matrix : 'max7219'
  const touch = capabilities.touch === 'pad' || capabilities.touch === 'cst816s' ? capabilities.touch : 'none'
  const fitted: FittedParts = { matrix, touch, audio: true, servos: true, presence: true, knob: true, buttons: true }
  const guide = fittedGuides(fitted).find((g) => guideKeys[part].includes(g.key))
  if (!guide) return { wires: [], supply: '' }
  const own: Record<string, string> = { servo_left: 'Left arm', servo_right: 'Right arm', btn_left: 'Left', btn_center: 'Center', btn_right: 'Right' }
  const wires = guide.pins.flatMap((key) => {
    const n = pins[key] ?? -1
    if (n < 0) return []
    return [{ from: own[key] ?? pinDefs.find((d) => d.key === key)!.label, to: b ? pinName(b, n) : `pin ${n}` }]
  })
  return { wires, supply: guide.supply }
}

/** One line over the whole list. */
export function summary(f: FoundParts): { tone: 'good' | 'warn'; text: string } {
  const at = (s: PartState) => f.parts.filter((p) => standing(p, f.seen[p.part]) === s).map((p) => partAbout[p.part].label.toLowerCase())
  const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(''))
  const bad = [...at('missing'), ...at('fault')]
  const ask = at('ask')
  if (bad.length) return { tone: 'warn', text: `Needs a look: ${list(bad)}.${ask.length ? ` For you to check: ${list(ask)}.` : ''}` }
  if (ask.length) return { tone: 'good', text: `Nothing wrong that it can tell. For you to check: ${list(ask)}.` }
  return { tone: 'good', text: 'Everything it is set up for is connected.' }
}
