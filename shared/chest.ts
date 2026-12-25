// The chest's 8x8 LED matrix animations. One list feeds both the portal preview and the firmware
// (the firmware generator writes these frames into chest_frames.py), so what you see in the browser
// is what the robot shows.
//
// A frame is 8 strings of 8 characters, top row first: '#' is a lit LED, '.' is off.
// A MAX7219 module shows every animation in its own single colour (usually red); a WS2812 matrix uses `color`.

export interface ChestAnimation {
  key: string
  label: string
  /** Default colour on a colour (WS2812) matrix. */
  color: string
  /** Milliseconds each frame stays up. A number per frame lets a heartbeat thump. */
  frameMs: number | number[]
  frames: string[][]
  /** Shown once and then held on the last frame, instead of looping. */
  once?: boolean
  group: 'mood' | 'status' | 'weather' | 'custom'
}

/** An animation someone drew in the portal's chest editor (kept in the chest settings). */
export interface CustomChestAnimation {
  key: string
  label: string
  color: string
  frameMs: number
  frames: string[][]
}

const blank = ['........', '........', '........', '........', '........', '........', '........', '........']

// Thinking: a ring of 20 LEDs with a tail of light running around it.
const ring: [number, number][] = [
  [0, 2], [0, 3], [0, 4], [0, 5], [1, 6], [2, 7], [3, 7], [4, 7], [5, 7], [6, 6],
  [7, 5], [7, 4], [7, 3], [7, 2], [6, 1], [5, 0], [4, 0], [3, 0], [2, 0], [1, 1],
]
function ringFrame(start: number, length: number): string[] {
  const grid = blank.map((row) => row.split(''))
  for (let i = 0; i < length; i++) {
    const [r, c] = ring[(start + i) % ring.length]!
    grid[r]![c] = '#'
  }
  return grid.map((row) => row.join(''))
}

// Speaking: eight bars around the middle row, heights from 0 to 4 (half-height up and down).
function barsFrame(heights: number[]): string[] {
  const grid = blank.map((row) => row.split(''))
  heights.forEach((h, col) => {
    for (let k = 0; k < h; k++) {
      grid[3 - k]![col] = '#'
      grid[4 + k]![col] = '#'
    }
  })
  return grid.map((row) => row.join(''))
}

/** The speaking bars, one list of eight heights for each step of the animation. */
export const speakingHeights = [
  [1, 2, 3, 4, 4, 3, 2, 1],
  [1, 3, 4, 2, 3, 4, 2, 1],
  [2, 4, 2, 3, 2, 3, 4, 1],
  [1, 2, 4, 4, 1, 2, 3, 2],
  [2, 3, 2, 4, 4, 2, 1, 1],
  [1, 1, 3, 2, 4, 4, 3, 1],
]
export const SPEAKING_MS = 110

/** How tall a speaking bar of full height `h` is for a voice this loud (0 between words ... 4 loud). */
export const voiceBar = (h: number, level: number): number => Math.floor((h * (level + 1) + 2) / 5)

/**
 * The speaking bars while the robot really talks: they move at the usual pace and are as tall as the
 * voice is loud at that moment (`level` is the mouth's opening, 0 to 4). The firmware does the same sum.
 */
export function speakingFrame(level: number, ms: number): string[] {
  return barsFrame(speakingHeights[Math.floor(ms / SPEAKING_MS) % speakingHeights.length]!.map((h) => voiceBar(h, level)))
}

// Starting up (shared/startup.ts): a dot in the middle, the ring filling clockwise in step with the
// ring on the face, the dot splitting in two like the eyes, then a heart. Played once, on power-on.
function withCenter(frame: string[], cols = [3, 4]): string[] {
  return frame.map((row, r) => (r === 3 || r === 4 ? row.split('').map((ch, c) => (cols.includes(c) ? '#' : ch)).join('') : row))
}
const startupFrames: string[][] = [
  blank,
  withCenter(blank),
  ...Array.from({ length: 10 }, (_, k) => withCenter(ringFrame(0, 2 * (k + 1)))),
  withCenter(blank, [2, 3, 4, 5]),
  withCenter(blank, [1, 2, 5, 6]),
  ['........', '.##..##.', '########', '########', '########', '.######.', '..####..', '...##...'],
]

export const chestAnimations: ChestAnimation[] = [
  {
    key: 'heartbeat',
    label: 'Heartbeat',
    color: '#e0484a',
    group: 'mood',
    frameMs: [140, 120, 140, 600],
    frames: [
      ['........', '.##..##.', '########', '########', '########', '.######.', '..####..', '...##...'],
      ['........', '........', '..#..#..', '.######.', '.######.', '..####..', '...##...', '........'],
      ['........', '.##..##.', '########', '########', '########', '.######.', '..####..', '...##...'],
      ['........', '........', '..#..#..', '.######.', '.######.', '..####..', '...##...', '........'],
    ],
  },
  {
    key: 'listening',
    label: 'Listening',
    color: '#5ccb3f',
    group: 'status',
    frameMs: 260,
    frames: [
      ['........', '...##...', '...##...', '...##...', '...##...', '..####..', '...##...', '..####..'],
      ['........', '...##...', '.#.##.#.', '.#.##.#.', '.#.##.#.', '..####..', '...##...', '..####..'],
      ['........', '...##...', '#..##..#', '#.####.#', '#..##..#', '.######.', '...##...', '..####..'],
      ['........', '...##...', '.#.##.#.', '.#.##.#.', '.#.##.#.', '..####..', '...##...', '..####..'],
    ],
  },
  {
    key: 'speaking',
    label: 'Speaking',
    color: '#74b4fe',
    group: 'status',
    frameMs: SPEAKING_MS,
    frames: speakingHeights.map(barsFrame),
  },
  {
    key: 'thinking',
    label: 'Thinking',
    color: '#ab77ff',
    group: 'status',
    frameMs: 70,
    frames: Array.from({ length: 20 }, (_, i) => ringFrame(i, 7)),
  },
  {
    key: 'notification',
    label: 'Notification',
    color: '#e2a700',
    group: 'status',
    frameMs: [180, 180, 180, 180, 500],
    frames: [
      ['...##...', '..####..', '..####..', '..####..', '.######.', '########', '........', '...##...'],
      ['...##...', '...####.', '...####.', '...####.', '..######', '.#######', '........', '....##..'],
      ['...##...', '..####..', '..####..', '..####..', '.######.', '########', '........', '...##...'],
      ['...##...', '.####...', '.####...', '.####...', '######..', '#######.', '........', '..##....'],
      ['...##...', '..####..', '..####..', '..####..', '.######.', '########', '........', '...##...'],
    ],
  },
  {
    key: 'wifi',
    label: 'Wi-Fi',
    color: '#74b4fe',
    group: 'status',
    frameMs: [300, 300, 300, 700],
    frames: [
      ['........', '........', '........', '........', '........', '........', '........', '...##...'],
      ['........', '........', '........', '........', '........', '...##...', '........', '...##...'],
      ['........', '........', '........', '..####..', '.#....#.', '...##...', '........', '...##...'],
      ['........', '.######.', '#......#', '..####..', '.#....#.', '...##...', '........', '...##...'],
    ],
  },
  {
    key: 'sleeping',
    label: 'Sleeping',
    color: '#9078ff',
    group: 'mood',
    frameMs: 700,
    frames: [
      ['........', '........', '........', '........', '....####', '......#.', '.....#..', '....####'],
      ['####....', '..#.....', '.#......', '####....', '....####', '......#.', '.....#..', '....####'],
      ['####....', '..#.....', '.#......', '####....', '........', '........', '........', '........'],
      ['........', '........', '........', '........', '........', '........', '........', '........'],
    ],
  },
  {
    key: 'warning',
    label: 'Warning',
    color: '#e0484a',
    group: 'status',
    frameMs: [500, 250],
    frames: [
      ['...##...', '..####..', '..#..#..', '.##..##.', '.##..##.', '########', '###..###', '########'],
      blank,
    ],
  },
  {
    key: 'happy',
    label: 'Happy',
    color: '#5ccb3f',
    group: 'mood',
    frameMs: [1800, 150],
    frames: [
      ['........', '.##..##.', '.##..##.', '........', '#......#', '.#....#.', '..####..', '........'],
      ['........', '........', '.##..##.', '........', '#......#', '.#....#.', '..####..', '........'],
    ],
  },
  {
    key: 'love',
    label: 'Love',
    color: '#ff4f8b',
    group: 'mood',
    frameMs: [160, 160, 220, 160, 700],
    frames: [
      ['........', '........', '........', '...##...', '...##...', '........', '........', '........'],
      ['........', '........', '..#..#..', '.######.', '.######.', '..####..', '...##...', '........'],
      ['........', '.##..##.', '########', '########', '########', '.######.', '..####..', '...##...'],
      ['........', '........', '..#..#..', '.######.', '.######.', '..####..', '...##...', '........'],
      ['........', '.##..##.', '########', '########', '########', '.######.', '..####..', '...##...'],
    ],
  },
  {
    key: 'sad',
    label: 'Sad',
    color: '#5b8cff',
    group: 'mood',
    frameMs: [1800, 150],
    frames: [
      ['........', '.##..##.', '.##..##.', '........', '..####..', '.#....#.', '#......#', '........'],
      ['........', '........', '.##..##.', '........', '..####..', '.#....#.', '#......#', '........'],
    ],
  },
  {
    key: 'sparkle',
    label: 'Sparkle',
    color: '#ffd447',
    group: 'mood',
    frameMs: 180,
    frames: [
      ['..#.....', '.###....', '..#.....', '........', '........', '......#.', '........', '........'],
      ['........', '........', '........', '.....#..', '....###.', '.....#..', '.#......', '........'],
      ['........', '......#.', '........', '........', '..#.....', '.###....', '..#.....', '........'],
      ['........', '.#...#..', '....###.', '.....#..', '........', '........', '........', '........'],
    ],
  },
  {
    key: 'music',
    label: 'Music',
    color: '#ab77ff',
    group: 'mood',
    frameMs: 300,
    frames: [
      ['....###.', '....#..#', '....#...', '....#...', '..###...', '.####...', '..##....', '........'],
      ['....#..#', '....#...', '....#...', '..###...', '.####...', '..##....', '........', '........'],
    ],
  },
  {
    key: 'check',
    label: 'Done',
    color: '#5ccb3f',
    group: 'status',
    once: true,
    frameMs: [110, 110, 110, 1500],
    frames: [
      ['........', '........', '........', '#.......', '##......', '.##.....', '..#.....', '........'],
      ['........', '........', '........', '#.......', '##..#...', '.####...', '..##....', '........'],
      ['........', '........', '......#.', '#....##.', '##..##..', '.####...', '..##....', '........'],
      ['........', '.......#', '......##', '#....##.', '##..##..', '.####...', '..##....', '........'],
    ],
  },
  {
    key: 'scan',
    label: 'Scanning',
    color: '#ff5a3c',
    group: 'status',
    frameMs: 70,
    frames: [0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1].map((c) => blank.map(() => '........'.slice(0, c) + '#' + '........'.slice(c + 1))),
  },
  {
    // Stands in for the live weather: the robot and the previews swap in the current sky and the
    // temperature (shared/weather.ts). Shown as a cloud until the first report arrives.
    key: 'weather',
    label: 'Current weather',
    color: '#c9d4e3',
    group: 'weather',
    frameMs: 600,
    frames: [
      ['........', '........', '...##...', '..####..', '.######.', '########', '########', '........'],
      ['........', '........', '....##..', '...####.', '..######', '.#######', '.#######', '........'],
    ],
  },
  {
    key: 'sun',
    label: 'Sunny',
    color: '#ffc531',
    group: 'weather',
    frameMs: 500,
    frames: [
      ['...#....', '.#...#..', '..###...', '#.###.#.', '..###...', '.#...#..', '...#....', '........'],
      ['.#...#..', '...#....', '..###...', '.#####..', '..###...', '...#....', '.#...#..', '........'],
    ],
  },
  {
    key: 'night',
    label: 'Clear night',
    color: '#f2e7b5',
    group: 'weather',
    frameMs: 700,
    frames: [
      ['...###.#', '..##....', '.##.....', '.##.....', '.##.....', '..##....', '...###..', '........'],
      ['...###..', '..##....', '.##.....', '.##.....', '.##...#.', '..##....', '...###..', '........'],
    ],
  },
  {
    key: 'partly',
    label: 'Partly cloudy',
    color: '#ffd27a',
    group: 'weather',
    frameMs: 550,
    frames: [
      ['..#.....', '.###....', '#####...', '.###.##.', '..#.####', '...#####', '..######', '........'],
      ['#...#...', '.###....', '.###....', '.###.##.', '#...####', '...#####', '..######', '........'],
    ],
  },
  {
    key: 'cloud',
    label: 'Cloudy',
    color: '#c9d4e3',
    group: 'weather',
    frameMs: 600,
    frames: [
      ['........', '........', '...##...', '..####..', '.######.', '########', '########', '........'],
      ['........', '........', '....##..', '...####.', '..######', '.#######', '.#######', '........'],
    ],
  },
  {
    key: 'fog',
    label: 'Fog',
    color: '#aab6c8',
    group: 'weather',
    frameMs: 650,
    frames: [
      ['........', '..######', '........', '######..', '........', '.######.', '........', '........'],
      ['........', '.######.', '........', '.######.', '........', '######..', '........', '........'],
    ],
  },
  {
    key: 'rain',
    label: 'Rain',
    color: '#4f9cff',
    group: 'weather',
    frameMs: 220,
    frames: [
      ['...##...', '..####..', '.######.', '########', '........', '.#..#..#', '........', '#..#..#.'],
      ['...##...', '..####..', '.######.', '########', '........', '#..#..#.', '.#..#..#', '........'],
      ['...##...', '..####..', '.######.', '########', '........', '........', '#..#..#.', '.#..#..#'],
    ],
  },
  {
    key: 'storm',
    label: 'Storm',
    color: '#ffd84a',
    group: 'weather',
    frameMs: [400, 120, 120, 400],
    frames: [
      ['...##...', '..####..', '.######.', '########', '........', '........', '........', '........'],
      ['...##...', '..####..', '.######.', '########', '....#...', '...#....', '..###...', '...#....'],
      ['...##...', '..####..', '.######.', '########', '........', '........', '........', '........'],
      ['...##...', '..####..', '.######.', '########', '....#...', '...#....', '..###...', '...#....'],
    ],
  },
  {
    key: 'snow',
    label: 'Snow',
    color: '#e8f1ff',
    group: 'weather',
    frameMs: 400,
    frames: [
      ['#.....#.', '...#....', '.#....#.', '....#...', '#.......', '...#..#.', '.#......', '.....#..'],
      ['.....#..', '#.....#.', '...#....', '.#....#.', '....#...', '#.......', '...#..#.', '.#......'],
    ],
  },
  {
    key: 'timer',
    label: 'Timer',
    color: '#ffb03c',
    group: 'status',
    frameMs: [500, 500, 500, 900],
    frames: [
      ['########', '.######.', '..####..', '...##...', '...##...', '..#..#..', '.#....#.', '########'],
      ['########', '.#....#.', '..####..', '...##...', '...##...', '..#..#..', '.#.##.#.', '########'],
      ['########', '.#....#.', '..#..#..', '...##...', '...##...', '..#..#..', '.######.', '########'],
      ['########', '.#....#.', '..#..#..', '...##...', '...##...', '..####..', '.######.', '########'],
    ],
  },
  {
    key: 'alarm',
    label: 'Alarm',
    color: '#ff5a3c',
    group: 'status',
    frameMs: 140,
    frames: [
      ['##....##', '#.####.#', '.#.#..#.', '.#.#..#.', '.#.###.#', '.#....#.', '..####..', '.#....#.'],
      ['.#....#.', '..####..', '.#.#..#.', '.#.#..#.', '.#.###.#', '.#....#.', '..####..', '.#....#.'],
    ],
  },
  {
    key: 'calendar',
    label: 'Calendar',
    color: '#4f9cff',
    group: 'status',
    frameMs: [700, 300],
    frames: [
      ['.#....#.', '########', '########', '#......#', '#.#.#..#', '#......#', '#.#....#', '########'],
      ['.#....#.', '########', '########', '#......#', '#.#.#..#', '#......#', '#.#.##.#', '########'],
    ],
  },
  {
    key: 'mute',
    label: 'Muted',
    color: '#9aa7ba',
    group: 'status',
    once: true,
    frameMs: [1500],
    frames: [['...#....', '..##.#.#', '####..#.', '####.#.#', '####....', '..##....', '...#....', '........']],
  },
  {
    key: 'focus',
    label: 'Focus',
    color: '#ab77ff',
    group: 'status',
    frameMs: [900, 900, 900],
    frames: [
      ['..####..', '.#....#.', '#......#', '#..##..#', '#..##..#', '#......#', '.#....#.', '..####..'],
      ['........', '..####..', '.#....#.', '.#.##.#.', '.#.##.#.', '.#....#.', '..####..', '........'],
      ['........', '........', '..####..', '..####..', '..####..', '..####..', '........', '........'],
    ],
  },
  {
    key: 'drop',
    label: 'Water',
    color: '#4f9cff',
    group: 'status',
    frameMs: [250, 250, 250, 900],
    frames: [
      ['...#....', '........', '........', '........', '........', '........', '........', '########'],
      ['........', '...#....', '..###...', '...#....', '........', '........', '........', '########'],
      ['........', '........', '........', '...#....', '..###...', '..###...', '...#....', '########'],
      ['...#....', '...#....', '..###...', '..###...', '.#####..', '.#####..', '..###...', '........'],
    ],
  },
  {
    key: 'cup',
    label: 'Take a break',
    color: '#ffb03c',
    group: 'status',
    frameMs: 450,
    frames: [
      ['..#.#...', '...#.#..', '........', '######..', '#####.#.', '#####.#.', '#####...', '.###....'],
      ['...#.#..', '..#.#...', '........', '######..', '#####.#.', '#####.#.', '#####...', '.###....'],
    ],
  },
  {
    key: 'cake',
    label: 'Party',
    color: '#ff7eb6',
    group: 'mood',
    frameMs: 260,
    frames: [
      ['..#..#..', '..#..#..', '........', '.######.', '.#.##.#.', '########', '########', '########'],
      ['...#..#.', '..#..#..', '........', '.######.', '.#.##.#.', '########', '########', '########'],
      ['.#..#...', '..#..#..', '........', '.######.', '.#.##.#.', '########', '########', '########'],
    ],
  },
  {
    key: 'tree',
    label: 'Christmas tree',
    color: '#5fd38d',
    group: 'mood',
    frameMs: 420,
    frames: [
      ['...##...', '..####..', '.######.', '..####..', '.######.', '########', '...##...', '...##...'],
      ['...##...', '..#.##..', '.####.#.', '..####..', '.#.####.', '####.###', '...##...', '...##...'],
      ['........', '..##.#..', '.#.####.', '..#.##..', '.####.#.', '#.######', '...##...', '...##...'],
    ],
  },
  {
    key: 'gift',
    label: 'Present',
    color: '#ff7eb6',
    group: 'mood',
    frameMs: 380,
    frames: [
      ['.##..##.', '#..##..#', '.######.', '########', '#..##..#', '#..##..#', '#..##..#', '########'],
      ['..#..#..', '.#.##.#.', '.######.', '########', '#..##..#', '#..##..#', '#..##..#', '########'],
    ],
  },
  {
    key: 'pumpkin',
    label: 'Pumpkin',
    color: '#ff9a3c',
    group: 'mood',
    frameMs: [900, 160, 500, 160],
    frames: [
      ['....#...', '.######.', '########', '#.####.#', '########', '#.#..#.#', '##.##.##', '.######.'],
      ['....#...', '.######.', '########', '########', '########', '#.#..#.#', '##.##.##', '.######.'],
      ['....#...', '.######.', '########', '#.####.#', '########', '#.#..#.#', '##.##.##', '.######.'],
      ['...#....', '.######.', '########', '#.####.#', '########', '#......#', '##.##.##', '.######.'],
    ],
  },
  {
    key: 'ghost',
    label: 'Ghost',
    color: '#e8ecf5',
    group: 'mood',
    frameMs: 340,
    frames: [
      ['..####..', '.######.', '##.##.##', '##.##.##', '########', '########', '########', '#.##.##.'],
      ['........', '..####..', '.######.', '##.##.##', '##.##.##', '########', '########', '.##.##.#'],
    ],
  },
  {
    key: 'firework',
    label: 'Fireworks',
    color: '#ffd166',
    group: 'mood',
    frameMs: [140, 140, 140, 160, 260, 320, 300],
    frames: [
      ['........', '........', '........', '........', '........', '........', '...#....', '...#....'],
      ['........', '........', '........', '........', '...#....', '...#....', '........', '........'],
      ['........', '........', '...#....', '...#....', '........', '........', '........', '........'],
      ['........', '...#....', '..###...', '...#....', '........', '........', '........', '........'],
      ['..#.#...', '...#....', '##.#.##.', '...#....', '..#.#...', '.#...#..', '........', '........'],
      ['#..#..#.', '.#...#..', '........', '#.....#.', '........', '.#...#..', '#..#..#.', '........'],
      ['........', '#.....#.', '........', '........', '........', '#.....#.', '........', '...#....'],
    ],
  },
  {
    key: 'flower',
    label: 'Flower',
    color: '#ff7eb6',
    group: 'mood',
    frameMs: 600,
    frames: [
      ['.#.#.#..', '..###...', '.##.##..', '..###...', '.#.#.#..', '...#....', '..##....', '...#....'],
      ['..#.#.#.', '...###..', '..##.##.', '...###..', '..#.#.#.', '...#....', '...##...', '...#....'],
    ],
  },
  {
    key: 'umbrella',
    label: 'Umbrella',
    color: '#7cc4ff',
    group: 'weather',
    frameMs: 300,
    frames: [
      ['#..#...#', '..####..', '.######.', '########', '...#....', '...#....', '.#.#....', '..#.....'],
      ['...#..#.', '#.####.#', '.######.', '########', '...#....', '...#....', '.#.#....', '..#.....'],
    ],
  },
  {
    key: 'rocket',
    label: 'Rocket',
    color: '#93e3fb',
    group: 'mood',
    frameMs: 150,
    frames: [
      ['...##...', '..####..', '..#..#..', '..####..', '.######.', '.#.##.#.', '...##...', '..#..#..'],
      ['...##...', '..####..', '..#..#..', '..####..', '.######.', '.#.##.#.', '..#..#..', '...##...'],
    ],
  },
  {
    key: 'star',
    label: 'Star',
    color: '#ffd166',
    group: 'mood',
    frameMs: [700, 200],
    frames: [
      ['...##...', '...##...', '########', '.######.', '..####..', '.######.', '.##..##.', '.#....#.'],
      ['........', '...##...', '..####..', '.######.', '..####..', '..#..#..', '........', '........'],
    ],
  },
  {
    key: 'startup',
    label: 'Starting up',
    color: '#93e3fb',
    group: 'status',
    once: true,
    frameMs: [150, 300, ...Array<number>(10).fill(100), 175, 175, 1100],
    frames: startupFrames,
  },
  { key: 'off', label: 'Off', color: '#000000', group: 'status', frameMs: 1000, frames: [blank] },
]

export const chestKeys = chestAnimations.map((a) => a.key) as [string, ...string[]]

/** Keys of drawn animations start with this, so they never clash with the built-in ones. */
export const CUSTOM_PREFIX = 'custom-'
export const chestKeyPattern = /^(custom-[a-z0-9]{1,24}|[a-z]{2,20})$/

export function customToAnimation(c: CustomChestAnimation): ChestAnimation {
  return { key: c.key, label: c.label, color: c.color, frameMs: c.frameMs, frames: c.frames, group: 'custom' }
}

/** The built-in animations followed by the drawn ones. */
export function allChestAnimations(custom: CustomChestAnimation[] = []): ChestAnimation[] {
  return [...chestAnimations, ...custom.map(customToAnimation)]
}

export function chestAnimation(key: string, custom: CustomChestAnimation[] = []): ChestAnimation {
  return chestAnimations.find((a) => a.key === key) ?? custom.map(customToAnimation).find((a) => a.key === key) ?? chestAnimations[0]!
}

export function frameDuration(animation: ChestAnimation, index: number): number {
  const ms = animation.frameMs
  return Array.isArray(ms) ? ms[index % ms.length]! : ms
}

/** Each frame as 8 row bytes, leftmost LED the highest bit: the shape a MAX7219 takes. */
export function frameBytes(frame: string[]): number[] {
  return frame.map((row) => row.split('').reduce((byte, ch, i) => (ch === '#' ? byte | (0x80 >> i) : byte), 0))
}
