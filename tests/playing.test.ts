// What's playing, on the robot's face, and pictures for it: the portal and the robot must show the
// same thing.
import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { textWidth } from '../shared/clock'
import { fromScreen, PICTURE_BYTES, PICTURE_SIDE, toScreen } from '../shared/picture'
import { ARTIST_LETTERS, playingCard, playingShapes, songTime, TITLE_LETTERS } from '../shared/playing'
import { commandSchema } from '../shared/protocol'
import { findMicropython, makeRobot } from './firmware/bench'

const micropython = findMicropython()
const songs = [
  { title: 'Sultans of Swing', artist: 'Dire Straits', duration: 348 },
  { title: 'Bohemian Rhapsody - Remastered 2011', artist: 'Queen', duration: 354.32 },
  { title: 'The Ballad of Bilbo Baggins and Several Other Very Long Adventures (Live)', artist: 'King Gizzard & The Lizard Wizard Orchestra', duration: 59 },
  { title: 'Déjà Vu', artist: 'Beyoncé', duration: 240 },
  { title: 'Supercalifragilisticexpialidocious', artist: null, duration: 121 },
  { title: 'Groove Salad', artist: 'Radio', duration: null },
  { title: '夜に駆ける', artist: 'YOASOBI', duration: 261 },
  { title: '99%', artist: '', duration: 1 },
]
const colors = [{ bg: '#0b0f18', fg: '#93e3fb', accent: '#ff6b9a' }, { bg: '#f4efe6', fg: '#2d2a32', accent: '#ff7a45' }]
const jobs = songs.flatMap((song) => [0, 1, 29, 59, 61, 133, 240, 354, 500, 4000].flatMap((at) => colors.map((c) => ({ card: playingCard(song), at, colors: c }))))

describe('what is playing', () => {
  it.skipIf(!micropython)('is the same shapes on the robot as in the portal', async () => {
    const dir = await makeRobot('http://127.0.0.1:1')
    const file = join(dir, 'script.json')
    writeFileSync(file, JSON.stringify(jobs))
    const r = spawnSync(micropython!, ['-X', 'heapsize=16M', join(import.meta.dirname, 'firmware', 'playtrace.py'), file], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    const lines = r.stdout.split('\n').filter((l) => l.startsWith('SHAPES '))
    expect(lines.length, r.stderr.slice(-1500)).toBe(jobs.length)
    jobs.forEach((j, i) => expect(JSON.parse(lines[i]!.slice(7)), JSON.stringify(j)).toEqual(playingShapes(j.card, j.at, j.colors)))
  })

  it('fits the screen, whatever the song is called', () => {
    for (const song of songs) {
      const card = playingCard(song)
      expect(card.title.length).toBeGreaterThan(0)
      expect(card.title.length).toBeLessThanOrEqual(3)
      expect(card.artist.length).toBeLessThanOrEqual(2)
      for (const line of card.title) expect(line.length).toBeLessThanOrEqual(TITLE_LETTERS)
      for (const line of card.artist) expect(line.length).toBeLessThanOrEqual(ARTIST_LETTERS)
      for (const line of [...card.title, ...card.artist]) expect(textWidth(line, 2)).toBeLessThanOrEqual(192)
      expect(commandSchema.safeParse({ type: 'playing', on: true, ...card, at: 3, seconds: 15 }).success).toBe(true)
    }
  })

  it('leaves out what says nothing, and has a word for a title it cannot write', () => {
    expect(playingCard(songs[1]!).title.join(' ')).toBe('BOHEMIAN RHAPSODY')
    expect(playingCard(songs[2]!).title.join(' ')).not.toContain('LIVE')
    expect(playingCard(songs[3]!)).toEqual({ title: ['DEJA VU'], artist: ['BEYONCE'], duration: 240 })
    expect(playingCard(songs[6]!).title).toEqual(['MUSIC'])
    expect(songTime(187)).toBe('3:07')
  })
})

describe('a picture for its face', () => {
  it('is the screen\'s own dots, and comes back as good as it went', () => {
    const rgba = new Uint8ClampedArray(PICTURE_SIDE * PICTURE_SIDE * 4)
    for (let i = 0; i < rgba.length; i++) rgba[i] = i % 4 === 3 ? 255 : (i * 7) % 256
    const dots = toScreen(rgba)
    expect(dots.length).toBe(PICTURE_BYTES)
    const back = fromScreen(dots)
    for (let i = 0; i < rgba.length; i += 997) expect(Math.abs(back[i]! - rgba[i]!)).toBeLessThanOrEqual(8)
    // What the portal shows, sent again, is the very same picture.
    expect(toScreen(back)).toEqual(dots)
    expect([...toScreen(new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]))]).toEqual([0xf8, 0, 0, 0x1f])
  })
})
