// What's playing, on the robot's face: the song and who it is by, with a ring round the screen that
// fills up as the song goes on. Built from the same plain shapes as the clock faces (shared/clock.ts):
// the portal draws them as they are here, firmware/playing.py builds the same list on the robot, and a
// test compares the two.
import type { ClockPalette, ClockShape } from './clock'
import { DIM, FONT, polar, text } from './clock'
import { mixHex } from './color'

/** When it shows on its face what is playing. */
export const nowPlayingModes = [
  { key: 'off', label: 'Never', blurb: 'The title only scrolls across its chest once.' },
  { key: 'moment', label: 'When a song starts', blurb: 'For a quarter of a minute, then its eyes are back.' },
  { key: 'while', label: 'The whole song', blurb: 'For as long as the music plays. Talking to it comes first.' },
] as const
export type NowPlayingMode = (typeof nowPlayingModes)[number]['key']
export const nowPlayingKeys = nowPlayingModes.map((m) => m.key) as [NowPlayingMode, ...NowPlayingMode[]]
/** How long "when a song starts" and "what's playing?" show it. */
export const MOMENT_SECONDS = 15

/** Letters across the middle of the screen, and near the bottom where the round edge comes in. */
export const TITLE_LETTERS = 16
export const ARTIST_LETTERS = 14

export interface PlayingCard {
  /** Up to three lines, in the dial font's capitals. */
  title: string[]
  /** Up to two. */
  artist: string[]
  /** Seconds, or 0 when it has no end (a radio station). */
  duration: number
}

const NOTES = /\s*[([][^)\]]*\b(remaster(ed)?|remix|mix|version|edit|feat\.?|ft\.?|live|mono|stereo|deluxe|bonus)\b[^)\]]*[)\]]|\s+-\s+[^-]*\b(remaster(ed)?|version|edit|mono|stereo)\b.*$/gi

/** A name as the dial's font can write it: capitals without accents. '' when it has none of these letters. */
export const plainCapitals = (s: string): string =>
  [...s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019`]/g, '\'').replace(/[\u2013\u2014_]/g, '-').replace(/ß/g, 'ss').replace(/ø/gi, 'o').replace(/æ/gi, 'ae').replace(/ł/gi, 'l').toUpperCase()]
    .map((ch) => (ch in FONT && ch !== '°' ? ch : ' '))
    .join('')
    .replace(/ +/g, ' ')
    .trim()

/** Words over at most `lines` lines of `max` letters. What doesn't fit ends in dots. */
export function wrapName(name: string, max: number, lines: number): string[] {
  const out: string[] = []
  let line = ''
  for (let word of name.split(' ').filter(Boolean)) {
    if (line && line.length + 1 + word.length <= max) {
      line += ` ${word}`
      continue
    }
    if (line) out.push(line)
    // A word longer than a line is simply cut into pieces.
    while (word.length > max) {
      out.push(word.slice(0, max))
      word = word.slice(max)
    }
    line = word
  }
  if (line) out.push(line)
  if (out.length <= lines) return out
  const last = out[lines - 1]!
  return [...out.slice(0, lines - 1), `${last.slice(0, max - 2).trimEnd()}..`]
}

/** A song as it goes on the face. */
export function playingCard(song: { title: string; artist?: string | null; duration?: number | null }): PlayingCard {
  // "(Remastered 2011)" says nothing about what you hear; a title that is nothing else keeps it.
  const short = song.title.replace(NOTES, '').trim() || song.title
  return {
    title: wrapName(plainCapitals(short) || 'MUSIC', TITLE_LETTERS, 3),
    artist: wrapName(plainCapitals(song.artist ?? ''), ARTIST_LETTERS, 2),
    duration: Math.max(0, Math.round(song.duration ?? 0)),
  }
}

/** Dots round the edge. */
export const RING = 60

/** Seconds as "3:07". */
export const songTime = (s: number): string => `${Math.floor(s / 60)}:${s % 60 < 10 ? '0' : ''}${s % 60}`

/** The shapes on the screen, `at` whole seconds into the song. */
export function playingShapes(card: PlayingCard, at: number, colors: ClockPalette): ClockShape[] {
  const { bg, fg, accent } = colors
  const dim = mixHex(bg, fg, DIM)
  const soft = mixHex(bg, fg, 0.6)
  const out: ClockShape[] = [['r', 0, 0, 240, 240, bg]]
  const known = card.duration > 0
  const gone = known ? Math.min(at, card.duration) : at
  // With no end to count towards, three dots go round and round instead.
  const lit = known ? Math.floor((gone * RING) / card.duration) : gone % RING
  for (let i = 0; i < RING; i++) {
    const [x, y] = polar(120, 120, 113, i / RING)
    const on = known ? i < lit : (i - lit + RING) % RING < 3
    out.push(['e', x, y, on ? 3 : 2, on ? 3 : 2, on ? accent : dim])
  }
  if (known) {
    const [x, y] = polar(120, 120, 113, lit / RING)
    out.push(['e', x, y, 5, 5, fg])
  }
  // Two notes on a beam, at the top.
  out.push(['e', 109, 53, 6, 5, accent], ['e', 129, 49, 6, 5, accent])
  out.push(['l', [[114, 52], [114, 32]], 3, accent], ['l', [[134, 48], [134, 28]], 3, accent], ['l', [[114, 32], [134, 28]], 5, accent])
  // The title, with the artist under it, around the middle.
  const tall = card.title.length * 20 + (card.artist.length ? 8 + card.artist.length * 18 : 0)
  let y = 124 - Math.floor(tall / 2)
  for (const line of card.title) {
    text(out, line, 120, y, 2, fg)
    y += 20
  }
  y += 8
  for (const line of card.artist) {
    text(out, line, 120, y, 2, soft)
    y += 18
  }
  text(out, songTime(gone), 120, 192, 2, mixHex(bg, fg, 0.45))
  return out
}
