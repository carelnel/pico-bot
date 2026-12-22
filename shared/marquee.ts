// Words and numbers on the chest's 8x8 matrix. The server draws them and sends the frames to the
// robot (the "matrix" command), so the robot needs no font of its own; the portal previews the same
// frames.
import { FONT } from './clock'
import { TINY_DIGITS } from './weather'

const EXTRA: Record<string, string[]> = {
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '..#..', '.#...'],
  '\'': ['..#..', '..#..', '.....', '.....', '.....', '.....', '.....'],
  '%': ['##..#', '##.#.', '...#.', '..#..', '.#...', '.#.##', '#..##'],
  '/': ['....#', '....#', '...#.', '..#..', '.#...', '#....', '#....'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
}

/** The most letters a scrolling message keeps; the rest is cut with "...". */
export const MARQUEE_MAX = 48

const glyph = (ch: string): string[] => FONT[ch] ?? EXTRA[ch] ?? FONT[' ']!

/** Text as lit columns: one number per column, bit 0 the top row of the 7-row letters. */
export function textColumns(text: string): number[] {
  let t = text.toUpperCase().replace(/[^A-Z0-9 :\-°!?.,'%/+]/g, ' ').replace(/\s+/g, ' ').trim()
  if (t.length > MARQUEE_MAX) t = `${t.slice(0, MARQUEE_MAX - 3).trimEnd()}...`
  const cols: number[] = []
  for (const ch of t) {
    const g = glyph(ch)
    // Narrow letters (punctuation) don't need their empty sides.
    let from = 0
    let to = 4
    if (ch !== ' ') {
      while (from < 4 && g.every((row) => row[from] !== '#')) from++
      while (to > from && g.every((row) => row[to] !== '#')) to--
    } else to = 2
    for (let c = from; c <= to; c++) cols.push(g.reduce((bits, row, r) => (row[c] === '#' ? bits | (1 << r) : bits), 0))
    cols.push(0)
  }
  return cols
}

/**
 * A message scrolling right to left across the chest: frames of 8 row bytes (leftmost LED the highest
 * bit), the letters in rows 0 to 6. Starts and ends with an empty matrix.
 */
export function marqueeFrames(text: string): number[][] {
  const cols = [...Array<number>(8).fill(0), ...textColumns(text), ...Array<number>(8).fill(0)]
  const frames: number[][] = []
  for (let start = 0; start + 8 <= cols.length; start++) {
    const rows = Array<number>(8).fill(0)
    for (let x = 0; x < 8; x++) {
      const col = cols[start + x]!
      for (let r = 0; r < 7; r++) if (col & (1 << r)) rows[r]! |= 0x80 >> x
    }
    frames.push(rows)
  }
  return frames
}

/** A number from 0 to 99 as one frame: two 3 x 5 digits, with `dots` (0 to 8) lit along the bottom row. */
export function numberFrame(n: number, dots = 0): number[] {
  const t = Math.max(0, Math.min(99, Math.round(n)))
  const rows = Array<number>(8).fill(0)
  const put = (ch: string, x: number) => TINY_DIGITS[ch]!.forEach((line, r) => line.split('').forEach((c, i) => c === '#' && (rows[1 + r]! |= 0x80 >> (x + i))))
  if (t < 10) put(String(t), 2)
  else {
    put(String(t)[0]!, 0)
    put(String(t)[1]!, 4)
  }
  for (let i = 0; i < Math.max(0, Math.min(8, dots)); i++) rows[7]! |= 0x80 >> i
  return rows
}

export const framesToHex = (frames: number[][]): string => frames.map((f) => f.map((b) => (b & 0xff).toString(16).padStart(2, '0')).join('')).join('')

export function hexToFrames(hex: string): number[][] {
  const out: number[][] = []
  for (let i = 0; i + 16 <= hex.length; i += 16) out.push(Array.from({ length: 8 }, (_, r) => parseInt(hex.slice(i + r * 2, i + r * 2 + 2), 16)))
  return out
}

/** Frames as the '#'/'.' strings the portal's chest preview draws. */
export const framesToRows = (frames: number[][]): string[][] => frames.map((f) => f.map((b) => Array.from({ length: 8 }, (_, x) => (b & (0x80 >> x) ? '#' : '.')).join('')))
