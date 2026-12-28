// The wires in the wiring picture on Build & flash: what colour each one is drawn in, and which way
// round the board lies. Only for looking at: none of it goes to the robot.
import { z } from 'zod'
import { pinDefs } from './boards'

/** The parts as the picture names them, with the colour their wires have until somebody picks one. */
const groups: { prefix: string; name: string; color: string }[] = [
  { prefix: 'lcd_', name: 'Screen', color: '#38bdf8' },
  { prefix: 'mx_', name: 'Matrix', color: '#f43f5e' },
  { prefix: 'np_', name: 'Matrix', color: '#f43f5e' },
  { prefix: 'mic_', name: 'Mic', color: '#a78bfa' },
  { prefix: 'amp_', name: 'Amp', color: '#f59e0b' },
  { prefix: 'servo_', name: 'Servo', color: '#34d399' },
  { prefix: 'touch_', name: 'Touch', color: '#f472b6' },
  { prefix: 'presence_', name: 'Sensor', color: '#a3e635' },
  { prefix: 'enc_', name: 'Knob', color: '#fb923c' },
  { prefix: 'btn_', name: 'Button', color: '#22d3ee' },
  { prefix: 'talk_', name: 'Talk', color: '#94a3b8' },
]
const ownName: Record<string, string> = { servo_left: 'L arm', servo_right: 'R arm', btn_left: 'left', btn_center: 'center', btn_right: 'right' }

export const usualColor = (key: string): string => groups.find((g) => key.startsWith(g.prefix))?.color ?? '#94a3b8'

/** A wire as its tag says it: "Amp DIN". */
export function wireName(key: string): string {
  const pin = ownName[key] ?? pinDefs.find((p) => p.key === key)?.label.split(' ')[0] ?? key
  return `${groups.find((g) => key.startsWith(g.prefix))?.name ?? ''} ${pin}`.trim()
}

/** The colours jumper wires are sold in. */
export const wireColors: { name: string; color: string }[] = [
  { name: 'Black', color: '#1f1f23' },
  { name: 'Brown', color: '#8b5a2b' },
  { name: 'Red', color: '#e02424' },
  { name: 'Orange', color: '#f97316' },
  { name: 'Yellow', color: '#facc15' },
  { name: 'Green', color: '#16a34a' },
  { name: 'Blue', color: '#2563eb' },
  { name: 'Purple', color: '#9333ea' },
  { name: 'Grey', color: '#9ca3af' },
  { name: 'White', color: '#f8fafc' },
  { name: 'Pink', color: '#f472b6' },
  { name: 'Turquoise', color: '#2dd4bf' },
]

/** How light a colour looks, from 0 (black) to 1 (white), as WCAG counts it. */
function lightness(color: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Dark or white letters, whichever reads best on this colour. */
export const inkOn = (color: string): string => (lightness(color) > 0.2 ? '#0b0f17' : '#ffffff')
/** A wire that would be lost on the dark board gets a light edge. */
export const needsEdge = (color: string): boolean => lightness(color) < 0.12

/** Where the USB plug points in the picture, in degrees clockwise from the top. */
export const turns = [0, 90, 180, 270] as const
export type Turn = (typeof turns)[number]

export interface WiringLook { turn: Turn; colors: Record<string, string> }

/** What a browser remembered, or a link carried along: anything odd in it is left out. */
export function readLook(raw: unknown): WiringLook {
  const given = z.object({ turn: z.unknown(), colors: z.record(z.string(), z.unknown()).catch({}) }).partial().safeParse(raw)
  if (!given.success) return { turn: 0, colors: {} }
  const colors: Record<string, string> = {}
  for (const p of pinDefs) {
    const c = given.data.colors?.[p.key]
    if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) colors[p.key] = c.toLowerCase()
  }
  return { turn: turns.find((t) => t === given.data.turn) ?? 0, colors }
}
