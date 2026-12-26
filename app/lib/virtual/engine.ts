// The virtual robot's brain: what firmware/picobot.py does on the board, done in a browser tab.
// It talks to the server over the same robot routes (/api/device/announce, heartbeat, converse,
// audio, music) with a robot's id and secret, so everything the server does for a real robot it does
// for this one. What differs is the body: the screen, chest, arms, speaker and microphone are the
// page's (see `view`, which the page draws, and `VirtualSound`).
//
// The behaviour follows picobot.py function by function (the names are kept: poke, idle, express,
// go_to_sleep, say, converse, run), so that a change there has an obvious place here. It knows
// nothing about Vue or the DOM: the tests run it in Node against the built server.
import type { ScreenCard } from '~~/shared/card'
import type { ChestAnimation } from '~~/shared/chest'
import { chestAnimations } from '~~/shared/chest'
import type { ClockDesign, ClockPalette } from '~~/shared/clock'
import type { ShowAct, ShowScore, ShowStep } from '~~/shared/demo'
import { describeCommand, type Command } from '~~/shared/protocol'
import { buttonKeys, buttonLabels, pressLabels } from '~~/shared/buttons'
import type { ButtonKey, PressKey, RobotButtons } from '~~/shared/buttons'
import type { PlayingCard } from '~~/shared/playing'
import type { TickerCard } from '~~/shared/ticker'
import { PICTURE_BYTES } from '~~/shared/picture'
import { reaction } from '~~/shared/reactions'
import { chimeMs } from '~~/shared/startup'
import type { ChimeNote } from '~~/shared/startup'
import { fromWire } from '~~/shared/tones'
import type { RobotTones, ToneMoment } from '~~/shared/tones'
import type { RobotWeather } from '~~/shared/weather'

/** The parts this robot was "built" with. Switch one off to see what the robot does without it. */
export interface VirtualParts {
  /** The chest lights: the red MAX7219 module, a colour WS2812 panel, or none. */
  chest: 'max7219' | 'ws2812' | 'none'
  /** Speaker and microphone (they come as a pair in the firmware's settings). */
  audio: boolean
  arms: boolean
  touch: boolean
  presence: boolean
  knob: boolean
  /** The three touch buttons on its base. */
  buttons: boolean
}
export const defaultParts: VirtualParts = { chest: 'max7219', audio: true, arms: true, touch: true, presence: false, knob: false, buttons: true }

export interface LogLine { at: number; kind: 'in' | 'out' | 'note' | 'heard' | 'said'; text: string }

/** Everything the page draws. The engine changes it; the page only reads it. */
export interface VirtualView {
  power: 'off' | 'starting' | 'on'
  /** How the connection to the server is: fine, not answering, taken over by another window, or the robot was removed. */
  link: 'ok' | 'lost' | 'elsewhere' | 'removed'
  mode: 'idle' | 'listening' | 'thinking' | 'speaking' | 'sleeping' | 'clock' | 'show'
  screen: 'eyes' | 'neural' | 'clock' | 'text' | 'speed' | 'picture' | 'playing' | 'ticker'
  /** A picture on its face (the screen's own dots), while the screen shows one. */
  picture: Uint8Array | null
  /** The song on its face: what it says, and when it began. */
  song: { card: PlayingCard; began: number } | null
  /** The stopwatch, a timer or the like on its face, and when it began. */
  ticker: { card: TickerCard; began: number } | null
  /** A reaction to play (shared/reactions.ts): change `n` to play it; an empty name stops the one playing. */
  scene: { name: string; n: number }
  /** A move of the eyes (a nod, a shake): change `n` to make it. */
  eyes: { name: string; n: number }
  /** The seasonal look it wears ('' for none), as the server worked it out. */
  season: string
  /** The speed test's dial, while the screen shows it. */
  speed: SpeedView | null
  expression: string
  text: string[] | null
  /** A card on the screen (shared/card.ts), while `screen` is 'text'. */
  card: ScreenCard | null
  clock: { face: string; colors: ClockPalette | null; hour24: boolean; showSeconds: boolean; showDate: boolean; own: ClockDesign | null } | null
  /** The volume ring over the face, while the knob is being turned. */
  volumeRing: { level: number; muted: boolean } | null
  /** 0-100: the screen's backlight. */
  brightness: number
  chest: string
  chestColor: string | null
  /** Frames the server drew (scrolling words, a countdown), instead of a named animation. */
  chestFrames: ChestAnimation | null
  chestBrightness: number
  /** Change `n` to play a gesture. */
  gesture: { name: string; n: number }
  /** Arms moved to exact servo angles (the Move sliders), in the preview's degrees above rest. */
  arms: { left: number | null; right: number | null; n: number }
  /** Change to play the power-on show. */
  boot: number
  look: Record<string, unknown> | null
  weather: RobotWeather | null
  volume: number
  muted: boolean
  present: boolean
  busy: boolean
  /** What it is saying, as a caption (also shown when there is no voice). */
  saying: string
  /** How far through `saying` its voice is, 0 to 1 (1 when it has finished or nothing is being said). */
  sayingAt: number
  heard: string
  music: string | null
  /** The microphone is open for a question. */
  recording: boolean
  micLevel: number
  /** In a conversation: after each answer it listens again by itself. */
  talking: boolean
  /** It is listening but the page has no microphone: type the answer. Counts down in seconds. */
  typeNow: number
  /** The wake word: listening for it, off, or why not. */
  wake: 'off' | 'listening' | 'no-mic' | 'problem'
  wakeNote: string
  robotName: string
  recordSeconds: number
  log: LogLine[]
}

/** What the speed test's dial shows (firmware/speed.py's Gauge). */
export interface SpeedView {
  phase: 'wait' | 'find' | 'ping' | 'down' | 'up' | 'done' | 'fail'
  /** The speed right now, while it measures. */
  mbps: number
  /** The result, once it is done. */
  down: number
  up: number
  ping: number | null
}

export function blankView(): VirtualView {
  return {
    power: 'off', link: 'ok', mode: 'idle', screen: 'eyes', scene: { name: '', n: 0 }, eyes: { name: '', n: 0 }, season: '', picture: null, song: null, ticker: null, speed: null, expression: 'neutral', text: null, card: null, clock: null, volumeRing: null, brightness: 80,
    chest: 'heartbeat', chestColor: null, chestFrames: null, chestBrightness: 40, gesture: { name: '', n: 0 }, arms: { left: null, right: null, n: 0 }, boot: 0,
    look: null, weather: null, volume: 70, muted: false, present: true, busy: false, saying: '', sayingAt: 1, heard: '', music: null, recording: false, micLevel: 0, talking: false, typeNow: 0,
    wake: 'off', wakeNote: '', robotName: '', recordSeconds: 5, log: [],
  }
}

/** A sound that is playing: a reply's voice or music. */
export interface Playback {
  /** Resolves when it has played to the end (false) or was stopped (true). */
  done: Promise<boolean>
  stop(): void
  /** How many bytes of the 16-bit sound have come out of the speaker so far. */
  played(): number
}

/** The page's speaker and microphone. Null in tests and wherever there is no sound to be had. */
export interface VirtualSound {
  /** Plays raw 16-bit mono samples as they arrive. `volume` is 0-100. */
  play(body: ReadableStream<Uint8Array>, sampleRate: number, volume: number): Playback
  beeps(notes: [number, number][], volume: number): void
  chime(key: string, volume: number): void
  /** A few notes, such as a listening tone (shared/tones.ts). */
  notes(notes: ChimeNote[], volume: number): void
  /** Whether a microphone can be used right now ('insecure': the browser refuses on a page that isn't https). */
  mic(): 'ok' | 'insecure' | 'denied' | 'none'
  /** Records up to `seconds` at 16 kHz; stops early when keepGoing() turns false. `onPiece` gets the sound as it is made. `onOpen` is called once the microphone hears, and says how many milliseconds from then to leave out. */
  record(seconds: number, keepGoing: () => boolean, onLevel: (level: number) => void, onPiece?: (samples: Int16Array) => void, onOpen?: () => number): Promise<Int16Array>
  /** Opens the microphone and hands over 16 kHz samples until the returned function is called. */
  listen(onChunk: (samples: Int16Array) => void): Promise<() => void>
}

export interface VirtualIo {
  /** The portal's address ('' in the browser: the page's own). */
  base: string
  fetch: typeof fetch
  /** A wait that keeps time in a background tab too. */
  sleep(ms: number): Promise<void>
  sound: VirtualSound | null
}

export interface Credentials { id: string; secret: string; session: string; firmware: string }

interface Config {
  version: number
  name?: string
  pollMs?: number
  face: Record<string, unknown> & { brightness?: number; idleExpression?: string; sleepAfterMinutes?: number; thinkingStyle?: string; season?: string }
  clock?: { enabled?: boolean; face?: string; afterMinutes?: number; hour24?: boolean; showSeconds?: boolean; showDate?: boolean; whileAsleep?: string; wakeOn?: Record<string, boolean>; colors?: ClockPalette; own?: ClockDesign }
  chest: { brightness?: number; idleAnimation?: string; colors?: Record<string, string>; custom?: Record<string, unknown> }
  voice: { volume?: number; level?: number; muted?: boolean; recordSeconds?: number; listenSeconds?: number }
  presence?: { enabled?: boolean; awayMinutes?: number; wake?: boolean }
  /** What each press of a touch button does: something of its own, or 'ask' (the server). */
  buttons?: RobotButtons
  motion: { armRest?: number; armUp?: number; gestureWithMood?: boolean }
  startup?: { enabled?: boolean; chime?: string }
  wake?: { enabled?: boolean; chime?: boolean }
  /** The sounds around listening (shared/tones.ts); a moment without notes is silent. */
  tones?: RobotTones
  /** The show it can play by itself, while a demo is on (shared/demo.ts). */
  demo?: { on?: boolean; score?: ShowScore }
}

type Cmd = Command & { id: number; audio?: AudioRef | null }
interface AudioRef { id: string; bytes?: number; sampleRate?: number; live?: boolean }
interface Reply { say?: string; audio?: AudioRef | null; expression?: string; chest?: string; gesture?: string; after?: string | null; heard?: string; eyes?: string | null; again?: 'talk' | 'answer' | null; open?: boolean; card?: ScreenCard | null }
/** How it came to be listening: a tap for one question, a conversation begun or going on, an answer to what it asked. */
type Asked = 'tap' | 'talk' | 'more' | 'answer'

const builtInChest = new Set(chestAnimations.map((a) => a.key))
const defaults: Config = { version: 0, face: { brightness: 80, idleExpression: 'neutral', sleepAfterMinutes: 30 }, chest: { brightness: 40, idleAnimation: 'heartbeat' }, voice: { volume: 70, recordSeconds: 5 }, motion: { armRest: 20, armUp: 110 } }

/** `seconds` of 0: until it is taken away. It counts from when it was first seen (`since`). */
interface Panel { seconds: number; since: number | null }
/** Something that runs for a while (firmware/ticker.py). `under`: the timer that counting or breathing covers meanwhile. */
interface Running extends Panel { card: TickerCard; began: number; under: Running | null }
const passing = (t: Running) => t.card.kind === 'count' || t.card.kind === 'breathe'

export class VirtualRobot {
  parts: VirtualParts = { ...defaultParts }
  /** Resting is counted in seconds instead of minutes, to see the clock and sleep without the wait. */
  quick = false

  private me: Credentials | null = null
  private cfg: Config = defaults
  private configVersion: number | null = null
  private run = 0 // goes up at every start and stop: loops from an earlier run end themselves
  private startedAt = 0
  private done: { id: number; ok: boolean; error?: string }[] = []
  private events: { type: string; detail?: string }[] = []
  private lastActive = 0
  private revertAt: number | null = null
  private clockUntil: number | null = null
  private holdUntil: number | null = null
  private chestUntil: number | null = null
  private chestAfter: string | null = null
  private ringUntil: number | null = null
  private sayingUntil: number | null = null
  private awaySleep = false
  private presentSince = 0
  private knobAt = 0
  private knobNews: string | null = null
  private interrupted = false
  private speaking: Playback | null = null
  private musicPlaying: Playback | null = null
  private talkHeld = false
  private fingers = Object.fromEntries(buttonKeys.map((k) => [k, { downAt: null, upAt: 0, taps: 0, skip: false }])) as Record<ButtonKey, { downAt: number | null; upAt: number; taps: number; skip: boolean }>
  private asking = false // a question is being recorded or answered
  private closing = false // told to end the conversation
  private cuts = 0 // times somebody cut in while it spoke
  private talkCut = 0 // when that last happened in a conversation
  private tappedAt = 0 // when a button that talks was last pressed
  private hurry = false // something was just asked with a button: check in now, not in two seconds
  private recordStop = false
  /** Until then what the wake word's microphone picks up is its own tone. */
  private deafUntil = 0
  private audioVolume = 70
  private todo: Cmd[] = []
  private chain: Promise<unknown> = Promise.resolve()
  private typed: ((text: string) => void) | null = null
  private wakeOn = false
  private wakeOut: Uint8Array[] = []
  private wakeInbox: Record<string, unknown>[] = []
  private failures = 0
  private sceneUntil: number | null = null
  private showing = false
  private showStop = false
  private speedOn = false
  /** What stands in for the eyes when it has nothing better to do (firmware: Robot.use_panels). */
  private picture: (Panel & { id: string; bytes: Uint8Array }) | null = null
  private song: (Panel & { card: PlayingCard; began: number; own: boolean }) | null = null
  private ticker: Running | null = null
  private kept = new Map<string, Uint8Array>()

  constructor(private io: VirtualIo, public view: VirtualView) {}

  // --- small helpers ------------------------------------------------------------------------

  private now = () => Date.now()
  private unit = () => (this.quick ? 1000 : 60_000)
  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { 'x-robot-id': this.me!.id, authorization: `Bearer ${this.me!.secret}`, 'x-virtual-session': this.me!.session, ...extra }
  }

  private log(kind: LogLine['kind'], text: string) {
    this.view.log.unshift({ at: this.now(), kind, text })
    if (this.view.log.length > 80) this.view.log.length = 80
  }

  /** Something worth knowing later (the Diagnostics page lists it): sent with the next heartbeat. */
  private note(what: string, detail = '') {
    this.log('note', detail ? `${what}: ${detail}` : what)
    if (this.events.filter((e) => e.type === 'log').length < 20) this.events.push({ type: 'log', detail: `${what}|${detail}`.slice(0, 190) })
  }

  private event(type: string, detail?: string) {
    if (this.events.length >= 40) this.events.shift()
    this.events.push(detail !== undefined ? { type, detail } : { type })
  }

  private async post<T>(path: string, body: unknown, extra: Record<string, string> = {}): Promise<T> {
    const res = await this.io.fetch(`${this.io.base}${path}`, { method: 'POST', headers: this.headers({ 'content-type': 'application/json', ...extra }), body: JSON.stringify(body) })
    if (!res.ok) throw new HttpError(res.status, await res.text().catch(() => ''))
    return (await res.json()) as T
  }

  /** One thing at a time on the speaker and the microphone: a reply, something it was told to say, a question. */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job, job)
    this.chain = run.catch(() => {})
    return run
  }

  // --- face and chest ---------------------------------------------------------------------------

  private faceSet(expression: string) {
    this.stopScene()
    this.view.screen = 'eyes'
    this.view.text = null
    this.view.expression = expression
  }

  private neural(on: boolean) {
    if (on) this.stopScene()
    if (on) this.view.screen = 'neural'
    else if (this.view.screen === 'neural') this.view.screen = 'eyes'
  }

  private showText(...lines: string[]) {
    this.stopScene()
    this.view.screen = 'text'
    this.view.card = null
    this.view.text = lines.map((l) => String(l).slice(0, 12))
  }

  /** Something it was asked for in big letters: until the face is set again. */
  private showCard(card: ScreenCard) {
    this.stopScene()
    this.view.screen = 'text'
    this.view.text = null
    this.view.card = card
  }

  private chestPlay(key: string, seconds?: number | null, then?: string) {
    if (!builtInChest.has(key) && !(this.cfg.chest.custom && key in this.cfg.chest.custom)) key = 'heartbeat'
    this.view.chest = key
    this.view.chestFrames = null
    this.view.chestColor = this.cfg.chest.colors?.[key] ?? null
    this.chestUntil = seconds ? this.now() + seconds * 1000 : null
    this.chestAfter = then ?? null
  }

  /** Frames from the server, as hex (16 digits a frame): scrolling words, a countdown, a doodle. */
  private chestFrames(hexed: string, ms = 100, loops = 1, seconds?: number, label?: string) {
    const frames = (hexed.match(/[0-9a-f]{16}/g) ?? []).map((f) => Array.from({ length: 8 }, (_, r) => parseInt(f.slice(r * 2, r * 2 + 2), 16).toString(2).padStart(8, '0').replace(/1/g, '#').replace(/0/g, '.')))
    if (!frames.length) return
    ms = Math.max(20, Math.round(ms))
    this.view.chest = '_matrix'
    this.view.chestColor = this.cfg.chest.colors?.notification ?? null
    this.view.chestFrames = { key: '_matrix', label: label ?? 'Drawn frames', color: this.cfg.chest.colors?.notification ?? '#ff3b30', frameMs: ms, frames, group: 'status' }
    this.chestAfter = null
    // Played `loops` times, or over and over for `seconds` (ten, when neither is given).
    if (loops) this.chestUntil = this.now() + (seconds ? seconds * 1000 : frames.length * ms * loops)
    else this.chestUntil = this.now() + (seconds ?? 10) * 1000
  }

  private idle(face = true) {
    this.view.mode = 'idle'
    if (face) {
      this.neural(false)
      this.faceSet(this.cfg.face.idleExpression ?? 'neutral')
    }
    this.chestPlay(this.cfg.chest.idleAnimation ?? 'heartbeat')
  }

  /** There is a card on the face that hasn't had its seconds yet. */
  private reading(): boolean {
    return Boolean(this.view.screen === 'text' && this.view.card && this.revertAt && this.revertAt > this.now())
  }

  /**
   * Listening, for all to see. When it listens on after an answer (`on`), a card that came with that
   * answer stays up for its time: an address is there to be typed over (firmware: look_listening).
   */
  private lookListening(on = false) {
    this.view.mode = 'listening'
    if (!(on && this.reading())) this.faceSet('listening')
    this.chestPlay('listening')
  }

  private express(expression: string, seconds?: number | null) {
    this.faceSet(expression)
    this.revertAt = seconds ? this.now() + seconds * 1000 : null
  }

  /**
   * A reaction: the face, the chest and the arms doing one thing together, then back to how it was.
   * The picture plays the steps (the same list the board plays). False for one it doesn't know.
   */
  private react(name: string | null | undefined): boolean {
    const r = reaction(name)
    if (!r) return false
    if (this.view.screen !== 'eyes') {
      this.view.screen = 'eyes'
      this.view.text = null
    }
    this.view.scene = { name: r.key, n: this.view.scene.n + 1 }
    this.sceneUntil = this.now() + r.ms
    this.revertAt = this.sceneUntil
    return true
  }

  /** Anything else that takes the face ends a reaction that is still playing. */
  private stopScene() {
    if (this.sceneUntil === null) return
    this.sceneUntil = null
    this.view.scene = { name: '', n: this.view.scene.n + 1 }
  }

  /** A nod, a shake, a roll of the eyes. */
  private eyesMove(name: string | null | undefined) {
    if (name) this.view.eyes = { name, n: this.view.eyes.n + 1 }
  }

  private bright(level?: number) {
    this.view.brightness = level ?? this.cfg.face.brightness ?? 80
    this.view.chestBrightness = this.cfg.chest.brightness ?? 40
  }

  /** Something happened: a touch, talking to it ('voice') or the portal ('command'). False when it is resting and the clock settings say this shouldn't wake it. */
  private poke(source?: 'touch' | 'voice' | 'command'): boolean {
    const resting = this.view.mode === 'clock' || this.view.mode === 'sleeping'
    const wakeOn = this.cfg.clock?.wakeOn ?? {}
    if (resting && source && wakeOn[source] === false) {
      if (source === 'touch') return false
      // It still answers or shows what was asked, then goes back to resting a few seconds later.
      this.view.mode = 'idle'
      this.bright()
      this.holdUntil = this.now() + 8000
      return false
    }
    this.lastActive = this.now()
    this.holdUntil = null
    this.clockUntil = null
    if (resting) {
      this.bright()
      this.idle()
    }
    return true
  }

  private showClock(seconds?: number | null, face?: string | null): boolean {
    const c = this.cfg.clock ?? {}
    this.view.mode = 'clock'
    this.view.screen = 'clock'
    this.view.clock = { face: face || c.face || 'classic', colors: c.colors ?? null, hour24: c.hour24 ?? true, showSeconds: c.showSeconds ?? true, showDate: c.showDate ?? true, own: c.own ?? null }
    this.clockUntil = seconds ? this.now() + seconds * 1000 : null
    return true
  }

  private goToSleep() {
    this.awaySleep = false
    this.neural(false)
    const c = this.cfg.clock ?? {}
    if (c.enabled && (c.whileAsleep ?? 'clock') === 'clock') this.showClock()
    else this.faceSet('sleepy')
    this.chestPlay('sleeping')
    this.view.mode = 'sleeping'
    this.clockUntil = null
    this.bright(Math.max(5, Math.floor((this.cfg.face.brightness ?? 80) / 4)))
  }

  private thinking(on: boolean) {
    if (!on) return this.idle()
    this.view.mode = 'thinking'
    if ((this.cfg.face.thinkingStyle ?? 'neural') === 'neural') this.neural(true)
    else this.faceSet('thinking')
    this.chestPlay('thinking')
  }

  private gesture(name: string): boolean {
    if (!this.parts.arms) return false
    this.view.gesture = { name, n: this.view.gesture.n + 1 }
    return true
  }

  private useConfig(cfg: Config) {
    this.cfg = cfg
    this.configVersion = cfg.version
    this.view.look = cfg.face
    this.view.season = cfg.face.season ?? ''
    this.view.robotName = cfg.name ?? ''
    this.view.recordSeconds = cfg.voice.listenSeconds ?? cfg.voice.recordSeconds ?? 5
    // Just after the knob was turned, the server may still be sending the volume from before.
    if (!(this.knobAt && this.now() - this.knobAt < 8000)) {
      this.view.volume = cfg.voice.level ?? cfg.voice.volume ?? 70
      this.view.muted = Boolean(cfg.voice.muted)
      this.audioVolume = cfg.voice.volume ?? 70
    }
    if (this.view.mode === 'idle' && ['picture', 'playing', 'ticker'].includes(this.view.screen)) this.chestPlay(cfg.chest.idleAnimation ?? 'heartbeat')
    else if (this.view.mode === 'idle') this.idle()
    else if (this.view.screen === 'clock') {
      if (cfg.clock?.enabled) this.showClockAgain()
      else if (this.view.mode === 'clock') this.idle()
      else this.faceSet('sleepy')
    }
    this.bright(this.view.mode === 'sleeping' ? Math.max(5, Math.floor((cfg.face.brightness ?? 80) / 4)) : undefined)
    this.view.chestColor = this.view.chest === '_matrix' ? cfg.chest.colors?.notification ?? null : cfg.chest.colors?.[this.view.chest] ?? null
  }

  private showClockAgain() {
    const mode = this.view.mode
    const until = this.clockUntil
    this.showClock()
    this.view.mode = mode
    this.clockUntil = until
  }

  /** The speaker's volume right now (0 when muted). */
  private loudness(): number {
    return this.audioVolume
  }

  private hasTone(moment: ToneMoment): boolean {
    return Boolean(this.parts.audio && this.io.sound && this.loudness() > 0 && this.cfg.tones?.[moment]?.length)
  }

  /** One of the little sounds around listening (firmware: Robot.tone). Returns how long it takes, in milliseconds. */
  private tone(moment: ToneMoment): number {
    if (!this.hasTone(moment)) return 0
    const notes = fromWire(this.cfg.tones![moment])
    this.io.sound!.notes(notes, this.loudness())
    // (And a little longer: a computer's speaker lags behind.)
    const ms = chimeMs({ notes }) + 80
    this.deafUntil = this.now() + ms
    return ms
  }

  // --- switching on and off ---------------------------------------------------------------------

  get on(): boolean {
    return this.view.power !== 'off'
  }

  /** What a real robot tells the server about how it was built. */
  private capabilities() {
    const p = this.parts
    return { matrix: p.chest === 'none' ? false : p.chest, audio: p.audio ? 'i2s' : false, servos: p.arms, touch: p.touch ? 'pad' : false, presence: p.presence, knob: p.knob, buttons: p.buttons ? { left: 1, center: 2, right: 3 } : false, virtual: true, life: 1, show: true, speedtest: true, talk: 1, panels: 1, ticker: 1, sketches: 1 }
  }

  private async announce() {
    await this.post('/api/device/announce', { id: this.me!.id, secret: this.me!.secret, board: 'virtual', firmware: this.me!.firmware, capabilities: this.capabilities() })
  }

  /** The parts changed while it is on: the server is told, as it would be after a rebuild and restart. */
  async setParts(parts: VirtualParts) {
    const had = this.parts
    this.parts = { ...parts }
    if (!this.on || !this.me) return
    if (had.presence !== parts.presence) {
      this.view.present = true
      this.presentSince = this.now()
    }
    if (!parts.audio) {
      this.speaking?.stop()
      this.musicPlaying?.stop()
    }
    await this.announce().catch(() => {})
  }

  /**
   * Switches it on: the power-on show, then it checks in every couple of seconds until stop().
   * `built` is what a real robot has in its files from when they were made: how it looks and
   * whether it plays the show, known before it has reached the server.
   */
  async start(me: Credentials, built: { show?: boolean; chime?: string; volume?: number; look?: Record<string, unknown> | null } = {}) {
    this.stop()
    const run = ++this.run
    this.me = me
    Object.assign(this.view, { ...blankView(), log: this.view.log, power: 'starting', look: built.look ?? null })
    this.cfg = defaults
    this.startedAt = this.lastActive = this.presentSince = this.now()
    this.done = []
    this.events = []
    this.todo = []
    this.picture = this.song = this.ticker = null
    this.chain = Promise.resolve()
    this.configVersion = null
    this.failures = 0
    this.interrupted = false
    this.knobAt = 0
    this.knobNews = null
    this.log('note', 'Switched on.')
    if (built.show !== false) {
      this.view.boot += 1
      this.view.chest = 'startup'
      if (this.parts.audio && built.chime && built.chime !== 'off') this.io.sound?.chime(built.chime, built.volume ?? 70)
      await this.io.sleep(3100)
      if (run !== this.run) return
    }
    try {
      await this.announce()
    } catch (error) {
      if (run !== this.run) return
      if (error instanceof HttpError && error.status === 401) {
        this.stop()
        this.view.link = 'removed'
        return
      }
      this.view.link = 'lost'
    }
    this.view.power = 'on'
    this.bright()
    this.idle()
    this.lastActive = this.now()
    if (this.parts.arms) this.gesture('center')
    void this.heartbeats(run)
    void this.work(run)
    void this.inputs(run)
    void this.wakeLoop(run)
  }

  stop() {
    this.run++
    this.speaking?.stop()
    this.musicPlaying?.stop()
    this.speaking = this.musicPlaying = null
    this.typed?.('')
    this.typed = null
    this.todo = []
    this.wakeOn = this.asking = false
    if (this.view.power !== 'off') this.log('note', 'Switched off.')
    Object.assign(this.view, { power: 'off', busy: false, recording: false, talking: false, saying: '', sayingAt: 1, music: null, typeNow: 0, wake: 'off', volumeRing: null, speed: null, picture: null, song: null, screen: 'eyes' })
  }

  // --- the loops -------------------------------------------------------------------------------

  private async heartbeats(run: number) {
    while (run === this.run) {
      let poll = 2000
      try {
        poll = await this.beat()
        if (run !== this.run) return
        if (this.failures >= 5) this.note('Back in touch with the server', `after ${this.failures} missed check-ins`)
        this.failures = 0
        this.view.link = 'ok'
      } catch (error) {
        if (run !== this.run) return
        if (error instanceof HttpError && (error.status === 401 || error.status === 409)) return
        this.failures += 1
        if (this.failures >= 3) this.view.link = 'lost'
        if (this.failures >= 2 && this.events.some((e) => e.type === 'press')) {
          // Asked with a button and never delivered: said now, not carried out minutes later.
          this.events = this.events.filter((e) => e.type !== 'press')
          this.cannotAsk()
        }
        if (this.failures % 5 === 0 && this.view.mode === 'idle') this.chestPlay('wifi', 4)
      }
      // A button that asks the server something ends the pause early.
      const until = this.now() + poll
      while (run === this.run && !this.hurry && this.now() < until) await this.io.sleep(Math.min(60, Math.max(1, until - this.now())))
    }
  }

  /** One check-in: says how it is, hands in results, gets settings and things to do. Returns how long to wait. */
  private async beat(): Promise<number> {
    const v = this.view
    this.hurry = false
    const sent = { done: this.done.slice(), events: this.events.slice() }
    const news = this.knobNews
    const body = {
      state: {
        expression: v.screen === 'eyes' ? v.expression : v.screen,
        picture: this.picture?.id ?? '',
        chest: v.chest,
        mode: v.mode,
        uptime: Math.round((this.now() - this.startedAt) / 1000),
        firmware: this.me!.firmware,
        music: Boolean(this.musicPlaying),
        present: this.parts.presence ? v.present : null,
      },
      configVersion: this.configVersion,
      done: sent.done,
      events: news ? [...sent.events, { type: 'volume', detail: news }] : sent.events,
    }
    let answer: { commands?: Cmd[]; pollMs?: number; config?: Config; weather?: RobotWeather | null }
    try {
      answer = await this.post('/api/device/heartbeat', body)
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        // The server forgot this robot: it was removed in the portal.
        this.stop()
        this.view.link = 'removed'
      } else if (error instanceof HttpError && error.status === 409) {
        this.stop()
        this.view.link = 'elsewhere'
      }
      throw error
    }
    this.done = this.done.slice(sent.done.length)
    this.events = this.events.filter((e) => !sent.events.includes(e))
    if (news && this.knobNews === news) this.knobNews = null
    if (answer.config) {
      this.useConfig(answer.config)
      void this.keepPictures(answer.config.demo?.score)
    }
    if ('weather' in answer) this.view.weather = answer.weather ?? null
    if (!this.todo.length) this.interrupted = false
    this.todo.push(...(answer.commands ?? []))
    if (this.done.length > 40) this.done.splice(0, this.done.length - 40)
    return answer.pollMs ?? 2000
  }

  /**
   * Carries out what the server asked, one thing after the other. The board does this inside its
   * check-in and so goes quiet while it speaks; here the check-ins carry on meanwhile, so the
   * portal keeps seeing what it is doing.
   */
  private async work(run: number) {
    while (run === this.run) {
      const cmd = this.todo.shift()
      if (!cmd) {
        await this.io.sleep(50)
        continue
      }
      await this.runCommand(cmd)
    }
  }

  /** What picobot.py's watch_inputs does between presses: faces going back, resting, dozing off. */
  private async inputs(run: number) {
    while (run === this.run) {
      await this.io.sleep(100)
      if (run !== this.run) return
      this.watchButtons()
      const now = this.now()
      const v = this.view
      if (this.sceneUntil && now > this.sceneUntil) this.sceneUntil = null // (the picture ends it by itself)
      if (this.revertAt && now > this.revertAt) {
        this.revertAt = null
        if (v.mode === 'idle' && v.screen !== 'speed') this.faceSet(this.cfg.face.idleExpression ?? 'neutral')
        else if (v.mode === 'listening' && v.screen === 'text') this.faceSet('listening') // the card has been up long enough
      }
      if (this.clockUntil && now > this.clockUntil) {
        this.clockUntil = null
        if (v.mode === 'clock') this.idle()
      }
      if (this.holdUntil && now > this.holdUntil) this.holdUntil = null
      if (this.chestUntil && now > this.chestUntil) this.chestPlay(this.chestAfter ?? this.cfg.chest.idleAnimation ?? 'heartbeat')
      if (this.ringUntil && now > this.ringUntil) {
        this.ringUntil = null
        v.volumeRing = null
      }
      if (this.sayingUntil && now > this.sayingUntil) {
        this.sayingUntil = null
        v.saying = ''
        v.heard = ''
      }
      this.usePanels(now)
      if ((v.mode === 'idle' || v.mode === 'clock') && !this.holdUntil && !v.busy) {
        // (A picture or a song on its face stays up: it neither dozes off nor turns into a clock.)
        const shows = Boolean(this.picture || this.song || (this.ticker && !this.ticker.card.paused && (this.ticker.since === null || this.now() - this.ticker.since < 14_400_000)))
        const quiet = now - this.lastActive
        const sleepAfter = this.cfg.face.sleepAfterMinutes ?? 30
        const c = this.cfg.clock ?? {}
        const pres = this.cfg.presence ?? {}
        const watching = this.parts.presence && pres.enabled !== false
        const away = watching && !v.present ? now - this.presentSince : 0
        if (watching && pres.awayMinutes && away > pres.awayMinutes * this.unit()) {
          // Nobody has been there for a while: it nods off, and wakes when someone comes back.
          this.goToSleep()
          this.awaySleep = true
        } else if (sleepAfter && !shows && quiet > sleepAfter * this.unit() && !(watching && v.present)) {
          this.goToSleep()
          this.awaySleep = Boolean(watching)
        } else if (v.mode === 'idle' && c.enabled && !shows && quiet > (c.afterMinutes ?? 5) * this.unit()) this.showClock()
      }
    }
  }

  // --- what a person does to it ----------------------------------------------------------------

  /** A tap on its head. While it speaks, that is "be quiet", not a pat. */
  pat() {
    if (!this.on || !this.parts.touch) return
    if (this.cutIn()) return
    this.event('touch')
    this.log('out', 'A pat on the head.')
    this.dropPanels() // a picture, a timer or a song goes away
    if (this.musicPlaying) this.musicPlaying.stop()
    if (this.showing) return void (this.showStop = true) // and the show
    if (this.view.busy) return
    if (this.poke('touch')) this.react('pat')
  }

  /** A long touch: it listens. */
  hold() {
    if (!this.on || !this.parts.touch || !this.parts.audio || this.view.busy || this.showing) return
    this.event('hold')
    this.log('out', 'A long touch: listening.')
    this.listen()
  }

  /**
   * The talk button going down. Held, it listens for as long as it is held (like the button on the
   * board); while it speaks, it cuts in first ("wait, I meant...").
   */
  talkDown() {
    if (!this.on) return
    if (this.showing) return void (this.showStop = true)
    if (this.secondTap()) return
    if (this.view.recording || this.typed) return this.endListening()
    if (this.talkHeld) return
    this.talkHeld = true
    const cut = this.cutIn()
    if (!this.parts.audio) return this.log('note', 'The talk button does nothing without a microphone and speaker.')
    if (this.view.busy && !cut) return
    this.event('button')
    this.log('out', 'The talk button.')
    this.tappedAt = this.now()
    this.listen(() => this.talkHeld || this.view.talking)
  }

  talkUp() {
    this.talkHeld = false
  }

  /** A click instead of a hold: it listens for the usual few seconds; a second click ends it early. */
  talkClick() {
    if (!this.on) return
    if (this.showing) return void (this.showStop = true)
    if (this.secondTap()) return
    if (this.view.recording || this.typed) return this.endListening()
    const cut = this.cutIn()
    if (!this.parts.audio) return this.log('note', 'The talk button does nothing without a microphone and speaker.')
    if (this.view.busy && !cut) return
    this.event('button')
    this.log('out', 'The talk button.')
    this.tappedAt = this.now()
    this.listen()
  }

  /** The Conversation button on the page: starts one, or ends the one going on. */
  conversation() {
    if (!this.on) return
    if (this.view.talking) return this.endConversation()
    if (this.showing) return void (this.showStop = true)
    if (!this.parts.audio) return this.log('note', 'It can\'t talk with you without a microphone and speaker.')
    if (this.view.recording || this.typed || (this.wakeOn && this.view.mode === 'listening')) return this.makeConversation()
    const cut = this.cutIn()
    if ((this.view.busy || this.asking) && !cut) return
    this.event('button')
    this.log('out', 'A conversation.')
    this.listen(undefined, true)
  }

  private endConversation() {
    this.log('out', 'The conversation is over.')
    this.closing = true
    this.view.talking = false
    this.talkCut = 0
    if (this.wakeOn) this.wakeSend({ type: 'enough' })
    if (this.cutIn()) this.talkCut = 0
    this.endListening()
  }

  /** What it is listening to now begins a conversation. */
  private makeConversation() {
    this.tappedAt = 0
    this.view.talking = true
    this.log('out', 'A second tap: a conversation.')
    if (this.wakeOn) this.wakeSend({ type: 'talk' })
  }

  /** The talk button, pressed again right after the first time: this is a conversation. Pressed later, through the wake word's connection: never mind. */
  private secondTap(): boolean {
    const v = this.view
    const listening = v.recording || Boolean(this.typed) || (this.wakeOn && v.mode === 'listening')
    if (this.now() - this.tappedAt < 600 && !v.talking && (listening || this.asking || this.wakeOn)) {
      this.makeConversation()
      return true
    }
    if (this.wakeOn && v.mode === 'listening') {
      this.wakeSend({ type: 'enough' })
      return true
    }
    return false
  }

  /** Enough said: a recording (or the wait for something typed) ends now. */
  endListening() {
    this.recordStop = true
    this.talkHeld = false
    this.typed?.('')
  }

  /** Someone walks in, or leaves (with a presence sensor fitted). */
  setPresent(present: boolean) {
    if (!this.on || !this.parts.presence || present === this.view.present) return
    this.view.present = present
    this.presentSince = this.now()
    this.event('presence', present ? '1' : '0')
    this.log('out', present ? 'Someone walked in.' : 'The room is empty.')
    const pres = this.cfg.presence ?? {}
    if (present && pres.enabled !== false && pres.wake !== false && this.view.mode === 'sleeping' && this.awaySleep && !this.view.busy) {
      // Someone walked in: eyes open, a moment of surprise.
      this.awaySleep = false
      this.poke()
      this.react('wake')
    }
  }

  /** The volume knob: clicks turned (+ is louder), a push (mute) or a long push (listen). */
  knob(what: number | 'press' | 'hold') {
    if (!this.on || !this.parts.knob) return
    const v = this.view
    if (what === 'hold') {
      if (this.parts.audio && !v.busy) {
        this.event('button')
        this.listen()
      }
      return
    }
    if (what === 'press' && this.cutIn()) return
    // Faster turning takes bigger steps.
    if (typeof what === 'number') this.setVolume(what * (Math.abs(what) === 1 ? 2 : 5))
    else this.setVolume(0, true)
  }

  /** Louder or quieter by so much, or (mute) the sound off and on again: from the knob or a button. */
  private setVolume(by: number, mute = false) {
    const v = this.view
    v.volume = Math.max(0, Math.min(100, v.volume + by))
    if (v.muted && by > 0) v.muted = false // turning it up while muted brings the sound back
    if (mute) v.muted = !v.muted
    this.knobAt = this.now()
    this.audioVolume = v.muted ? 0 : v.volume
    if (!v.busy) {
      v.volumeRing = { level: v.volume, muted: v.muted }
      this.ringUntil = this.now() + 1800
    }
    // Told to the server with the next heartbeat: only the newest setting, however far it was turned.
    this.knobNews = `${v.volume},${v.muted ? 1 : 0}`
    if ((v.mode === 'clock' || v.mode === 'sleeping') && mute) this.poke('touch')
    else this.lastActive = this.now()
  }

  // The touch buttons on its base (firmware: inputs.Button and Robot.press). The page says when a
  // finger lands and lifts; which press that makes is worked out here, with the same waits.

  buttonDown(name: ButtonKey) {
    if (!this.on || !this.parts.buttons) return
    const f = this.fingers[name]
    if (f.downAt !== null) return
    this.watchButtons()
    f.downAt = this.now()
    f.skip = false
    if ((this.view.recording || this.typed) && this.talksOn(name) && !this.view.talking && f.downAt - f.upAt <= (this.cfg.buttons?.gap ?? 350)) {
      // Tapped again straight away: it is listening already, and will go on after its answer.
      f.skip = true
      this.event('press', `${name},double,converse`)
      return this.makeConversation()
    }
    if (this.view.recording || this.typed) {
      f.skip = true // "that's all", not another question
      return this.endListening()
    }
    // While it speaks any button hushes it; the one that talks then goes on to listen.
    if (this.cutIn() && !['talk', 'converse'].includes(this.cfg.buttons?.[name]?.tap ?? '')) f.skip = true
  }

  buttonUp(name: ButtonKey) {
    const f = this.fingers[name]
    if (f.downAt === null) return
    const ms = this.now() - f.downAt
    f.downAt = null
    if (f.skip) return void Object.assign(f, { skip: false, taps: 0 })
    const used = this.cfg.buttons?.[name] ?? {}
    if (ms > (this.cfg.buttons?.hold ?? 700) && used.hold) {
      f.taps = 0
      return this.press(name, 'hold')
    }
    f.taps += 1
    f.upAt = this.now()
    if (f.taps >= (this.talksOn(name) ? 1 : used.triple ? 3 : used.double ? 2 : 1)) this.settleTaps(name)
  }

  /** Tap to talk, double tap for a conversation: it listens at the first tap, without waiting for a second. */
  private talksOn(name: ButtonKey): boolean {
    const used = this.cfg.buttons?.[name] ?? {}
    return used.tap === 'talk' && used.double === 'converse' && !used.triple
  }

  private watchButtons() {
    const { gap = 350, hold = 700 } = this.cfg.buttons ?? {}
    for (const name of buttonKeys) {
      const f = this.fingers[name]
      if (f.downAt !== null) {
        if (f.skip || this.now() - f.downAt <= hold || !this.cfg.buttons?.[name]?.hold) continue
        Object.assign(f, { taps: 0, skip: true })
        this.press(name, 'hold')
      } else if (f.taps && this.now() - f.upAt > gap) this.settleTaps(name)
    }
  }

  private settleTaps(name: ButtonKey) {
    const f = this.fingers[name]
    const what = (['tap', 'double', 'triple'] as const)[Math.min(f.taps, 3) - 1]!
    f.taps = 0
    this.press(name, what)
  }

  private press(name: ButtonKey, what: PressKey) {
    const act = this.cfg.buttons?.[name]?.[what]
    if (!act || !this.on) return
    const v = this.view
    this.log('out', `${buttonLabels[name]} button: ${pressLabels[what].toLowerCase()}.`)
    if (this.showing) {
      this.showStop = true // any button ends the show, and does nothing else
      return this.event('press', `${name},${what},show`)
    }
    if (this.wakeOn && !v.busy && (act === 'talk' || act === 'converse')) {
      // Through the wake word's connection the taps after the first arrive here.
      if (act === 'talk' && this.talksOn(name) && !v.talking && this.now() - this.tappedAt < (this.cfg.buttons?.gap ?? 350) + 300) {
        this.event('press', `${name},double,converse`)
        return this.makeConversation()
      }
      if (v.mode === 'listening') return this.wakeSend({ type: 'enough' })
    }
    if (v.busy || this.asking || v.mode === 'listening' || v.mode === 'thinking') return
    if (act === 'ask' && this.failures >= 2) return this.cannotAsk()
    if ((act === 'talk' || act === 'converse') && !this.parts.audio) return this.express('confused', 3)
    this.event('press', `${name},${what},${act}`)
    this.hurry = true
    if (act === 'talk' || act === 'converse') {
      this.tappedAt = this.now()
      this.listen(act === 'talk' && what === 'hold' ? () => this.fingers[name].downAt !== null : undefined, act === 'converse')
    }
    else if (act === 'mute') this.setVolume(0, true)
    else if (act === 'louder' || act === 'quieter') this.setVolume(act === 'louder' ? 10 : -10)
    else if (act === 'sleep') {
      if (v.mode === 'sleeping') this.poke()
      else this.goToSleep()
    } else if (act === 'stop') {
      this.musicPlaying?.stop()
      this.dropPanels()
      this.poke()
      if (v.mode === 'idle') this.idle()
    } else if (act === 'ask') {
      this.poke('touch')
      if (v.mode === 'idle' && v.screen !== 'speed') this.express('thinking', 6)
      this.chestPlay('thinking', 6)
    }
  }

  /** A button asked for something only the server can do, and the server is out of reach. */
  private cannotAsk() {
    if (this.poke('touch')) this.express('confused', 3)
    this.chestPlay('wifi', 3)
  }

  /** A sentence typed instead of said. It goes down the same road as a recording, minus the microphone. */
  type(text: string) {
    text = text.trim()
    if (!this.on || !text) return
    if (this.typed) return this.typed(text)
    const talk = this.view.talking && !this.closing
    this.cutIn()
    this.talkCut = 0
    const run = this.run
    void this.exclusive(async () => {
      if (run === this.run) await this.converse(talk ? 'talk' : 'tap', undefined, text)
    })
  }

  /** While it speaks: stops it there. The server hears of it and drops whatever else it had lined up to say. */
  private cutIn(): boolean {
    if (!this.speaking) return false
    this.interrupted = true
    this.cuts += 1
    if (this.view.talking) this.talkCut = this.now()
    this.event('interrupt', String(this.speaking.played()))
    this.log('out', 'Cut short.')
    this.speaking.stop()
    // What it had already been handed to say after this is dropped, like on the board.
    for (const cmd of this.todo.filter((c) => c.type === 'say')) this.done.push({ id: cmd.id, ok: false, error: 'interrupted' })
    this.todo = this.todo.filter((c) => c.type !== 'say')
    return true
  }

  // --- talking ---------------------------------------------------------------------------------

  private listen(keepGoing?: () => boolean, talk = false) {
    // "Wait, I meant...": cutting in on an answer in a conversation goes on with that conversation.
    if (this.now() - this.talkCut < 3000) talk = true
    this.talkCut = 0
    if (this.wakeOn) {
      // Through the wake word connection, which decides by itself when the question is over.
      this.talkHeld = false
      return this.wakeSend({ type: 'listen', talk })
    }
    const run = this.run
    const cuts = this.cuts
    void this.exclusive(async () => {
      if (run === this.run && cuts === this.cuts) await this.converse(talk ? 'talk' : 'tap', keepGoing)
    })
  }

  /** Downloads and plays a reply's voice while it arrives. False when there was nothing to play. */
  private async play(audio: AudioRef | null | undefined): Promise<boolean> {
    const sound = this.io.sound
    if (!(this.parts.audio && audio && sound)) return false
    const res = await this.io.fetch(`${this.io.base}/api/device/audio/${audio.id}`, { headers: this.headers({ 'x-stream': '1' }) })
    if (!res.ok || !res.body) return false
    const rate = Number(res.headers.get('x-sample-rate')) || audio.sampleRate || 16000
    this.view.busy = true
    try {
      const playing = (this.speaking = sound.play(res.body, rate, this.loudness()))
      // For the caption, which marks the word being spoken: how much of the voice has come out.
      // A reply that is still being made has no length yet, so it is judged by its text (about 65 ms a letter).
      const length = Number(res.headers.get('content-length')) || (audio.live ? 0 : audio.bytes) || 0
      const total = () => Math.max(length || this.view.saying.length * 0.065 * rate * 2, 1)
      let over = false
      void playing.done.finally(() => (over = true)).catch(() => {})
      void (async () => {
        while (!over) {
          this.view.sayingAt = Math.min(length ? 1 : 0.97, playing.played() / total())
          await this.io.sleep(70)
        }
      })()
      await playing.done
      return true
    } finally {
      this.speaking = null
      this.view.busy = false
    }
  }

  private async say(text: string, audio?: AudioRef | null, expression?: string | null, chestAfter?: string | null, gesture?: string | null, eyes?: string | null, show?: string | null, card?: ScreenCard | null) {
    const run = this.run
    await this.stopMusic() // one thing at a time on the speaker
    this.view.mode = 'speaking'
    this.neural(false)
    this.faceSet(expression || 'happy')
    if (card) this.showCard(card)
    // `show` is a chest drawing to wear while it speaks (a scene of a story) in place of the talking lights.
    this.chestPlay(show || 'speaking')
    this.eyesMove(eyes) // a nod with "yes", a shake with "no"
    this.view.saying = text
    this.view.sayingAt = 0
    this.sayingUntil = null
    if (text) this.log('said', text)
    if (gesture && gesture !== 'none' && this.cfg.motion.gestureWithMood !== false) this.gesture(gesture)
    const played = await this.play(audio).catch(() => false)
    if (run !== this.run) return
    // No speaker (or no voice): show it for about as long as it takes to say.
    if (!played) {
      const ms = Math.min(8000, 400 + 60 * text.length)
      for (let t = 0; t < ms && run === this.run; t += 100) {
        this.view.sayingAt = t / ms
        await this.io.sleep(100)
      }
    }
    if (run !== this.run) return
    this.view.sayingAt = 1
    this.sayingUntil = this.now() + 6000
    this.idle(!card)
    if (chestAfter && chestAfter !== 'speaking' && chestAfter !== 'off') this.chestPlay(chestAfter, 6)
    if (card) {
      this.revertAt = this.now() + card.seconds * 1000
      if (this.holdUntil) this.holdUntil = this.revertAt
    } else if (expression && expression !== (this.cfg.face.idleExpression ?? 'neutral')) this.express(expression, 4)
  }

  /**
   * One question and its answer, by voice or typed. In a conversation (firmware: Robot.converse) the
   * next turn is lined up behind it, so that something it was told to say meanwhile comes in between.
   */
  private async converse(asked: Asked, keepGoing?: () => boolean, typed?: string) {
    if (this.view.busy || this.asking) return
    const run = this.run
    const v = this.view
    if (asked === 'tap' || asked === 'talk') v.talking = asked === 'talk'
    this.closing = false
    let next: Asked | null = null
    try {
      next = await this.exchange(asked, keepGoing, typed)
    } finally {
      if (run === this.run) {
        this.asking = false
        if (next !== 'more') v.talking = false
        this.hurry = true // whatever the server lined up to come after this needn't wait
      }
    }
    if (next && run === this.run) {
      const cuts = this.cuts
      void this.exclusive(async () => {
        if (run === this.run && cuts === this.cuts && !this.closing) await this.converse(next!)
        else if (run === this.run) v.talking = false
      })
    }
  }

  /** Listens (or takes what was typed), sends it to the server, and says the answer. Returns how to listen on, if at all. */
  private async exchange(asked: Asked, keepGoing?: () => boolean, typed?: string): Promise<Asked | null> {
    this.asking = true
    const run = this.run
    const v = this.view
    await this.stopMusic()
    this.poke('voice')
    this.neural(false)
    // The longest it listens. The server hears the recording while it is made and says when the
    // speaker has stopped, which is what normally ends it.
    const seconds = this.cfg.voice.listenSeconds ?? this.cfg.voice.recordSeconds ?? 5
    const headers: Record<string, string> = { 'content-type': 'application/octet-stream', 'x-sample-rate': '16000', 'x-play-rate': '16000', 'x-asked': asked, 'x-tones': this.hasTone('nothing') ? '1' : '0' }
    let pcm: Int16Array = new Int16Array(0)
    const listened = typed === undefined
    if (typed === undefined) {
      this.lookListening(asked === 'more' || asked === 'answer')
      v.busy = true
      const sound = this.io.sound
      try {
        if (sound && sound.mic() === 'ok') {
          v.recording = true
          this.recordStop = this.closing
          // A real robot sends its recording as one request while it is made; a page can't, so
          // it goes up a piece at a time, and each answer says whether the end has been heard.
          let fed = true
          let first = true
          let spoke = false
          let waiting: Int16Array[] = []
          const going: { now: Promise<void> | null } = { now: null }
          const send = (): Promise<void> => {
            const parts = waiting
            waiting = []
            const body = new Int16Array(parts.reduce((n, p) => n + p.length, 0))
            let at = 0
            for (const p of parts) {
              body.set(p, at)
              at += p.length
            }
            const extra: Record<string, string> = { 'content-type': 'application/octet-stream' }
            if (first) Object.assign(extra, { 'x-first': '1', 'x-asked': asked })
            first = false
            return this.io.fetch(`${this.io.base}/api/device/hear`, { method: 'POST', headers: this.headers(extra), body: body.buffer as ArrayBuffer })
              .then(async (res) => {
                if (!res.ok) throw new HttpError(res.status, '')
                const said = (await res.json()) as { end?: boolean; spoke?: boolean }
                if (said.spoke !== undefined) spoke = said.spoke
                else if (said.end) spoke = true // (a speech service that doesn't say)
                if (said.end) this.recordStop = true
              })
              .catch(() => { fed = false })
              .then(() => { going.now = null })
          }
          pcm = await sound.record(seconds, () => run === this.run && !this.recordStop && (keepGoing ? keepGoing() : true), (level) => (v.micLevel = level), (samples) => {
            if (!fed) return
            waiting.push(samples)
            if (!going.now && waiting.reduce((n, p) => n + p.length, 0) >= 3200) going.now = send()
          }, () => this.tone('start'))
          await going.now
          if (fed && waiting.length) await send()
          if (spoke && run === this.run && !this.closing) this.tone('heard')
          if (fed && !first) headers['x-heard'] = 'fed'
        } else {
          // No microphone on this page: it listens for something typed instead, a little longer.
          this.tone('start')
          typed = await this.waitForTyping(asked === 'tap' ? seconds + 12 : 30, run)
        }
      } catch (error) {
        this.note('The microphone could not be used', String((error as Error).message ?? error))
        typed = ''
      } finally {
        v.recording = false
        v.micLevel = 0
        v.busy = false
        this.talkHeld = false
      }
      if (run !== this.run) return null
      if (this.closing) {
        // "End the conversation": what was recorded isn't a question.
        this.idle()
        this.tone('nothing')
        return null
      }
    }
    if (typed !== undefined) {
      headers['x-typed'] = encodeURIComponent(typed)
      if (typed) {
        v.heard = typed
        this.log('heard', typed)
      }
    }
    // Cut short a moment ago to say this: the server hears of it with the question, not from a
    // check-in that could arrive while it is already working on the new answer.
    const cut = this.events.filter((e) => e.type === 'interrupt')
    if (cut.length) {
      this.events = this.events.filter((e) => e.type !== 'interrupt')
      headers['x-cut'] = cut[cut.length - 1]!.detail ?? '0'
    }
    this.thinking(true)
    let answer: Reply
    try {
      const res = await this.io.fetch(`${this.io.base}/api/device/converse`, { method: 'POST', headers: this.headers(headers), body: typed !== undefined || headers['x-heard'] ? new ArrayBuffer(0) : (pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) as ArrayBuffer) })
      if (!res.ok) throw new HttpError(res.status, await res.text().catch(() => ''))
      answer = (await res.json()) as Reply
    } catch (error) {
      if (run !== this.run) return null
      this.note('A conversation failed', String((error as Error).message ?? error).slice(0, 150))
      this.idle()
      this.express('sad', 3)
      this.chestPlay('warning', 3)
      return null
    }
    if (run !== this.run) return null
    if (answer.again === 'talk') v.talking = true // ("let's talk")
    if (answer.heard && typed === undefined) {
      v.heard = answer.heard
      this.log('heard', answer.heard)
    }
    if (!answer.heard && !answer.say) {
      // Nobody said anything: that was it, without a word.
      this.idle(!this.reading())
      if (listened) this.tone('nothing')
      return null
    }
    const cuts = this.cuts
    this.asking = false
    await this.say(answer.say ?? '', answer.audio, answer.expression, answer.chest, answer.gesture, answer.eyes, null, answer.card)
    if (run !== this.run || cuts !== this.cuts || this.closing) return null
    if (v.talking && answer.open) return 'more'
    if (answer.again === 'answer') return 'answer'
    this.after(answer.after)
    return null
  }

  private waitForTyping(seconds: number, run: number): Promise<string> {
    return new Promise((resolve) => {
      let over = false
      const end = (text: string) => {
        if (over) return
        over = true
        this.typed = null
        this.view.typeNow = 0
        resolve(text)
      }
      this.typed = end
      const until = this.now() + seconds * 1000
      const tick = () => {
        if (over) return
        const left = Math.ceil((until - this.now()) / 1000)
        if (run !== this.run || left <= 0) return end('')
        this.view.typeNow = left
        void this.io.sleep(250).then(tick)
      }
      tick()
    })
  }

  /** Something to do once a reply is said: go to sleep, or show the clock for a bit. */
  private after(what?: string | null) {
    if (what === 'sleep') this.goToSleep()
    else if (what === 'clock') this.showClock(10)
    else if (what === 'weather') this.showClock(12, 'weather')
  }

  // --- music -----------------------------------------------------------------------------------

  private async stopMusic() {
    if (!this.musicPlaying) return
    this.musicPlaying.stop()
    for (let i = 0; i < 40 && this.musicPlaying; i++) await this.io.sleep(50)
  }

  private async playMusic(path: string, title?: string) {
    const sound = this.io.sound
    const run = this.run
    try {
      const res = await this.io.fetch(`${this.io.base}${path}`, { headers: this.headers() })
      if (!res.ok || !res.body) throw new HttpError(res.status, '')
      if (run !== this.run || !sound) return void res.body.cancel().catch(() => {})
      const playing = (this.musicPlaying = sound.play(res.body, 16000, this.loudness()))
      this.view.music = title || 'Music'
      await playing.done
    } catch (error) {
      this.log('note', `Music stopped: ${(error as Error).message}`)
    } finally {
      this.musicPlaying = null
      this.view.music = null
      if (run === this.run) {
        this.event('music_end')
        if (this.song?.own) this.dropPanels(false, true)
        if (this.view.mode === 'idle') this.idle()
      }
    }
  }

  // --- the show (firmware/show.py) -------------------------------------------------------------

  /** Plays the show: the one given, or the one that came with its settings. False when there is none. */
  private startShow(score?: ShowScore | null, act?: string | null): boolean {
    if (this.showing || this.view.busy) return false
    const acts = (score ?? this.cfg.demo?.score ?? []).filter((a) => a && Array.isArray(a.s) && (!act || a.k === act))
    if (!acts.length) return false
    this.showStop = false
    this.showing = true
    void this.playShow(acts, act)
    return true
  }

  private async endShow() {
    this.showStop = true
    for (let i = 0; i < 20 && this.showing; i++) await this.io.sleep(50)
  }

  private async playShow(acts: ShowAct[], act?: string | null) {
    const run = this.run
    const v = this.view
    try {
      await this.keepPictures(acts)
      await this.stopMusic()
      this.poke()
      this.revertAt = null
      v.mode = 'show'
      this.event('show', act || 'all')
      for (const a of acts) {
        for (const s of a.s) {
          if (this.showStop || run !== this.run) return
          const until = this.now() + this.showStep(s)
          while (this.now() < until) {
            if (this.showStop || run !== this.run) return
            await this.io.sleep(40)
          }
        }
      }
    } finally {
      this.showing = false
      this.showStop = false
      if (run === this.run) {
        this.event('show_end')
        // (Not when something else took over meanwhile: it was spoken to, or told to sleep.)
        if (v.mode === 'show') {
          this.idle()
          this.gesture('center')
        }
        this.lastActive = this.now()
      }
    }
  }

  /** Carries out one step of the show. Returns the milliseconds to wait after it (0 for all but a wait). */
  private showStep(s: ShowStep): number {
    const v = this.view
    const step = s as [string, ...(string | number)[]]
    switch (step[0]) {
      case 'w':
        return Math.max(0, Math.min(60000, Number(step[1]) || 0))
      case 'f':
        this.neural(false)
        this.faceSet(String(step[1]))
        break
      case 'c':
        if (this.parts.chest !== 'none') this.chestPlay(String(step[1]))
        break
      case 'm':
        if (this.parts.chest !== 'none') this.chestFrames(String(step[1]), Number(step[2]) || 80, 1)
        break
      case 'g':
        this.gesture(String(step[1]))
        break
      case 't':
        this.stopScene()
        this.showText(...step.slice(1, 3).map(String))
        break
      case 'n':
        this.neural(Boolean(step[1]))
        break
      case 'k': {
        const c = this.cfg.clock ?? {}
        this.stopScene()
        v.screen = 'clock'
        v.clock = { face: String(step[1] || c.face || 'classic'), colors: step[1] ? null : c.colors ?? null, hour24: c.hour24 ?? true, showSeconds: c.showSeconds ?? true, showDate: c.showDate ?? true, own: c.own ?? null }
        break
      }
      case 'p': {
        const bytes = this.kept.get(String(step[1]))
        if (!bytes) break
        this.stopScene()
        v.text = null
        v.picture = bytes
        v.screen = 'picture'
        break
      }
      case 'b': {
        const notes: [number, number][] = []
        for (let i = 1; i + 1 < step.length; i += 2) notes.push([Number(step[i]), Math.min(600, Number(step[i + 1]))])
        if (this.parts.audio && notes.length) this.io.sound?.beeps(notes, this.loudness())
        break
      }
      // (`l`, a look to one side, and any step a newer portal adds: skipped.)
    }
    return 0
  }

  // --- a picture, or what is playing, instead of its eyes (firmware/picture.py, playing.py) ------

  private async fetchPicture(id: string): Promise<Uint8Array> {
    const had = this.kept.get(id)
    if (had) return had
    const res = await this.io.fetch(`${this.io.base}/api/device/picture?id=${id}`, { headers: this.headers() })
    if (!res.ok) throw new Error(`the picture could not be fetched: HTTP ${res.status}`)
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.length !== PICTURE_BYTES) throw new Error('the picture stopped halfway')
    this.kept.set(id, bytes)
    return bytes
  }

  /** The show's picture is fetched along with its settings. */
  private async keepPictures(score: ShowScore | null | undefined) {
    for (const act of score ?? []) for (const s of act.s) if (s[0] === 'p') await this.fetchPicture(s[1]).catch(() => {})
  }

  /** Takes the picture, the song or the timer off its face for good. */
  private dropPanels(picture = true, song = true, ticker = picture && song) {
    const v = this.view
    if (ticker) this.ticker = null
    if (picture) this.picture = null
    if (song) this.song = null
    if (((picture && v.screen === 'picture') || (song && v.screen === 'playing') || (ticker && v.screen === 'ticker')) && v.mode === 'idle') this.faceSet(this.cfg.face.idleExpression ?? 'neutral')
    if (picture && v.screen !== 'picture') v.picture = null
    if (song && v.screen !== 'playing') v.song = null
    if (ticker && v.screen !== 'ticker') v.ticker = null
  }

  /** They have the face whenever it has nothing better to do. A picture for a
   * moment goes first, then what is running (a timer), then a picture that stays, then the song. */
  private usePanels(now: number) {
    const v = this.view
    const spent = (p: Panel | null) => Boolean(p && p.seconds && p.since !== null && now - p.since > p.seconds * 1000)
    if (spent(this.picture)) this.dropPanels(true, false)
    const s = this.song
    if (s && (spent(s) || (s.own && !this.musicPlaying) || (s.card.duration && (now - s.began) / 1000 > s.card.duration + 12))) this.dropPanels(false, true)
    const t = this.ticker
    if (t) {
      const ran = now - t.began
      const done = !t.card.paused && t.card.total > 0 && ran >= t.card.total * 1000 + (passing(t) ? 0 : 8000)
      if (done || spent(t) || (passing(t) && v.mode === 'listening')) {
        // The counting is done: the timer it covered is back.
        if (t.under) this.showTicker(t.under)
        else this.dropPanels(false, false, true)
      }
    }
    const picture = this.ticker && !this.picture?.seconds ? null : this.picture
    const p = picture ?? this.ticker ?? this.song
    const name = picture ? 'picture' : this.ticker ? 'ticker' : 'playing'
    if (!p || v.mode !== 'idle' || v.screen === name || !['eyes', 'picture', 'playing', 'ticker'].includes(v.screen) || v.busy || this.showing || this.speedOn || this.sceneUntil || this.revertAt) return
    this.stopScene()
    p.since ??= now
    if (picture) v.picture = picture.bytes
    else if (this.ticker) v.ticker = { card: this.ticker.card, began: this.ticker.began }
    else if (this.song) v.song = { card: this.song.card, began: this.song.began }
    v.screen = name
  }

  /** Something starts running, or the one that runs changes: without its eyes popping up in between. */
  private showTicker(t: Running) {
    this.ticker = t
    if (this.view.screen !== 'ticker') return
    t.since ??= this.now()
    this.view.ticker = { card: t.card, began: t.began }
  }

  // --- the speed test's dial (firmware/speed.py) ------------------------------------------------

  private showSpeed(speed: SpeedView) {
    this.stopScene()
    this.revertAt = null
    this.view.text = null
    this.view.speed = speed
    this.view.screen = 'speed'
  }

  /** Shows the dial and follows the server's test to its end, then keeps the result up for a while. */
  private async speedtest() {
    const run = this.run
    const v = this.view
    const g: SpeedView = { phase: 'wait', mbps: 0, down: 0, up: 0, ping: null }
    const free = () => v.mode === 'idle' && !v.busy
    this.speedOn = true
    let chest = ''
    try {
      // It may still be saying that it is about to start: the dial waits for it to finish.
      for (let i = 0; !free(); i++) {
        if (i >= 100 || run !== this.run) return
        await this.io.sleep(150)
      }
      this.showSpeed(g)
      const res = await this.io.fetch(`${this.io.base}/api/device/speedtest`, { headers: this.headers() })
      if (!res.ok || !res.body) throw new HttpError(res.status, '')
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      let rest = ''
      while (g.phase !== 'done' && g.phase !== 'fail') {
        const { value, done } = await reader.read()
        if (run !== this.run) return void reader.cancel().catch(() => {})
        if (done) break
        const lines = (rest + value).split('\n')
        rest = lines.pop() ?? ''
        for (const line of lines) {
          const [kind, a, b, c] = line.trim().split(/\s+/)
          if (kind === 'down' || kind === 'up') Object.assign(g, { phase: kind, mbps: Number(a) || 0 })
          else if (kind === 'done') Object.assign(g, { phase: 'done', down: Number(a) || 0, up: Number(b) || 0, ping: Number(c) >= 0 ? Number(c) : null })
          else if (kind === 'wait' || kind === 'find' || kind === 'fail') Object.assign(g, { phase: kind, mbps: 0 })
          else if (kind === 'ping') Object.assign(g, { phase: kind, mbps: 0, ping: Number(a) >= 0 ? Number(a) : null })
        }
        v.speed = { ...g }
        this.lastActive = this.now() // it doesn't nod off halfway
        if ((g.phase === 'down' || g.phase === 'up') && g.phase !== chest && this.parts.chest !== 'none') {
          chest = g.phase
          this.chestFrames(arrows(chest === 'up'), 80, 0, 14, chest === 'up' ? 'Uploading' : 'Downloading')
        }
        // Something else had the face for a moment (it spoke, someone patted it): back to the dial.
        if (v.screen !== 'speed' && free()) this.showSpeed({ ...g })
      }
      void reader.cancel().catch(() => {})
      if (g.phase === 'done') {
        this.chestPlay('happy', 4)
        // The result stays for nine seconds of being seen; when the robot says it out loud
        // meanwhile (its eyes come back to talk), the card returns afterwards.
        for (let seen = 0, waited = 0; seen < 9000 && waited < 40000; waited += 200) {
          await this.io.sleep(200)
          if (run !== this.run) return
          if (v.screen === 'speed') seen += 200
          else if (free()) this.showSpeed({ ...g })
          else if (v.mode !== 'idle' && v.mode !== 'speaking') break // asleep, listening, the clock: the card has had its turn
        }
      } else if (v.screen === 'speed') {
        this.chestPlay('warning', 4)
        this.express('sad', 4)
      }
    } catch (error) {
      this.log('note', `The speed test's dial stopped: ${(error as Error).message || 'no answer'}`)
    } finally {
      this.speedOn = false
      if (run === this.run && v.screen === 'speed') {
        if (v.mode === 'idle') this.idle()
        else this.faceSet(v.expression)
      }
      v.speed = null
    }
  }

  // --- commands from the server ----------------------------------------------------------------

  private async runCommand(cmd: Cmd) {
    let ok = true
    let error: string | undefined
    const fail = (why: string) => {
      ok = false
      error = why
    }
    const v = this.view
    // "Ambient" commands are the robot's own little fidgets. They don't count as company: a resting
    // robot keeps resting, and a sleeping one isn't bothered at all.
    const ambient = 'ambient' in cmd && cmd.ambient
    // (A song for its face waits its turn there, so only sleep turns that away. A timer goes on while it
    // sleeps. And while one is on its face its eyes stay off it, but its chest may do as it likes.)
    if (ambient && cmd.type !== 'ticker' && (v.mode === 'sleeping' || (cmd.type !== 'playing' && (v.busy || this.speedOn || this.picture || this.song || (this.ticker && cmd.type !== 'matrix' && cmd.type !== 'chest') || (v.mode !== 'idle' && v.mode !== 'clock'))))) {
      this.done.push({ id: cmd.id, ok: true })
      return
    }
    if (!ambient && !['thinking', 'sleep', 'clock'].includes(cmd.type)) this.poke('command')
    if (!ambient) this.log('in', describeCommand(cmd))
    // Something else was picked for its face, and not just for a moment.
    if (!ambient && ((cmd.type === 'expression' && !cmd.seconds) || cmd.type === 'sleep' || (cmd.type === 'clock' && cmd.on && !cmd.seconds))) this.dropPanels(true, true, cmd.type === 'expression')
    if (this.showing && ['picture', 'say', 'listen', 'sleep', 'music', 'selftest', 'update', 'reboot', 'parts', 'identify'].includes(cmd.type)) await this.endShow() // one thing at a time
    try {
      switch (cmd.type) {
        case 'show':
          if (this.showing) await this.endShow()
          if (!this.startShow(cmd.score as ShowScore | undefined, cmd.act)) fail(v.busy || this.showing ? 'busy' : 'no show to play')
          break
        case 'show_stop':
          this.showStop = this.showing
          break
        case 'react':
          if (ambient && v.mode === 'clock') {
            // Out from behind the clock for as long as it takes, then it rests again.
            v.mode = 'idle'
            this.holdUntil = this.now() + (reaction(cmd.name)?.ms ?? 3000) + 300
          }
          this.neural(false)
          if (!this.react(cmd.name)) fail('a reaction this version does not know')
          break
        case 'eyes':
          this.neural(false)
          this.eyesMove(cmd.name)
          break
        case 'picture':
          if (!cmd.on) this.dropPanels(true, false)
          else {
            const bytes = await this.fetchPicture(cmd.picture!)
            this.picture = { id: cmd.picture!, bytes, seconds: cmd.seconds ?? 0, since: null }
            this.revertAt = null
            if (v.screen === 'picture') v.picture = bytes
            if (v.mode === 'idle') this.idle()
          }
          break
        case 'playing':
          this.dropPanels(false, true)
          if (cmd.on) {
            if (v.mode === 'clock') this.idle() // (the clock is back by itself once the song is off its face)
            this.song = { card: { title: cmd.title ?? [], artist: cmd.artist ?? [], duration: cmd.duration ?? 0 }, began: this.now() - (cmd.at ?? 0) * 1000, seconds: cmd.seconds ?? 0, since: null, own: Boolean(cmd.own) }
          }
          break
        case 'ticker': {
          const had = this.ticker
          if (!cmd.on) {
            // One that was covered for a moment is taken away underneath.
            if (had?.under && !cmd.all) had.under = null
            else if (had && (!passing(had) || cmd.all)) this.dropPanels(false, false, true)
            break
          }
          const card: TickerCard = { kind: cmd.kind!, label: cmd.label ?? '', total: cmd.total ?? 0, from: cmd.from, down: cmd.down, paused: cmd.paused }
          const next: Running = { card, began: this.now() - (cmd.at ?? 0), seconds: cmd.seconds ?? 0, since: null, under: null }
          if (passing(next)) next.under = had && passing(had) ? had.under : had
          if (had && passing(had) && !passing(next)) had.under = next // (after the counting)
          else {
            if (v.mode === 'clock') this.idle()
            this.showTicker(next)
          }
          break
        }
        case 'speedtest':
          // The server measures the internet line; the dial on the face follows along.
          if (!this.speedOn) void this.speedtest()
          break
        case 'expression':
          if (ambient && v.mode === 'clock') {
            // Peekaboo: its eyes come out from behind the clock for a moment, then it rests again.
            const seconds = cmd.seconds || 3
            v.mode = 'idle'
            this.holdUntil = this.now() + seconds * 1000 + 300
            this.express(cmd.name, seconds)
          } else {
            this.neural(false)
            this.express(cmd.name, cmd.seconds)
          }
          break
        case 'chest':
          if (this.parts.chest === 'none') fail('no chest lights fitted')
          else this.chestPlay(cmd.name, cmd.seconds)
          break
        case 'matrix':
          if (this.parts.chest !== 'none') this.chestFrames(cmd.frames, cmd.ms, cmd.loops ?? 1, cmd.seconds, cmd.label)
          break
        case 'gesture':
          if (!this.gesture(cmd.name)) fail('no servos fitted')
          break
        case 'servo':
          if (!this.parts.arms) fail('no servos fitted')
          else {
            const rest = this.cfg.motion.armRest ?? 20
            v.arms = { left: cmd.left !== undefined ? cmd.left - rest : null, right: cmd.right !== undefined ? cmd.right - rest : null, n: v.arms.n + 1 }
          }
          break
        case 'say':
          if (this.interrupted) fail('interrupted')
          else {
            const run = this.run
            await this.exclusive(async () => {
              if (run !== this.run) return
              if (this.interrupted) return fail('interrupted')
              await this.say(cmd.text, cmd.audio, cmd.expression, cmd.chest, cmd.gesture, (cmd as { eyes?: string | null }).eyes, cmd.show, cmd.card)
            })
          }
          break
        case 'sleep':
          this.goToSleep()
          break
        case 'clock':
          if (!cmd.on) {
            if (v.mode === 'clock') this.poke()
          } else if (v.mode === 'sleeping') fail('asleep')
          else this.showClock(cmd.seconds, cmd.face)
          break
        case 'listen':
          // While it speaks (a page checks in meanwhile, a board doesn't) this is what comes after.
          if (this.parts.audio && !v.recording && !this.asking && !v.talking) this.listen(undefined, Boolean(cmd.talk))
          else fail(!this.parts.audio ? 'no microphone fitted' : 'busy')
          break
        case 'thinking':
          this.thinking(cmd.on)
          break
        case 'text':
          if (cmd.card) this.showCard(cmd.card)
          else this.showText(cmd.text)
          this.revertAt = this.now() + (cmd.seconds ?? 5) * 1000
          break
        case 'identify':
          this.express('happy', 4)
          this.chestPlay('heartbeat', 4)
          this.gesture('wave')
          if (this.parts.audio) this.io.sound?.beeps([[880, 120], [1320, 160]], this.loudness())
          break
        case 'selftest':
          await this.selftest(cmd.part)
          break
        case 'music':
          if (!this.parts.audio) fail('no speaker fitted')
          else {
            await this.stopMusic()
            this.chestPlay('music')
            void this.playMusic(cmd.path, cmd.title)
          }
          break
        case 'music_stop':
          await this.stopMusic()
          break
        case 'reboot': {
          // Like the real one: it says so, restarts, and plays its power-on show again.
          this.done.push({ id: cmd.id, ok: true })
          await this.post('/api/device/heartbeat', { done: this.done }).catch(() => {})
          const me = this.me!
          const startup = this.cfg.startup ?? {}
          void this.start({ ...me }, { show: startup.enabled !== false, chime: startup.chime, volume: this.audioVolume, look: this.cfg.face })
          return
        }
        case 'update':
          // Nothing to fetch: the virtual robot is the portal's own code, so it is always this version.
          this.showText('UPDATE', 'DONE')
          this.revertAt = this.now() + 2500
          break
        case 'files':
          await this.post('/api/device/report', { kind: 'files', free: null, total: null, files: [] })
          break
        case 'wifi':
        case 'wifi_join':
        case 'wifi_auto':
        case 'wifi_scan':
        case 'parts':
        case 'route':
        case 'read':
        case 'remove':
          fail('a virtual robot has no Wi-Fi, pins or files of its own')
          break
        default:
          fail(`unknown command ${(cmd as { type: string }).type}`)
      }
    } catch (e) {
      fail(String((e as Error).message ?? e).slice(0, 180))
    }
    this.done.push(error ? { id: cmd.id, ok, error } : { id: cmd.id, ok })
  }

  /** The portal's "Test its parts": each fitted part shows itself, and what it found comes back as a note. */
  private async selftest(part?: string) {
    const v = this.view
    const run = this.run
    const sound = this.io.sound
    const fitted: Record<string, boolean> = { screen: true, chest: this.parts.chest !== 'none', speaker: this.parts.audio, mic: this.parts.audio, arms: this.parts.arms, sensor: this.parts.presence, knob: this.parts.knob, touch: this.parts.touch, buttons: this.parts.buttons, button: true }
    const fine: string[] = []
    const notes: [string, string][] = []
    v.busy = true
    try {
      for (const name of ['screen', 'chest', 'speaker', 'mic', 'arms', 'sensor', 'knob', 'touch', 'buttons', 'button']) {
        if ((part && part !== name) || (name === 'button' && !part)) continue
        if (run !== this.run) return
        if (!fitted[name]) {
          if (part) notes.push([`Self-test: no ${name} is fitted`, 'It is switched off under "Parts" on the Virtual robot page.'])
          continue
        }
        if (name === 'screen') {
          this.showText('^ ^ ^', 'THIS WAY', 'UP')
          await this.io.sleep(1200)
          for (const face of ['happy', 'surprised', 'love']) {
            this.faceSet(face)
            await this.io.sleep(600)
          }
          fine.push('screen shown')
        } else if (name === 'chest') {
          this.chestPlay('startup')
          await this.io.sleep(1800)
          fine.push('chest shown')
        } else if (name === 'speaker') {
          if (!sound) notes.push(['Self-test: the speaker has a problem', 'This page has no sound.'])
          else {
            sound.beeps([[660, 150], [880, 150], [1320, 200]], Math.max(30, this.loudness()))
            await this.io.sleep(700)
            fine.push('speaker played')
          }
        } else if (name === 'mic') {
          const state = sound?.mic() ?? 'none'
          if (state !== 'ok' || !sound) {
            notes.push(['Self-test: the mic has a problem', state === 'insecure' ? 'The browser only allows a microphone on a secure (https) page. The Virtual robot page says how to get one.' : state === 'denied' ? 'The browser was told not to let this page use the microphone.' : 'This computer has no microphone the page can use.'])
          } else {
            let peak = 0
            await sound.record(1, () => true, (level) => (peak = Math.max(peak, level)))
            if (peak < 0.01) notes.push(['Self-test: the mic has a problem', 'It heard nothing at all. Check which microphone the browser uses, and that it is not muted.'])
            else fine.push(`mic heard level ${Math.round(Math.min(1, peak * 3) * 100)} of 100`)
          }
        } else if (name === 'arms') {
          this.gesture('flap')
          await this.io.sleep(1100)
          fine.push('arms moved')
        } else if (name === 'sensor') fine.push(`sensor says ${v.present ? 'somebody is here' : 'nobody is here'}`)
        else if (name === 'knob') fine.push(`knob at ${v.volume}%${v.muted ? ', muted' : ''}`)
        else if (name === 'touch') fine.push('touch ready (click its face)')
        else if (name === 'buttons') fine.push('three buttons ready (under its picture)')
        else if (name === 'button') fine.push('button ready (the Talk button on the page)')
      }
    } finally {
      v.busy = false
    }
    if (run !== this.run) return
    this.idle()
    this.gesture('center')
    if (fine.length) notes.unshift(['Self-test', fine.join(', ')])
    for (const [what, detail] of notes) this.note(what, detail)
  }

  // --- the wake word ---------------------------------------------------------------------------
  // The real robot streams its microphone to the server all the time, and the server listens for
  // the wake word (firmware/wake.py). The page does the same in small pieces, a few times a second.

  private wakeSend(control: Record<string, unknown>) {
    const data = new TextEncoder().encode(JSON.stringify(control))
    const frame = new Uint8Array(3 + data.length)
    frame.set([0x4a, data.length & 0xff, data.length >> 8])
    frame.set(data, 3)
    this.wakeOut.push(frame)
  }

  private wakeWanted(): boolean {
    return Boolean(this.cfg.wake?.enabled) && this.parts.audio
  }

  private async wakeLoop(run: number) {
    const v = this.view
    while (run === this.run) {
      const sound = this.io.sound
      const mic = sound?.mic() ?? 'none'
      if (!this.wakeWanted()) {
        v.wake = 'off'
        v.wakeNote = ''
        await this.io.sleep(2000)
        continue
      }
      if (!sound || mic !== 'ok') {
        v.wake = 'no-mic'
        v.wakeNote = ''
        await this.io.sleep(2000)
        continue
      }
      let close: (() => void) | null = null
      try {
        this.wakeOut = []
        this.wakeInbox = []
        close = await sound.listen((samples) => {
          // While it speaks or is busy the microphone is ignored, so it doesn't hear itself.
          if (v.busy || this.now() < this.deafUntil || this.wakeOut.length > 40) return
          for (let at = 0; at < samples.length; at += 16000) {
            const part = samples.subarray(at, at + 16000)
            const frame = new Uint8Array(3 + part.byteLength)
            frame.set([0x41, part.byteLength & 0xff, part.byteLength >> 8])
            frame.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), 3)
            this.wakeOut.push(frame)
          }
        })
        if (run !== this.run) return
        while (run === this.run && this.wakeWanted()) {
          const frames = this.wakeOut.splice(0)
          const body = new Uint8Array(frames.reduce((n, f) => n + f.length, 0))
          let at = 0
          for (const f of frames) {
            body.set(f, at)
            at += f.length
          }
          const res = await this.io.fetch(`${this.io.base}/api/device/wake/feed`, { method: 'POST', headers: this.headers({ 'content-type': 'application/octet-stream' }), body: body.buffer as ArrayBuffer })
          if (!res.ok) throw new HttpError(res.status, await res.text().catch(() => ''))
          const answer = (await res.json()) as { ok: boolean; off?: boolean; message?: string; chime?: boolean; events: Record<string, unknown>[] }
          if (run !== this.run) return
          // Switched off in the portal a moment ago; the next check-in brings the setting itself.
          if (answer.off) {
            if (this.cfg.wake) this.cfg.wake.enabled = false
            break
          }
          if (!answer.ok) throw new Error(answer.message ?? 'The wake word is not listening.')
          this.wakeOn = true
          v.wake = 'listening'
          v.wakeNote = ''
          for (const msg of answer.events) {
            if (msg.event === 'wake') {
              this.poke('voice')
              v.mode = 'listening'
              this.neural(false)
              this.faceSet('listening')
              this.chestPlay('listening')
              v.talking = Boolean(msg.talk)
              this.log('out', 'It heard its wake word.')
              if (!msg.word || this.cfg.wake?.chime !== false) this.tone('start')
            } else if (msg.event === 'got') {
              // It heard you, and works out the words.
              this.thinking(true)
              this.tone('heard')
            } else if (msg.event === 'thinking') {
              if (msg.heard) {
                v.heard = String(msg.heard)
                this.log('heard', v.heard)
              }
              this.thinking(true)
            } else if (msg.event === 'again') {
              if (v.busy) continue
              // It has answered, and listens for what you say to that.
              v.talking = Boolean(msg.talk)
              this.poke('voice')
              this.lookListening(true)
              this.tone('start')
            } else if (msg.event === 'idle' || (msg.event === 'reply' && !msg.say && !msg.audio)) {
              // Nobody spoke, or there were no words in it. (Or the answer failed: then it was thinking.)
              const over = msg.event === 'reply' || v.mode === 'listening'
              v.talking = false
              this.idle(!this.reading())
              if (over) this.tone('nothing')
              if (msg.event === 'reply') this.wakeSend({ type: 'ready' })
              continue
            }
            if (msg.event === 'reply') {
              // Said while this loop keeps in touch, so the session is still there for a follow-up.
              void this.exclusive(async () => {
                if (run !== this.run) return
                await this.say(String(msg.say ?? ''), msg.audio as AudioRef | null, msg.expression as string, msg.chest as string, msg.gesture as string, msg.eyes as string | null, null, msg.card as ScreenCard | null)
                if (run !== this.run) return
                this.after(msg.after as string | null)
                v.talking = false // (until the server says it goes on)
                this.wakeSend({ type: 'ready' })
              })
            }
          }
          await this.io.sleep(v.busy ? 1000 : 200)
        }
      } catch (error) {
        if (run !== this.run) return
        v.wake = 'problem'
        v.wakeNote = String((error as Error).message ?? error).slice(0, 200)
      } finally {
        close?.()
        this.wakeOn = false
      }
      if (run !== this.run) return
      if (v.wake === 'problem') await this.io.sleep(15_000)
    }
  }
}

export class HttpError extends Error {
  constructor(public status: number, text: string) {
    let message = text
    try {
      message = (JSON.parse(text) as { statusMessage?: string }).statusMessage ?? text
    } catch { /* not JSON */ }
    super(message || `HTTP ${status}`)
  }
}

/** Eight frames of an arrow travelling down (or up) the chest, as the hex the chest plays (as in firmware/speed.py). */
const ARROW = [0x18, 0x18, 0x18, 0x18, 0x7e, 0x3c, 0x18, 0x00]
function arrows(up: boolean): string {
  const rows = up ? ARROW.map((_, r) => ARROW[7 - r]!) : ARROW
  let out = ''
  for (let shift = 0; shift < 8; shift++) {
    const k = up ? -shift : shift
    for (let r = 0; r < 8; r++) out += rows[(((r - k) % 8) + 8) % 8]!.toString(16).padStart(2, '0')
  }
  return out
}
