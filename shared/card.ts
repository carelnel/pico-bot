// A card: a few words or a number in big letters on the robot's round screen, in place of its eyes,
// while it says the same thing out loud and a few seconds longer ("What's your IP address?"). The
// lines are laid out here, so the robot, the virtual robot and the portal all show them alike.

import type { Sketch } from './sketch'

export interface ScreenCard {
  /** A small word above it ("VERSION"). Empty for none. */
  title: string
  /** One to three lines of at most twelve characters each. */
  lines: string[]
  /** How long it stays once the words are said. */
  seconds: number
  /** A drawing in place of the words (shared/sketch.ts), for robots that can draw it. */
  sketch?: Sketch
}

export const CARD_LINE = 12
const TITLE = 10
const BIG = 8 // up to here a line is drawn three times the size of the font or more

/** What the robot's font can draw: plain ASCII. Accents are dropped; what is left over becomes "?". */
const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[\u2018\u2019]/g, '\'').replace(/[\u2010-\u2015\u2212]/g, '-').replace(/\u00b0/g, '').replace(/[^\x20-\x7e]+/g, '?').replace(/\s+/g, ' ').trim()

/** Cuts after the separator nearest the end that still fits, or in the middle of a word when there is none. */
function wrap(text: string, width: number): string[] {
  const out: string[] = []
  let rest = text
  while (rest.length > width) {
    const at = Math.max(...[' ', '-', '_', '.', ':', '/'].map((c) => rest.lastIndexOf(c, width - 1)))
    const cut = at >= width / 3 ? at + 1 : width
    out.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** The card for a value, or null when it can't be shown in three lines. */
export function makeCard(title: string, value: string, seconds = 5): ScreenCard | null {
  const text = plain(value)
  if (!/[A-Za-z0-9]/.test(text)) return null
  // An address in two halves of two numbers each reads better, and bigger, than one long line.
  const address = /^(\d{1,3}\.\d{1,3}\.)(\d{1,3}\.\d{1,3})(:\d{1,5})?$/.exec(text)
  let lines = address && text.length > BIG ? [address[1]!, address[2]!, ...(address[3] ? [address[3]] : [])] : wrap(text, BIG)
  if (lines.length > 2 && !address) lines = wrap(text, CARD_LINE)
  if (lines.length > 3) lines = text.match(new RegExp(`.{1,${CARD_LINE}}`, 'g')) ?? []
  if (lines.length > 3) return null
  return { title: plain(title).toUpperCase().slice(0, TITLE), lines, seconds }
}

/** How many times the 8-pixel font each line is drawn at: as big as fits, the same for all of them. */
export const cardScale = (lines: readonly string[]) => Math.max(1, Math.min(4, Math.floor(208 / (8 * Math.max(1, ...lines.map((l) => l.length))))))

/** What the AI may put on the screen itself: one short figure ("8,849 m"), never a sentence. */
export function figureCard(value: string): ScreenCard | null {
  const text = value.trim()
  if (!/\d/.test(text) || text.length > CARD_LINE || text.split(/\s+/).length > 3) return null
  return makeCard('', text, 5)
}
