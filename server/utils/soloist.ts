// Spotify on the robot's own speaker, with Spotify Soloist: the player Spotify itself offers for
// home-made devices (developer.spotify.com/documentation/soloist). Off until somebody switches it on.
//
//   Spotify app ──picks "Pico-Bot"──▶ soloist ──sound──▶ pulseaudio ──pipe──▶ this server ──▶ robot
//
// - Soloist is Spotify's own closed program. It is fetched from Spotify's address, never passed on
//   by us, and every build stops working 90 days after it was made, so it is renewed in time.
// - It needs a personal key and a Premium account. The key goes straight into Soloist's own folder
//   (over stdin, so it isn't in any list of processes); this server keeps no copy of it.
// - It only plays to a sound card. A PulseAudio of our own, with nothing in it but a pipe, stands in
//   for one. It listens on a socket in a folder only this server's user can open.
// - It is steered over a WebSocket that has no password, so that is only opened on this machine.
//
// What the robot does with all this is in music.ts; here is the player and its sound.
import type { ChildProcess } from 'node:child_process'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, closeSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { arch } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { dataDir, kvGet, kvSet } from './db'
import { problem, report } from './diagnostics'
import { getRobot, listRobots } from './robots'

/** A sentence for the person at the portal. */
export class SpeakerError extends Error {}

// --- what was chosen --------------------------------------------------------------------------------

interface Chosen { on: boolean; robotId: string }
const KEY = 'spotify-speaker'
const chosen = (): Chosen => kvGet<Chosen>(KEY, { on: false, robotId: '' })

/** The robot whose speaker it is, while it is switched on. Spotify plays in one place at a time, so there is one. */
export function speakerRobotId(): string | null {
  const { on, robotId } = chosen()
  if (!on) return null
  const paired = listRobots('paired')
  return (paired.find((r) => r.id === robotId) ?? paired.find((r) => !r.virtual) ?? paired[0])?.id ?? null
}

/** What it is called in the Spotify app: the robot's name. */
export function speakerName(): string | null {
  const id = speakerRobotId()
  return id ? (getRobot(id).name.replace(/\s+/g, ' ').trim().slice(0, 60) || 'Pico-Bot') : null
}

// --- its folder -------------------------------------------------------------------------------------

/** Left out of backups: the player can be fetched again, and the sign-in in it is nobody else's. */
const home = () => join(dataDir(), 'spotify')
const program = () => join(home(), 'soloist')
const playerData = () => join(home(), 'data')
const pulseDir = () => join(home(), 'pulse')
const pipe = () => join(pulseDir(), 'robot.pcm')
function makeFolders(): void {
  for (const dir of [home(), playerData(), pulseDir(), join(home(), 'cache')]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    chmodSync(dir, 0o700)
  }
}

/** Nothing of this server's own surroundings (its keys, its addresses) is handed to these programs. */
const surroundings = (): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH,
  LANG: 'C.UTF-8',
  HOME: pulseDir(),
  XDG_RUNTIME_DIR: pulseDir(),
  PULSE_RUNTIME_PATH: pulseDir(),
  PULSE_STATE_PATH: pulseDir(),
  PULSE_SERVER: `unix:${join(pulseDir(), 'native')}`,
  PULSE_SINK: 'robot',
})

// --- how it is going ----------------------------------------------------------------------------------

export type SpeakerState = 'off' | 'packages' | 'key' | 'fetching' | 'starting' | 'waiting' | 'ready' | 'problem'

let state: SpeakerState = 'off'
let trouble: string | null = null
let version: string | null = null

export interface SpeakerSong { uri: string; title: string; artist: string | null; duration: number | null; cover: string | null }
interface Now { loggedIn: boolean; active: boolean; status: string; song: SpeakerSong | null; at: number; since: number; speed: number; volume: number | null }
const nothing = (): Now => ({ loggedIn: false, active: false, status: 'idle', song: null, at: 0, since: Date.now(), speed: 0, volume: null })
let now = nothing()

/** Whether sound is coming out of it, for this robot. */
export const speakerPlaying = (): boolean => now.active && now.status === 'playing'
export const speakerSong = (): SpeakerSong | null => now.song
/** It is the device Spotify plays on, playing or paused. */
export const speakerActive = (): boolean => now.loggedIn && now.active
/** How far into the song it is, in seconds. */
export const speakerPosition = (): number => Math.max(0, now.at + (now.speed * (Date.now() - now.since)) / 1000)

export interface SpeakerStatus {
  state: SpeakerState
  on: boolean
  robotId: string | null
  name: string | null
  problem: string | null
  hasKey: boolean
  /** PulseAudio is there. */
  packages: boolean
  version: string | null
  playing: boolean
  song: SpeakerSong | null
}
export function speakerStatus(): SpeakerStatus {
  return { state, on: chosen().on, robotId: speakerRobotId(), name: speakerName(), problem: trouble, hasKey: hasKey(), packages: canPulse(), version, playing: speakerPlaying(), song: now.active ? now.song : null }
}

let changed: () => void = () => {}
/** `listener` is called whenever Spotify starts, stops, skips or moves to another device. */
export function onSpeakerChange(listener: () => void): void {
  changed = listener
}
function tell(): void {
  try {
    changed()
  } catch (error) {
    problem('spotify speaker', error)
  }
}

function fail(text: string, detail?: string): void {
  state = 'problem'
  if (trouble !== text) report('warn', 'Spotify on the robot\'s speaker', detail ? `${text}\n${detail}` : text)
  trouble = text
}
/** It goes on waiting for somebody to pick it, so this is no reason to start over. */
function wrongKey(): void {
  const text = 'Spotify turned the sign-in down. Check that the key is right (Use another key) and that your account has Premium, then pick the robot in the Spotify app again.'
  if (trouble !== text) report('warn', 'Spotify on the robot\'s speaker', text)
  trouble = text
}

// --- fetching the program -------------------------------------------------------------------------------

const builds: Partial<Record<string, string>> = { x64: 'x86_64', arm64: 'arm64', arm: 'arm32' }
const DAY = 86400_000
/** Builds stop after 90 days; a newer one is fetched well before that. */
const RENEW_DAYS = 60
const MAX_BYTES = 100 * 1024 * 1024

function download(): string {
  const build = builds[arch()]
  if (process.platform !== 'linux' || !build) throw new SpeakerError(`Spotify has no player for this kind of machine (${process.platform}, ${arch()}).`)
  return process.env.PICO_BOT_SOLOIST_URL || `https://soloist-builds.spotifycdn.com/soloist_release_${build}.tar.gz`
}

/** Runs a program to its end and gives back what it said. */
function run(command: string, args: string[], input?: string): Promise<{ code: number | null; out: string }> {
  return new Promise((done) => {
    const child = spawn(command, args, { env: surroundings(), stdio: ['pipe', 'pipe', 'pipe'], timeout: 30_000, killSignal: 'SIGKILL' })
    let out = ''
    const add = (d: Buffer) => (out = (out + d).slice(-4000))
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    child.stdin.on('error', () => {})
    child.on('error', (error) => done({ code: -1, out: error.message }))
    child.on('close', (code) => done({ code, out }))
    child.stdin.end(input ?? '')
  })
}

/** When this build was made (ms), from what `--version` says: "soloist 1.3.7.345 build 1787077868 (20260818) …". */
export function buildDate(text: string): number | null {
  const seconds = Number(text.match(/\bbuild\s+(\d{9,11})\b/)?.[1])
  return seconds > 1_500_000_000 && seconds < 4_100_000_000 ? seconds * 1000 : null
}

/** Why the program doesn't run here, in words. */
function whyNot(out: string): string {
  if (/GLIBC(XX)?_/.test(out)) return 'This server\'s system is too old for Spotify\'s player. It needs a newer Debian or Ubuntu (Debian 13 or Ubuntu 24.04).'
  if (/shared libraries/.test(out)) return 'The server is missing something Spotify\'s player needs. Run "update --force" on the server, which installs it.'
  return 'Spotify\'s player doesn\'t start on this server.'
}

async function fetchProgram(): Promise<void> {
  const url = download()
  makeFolders()
  // (Unpacked next to where it goes, so that putting it in place is one move that can't be cut in half.)
  const tmp = mkdtempSync(join(home(), 'new-'))
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(300_000) }).catch(() => null)
    if (!r?.ok || !r.body) throw new SpeakerError('Spotify\'s player couldn\'t be downloaded. Is the server online?')
    if (!process.env.PICO_BOT_SOLOIST_URL && !/^https:\/\/([a-z0-9-]+\.)*(spotifycdn|spotify)\.com\//.test(r.url)) throw new SpeakerError('The download of Spotify\'s player led somewhere that isn\'t Spotify, so it was not used.')
    const parts: Uint8Array[] = []
    let size = 0
    for await (const part of r.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length
      if (size > MAX_BYTES) throw new SpeakerError('The download of Spotify\'s player is far bigger than it should be, so it was not used.')
      parts.push(part)
    }
    const archive = join(tmp, 'soloist.tar.gz')
    await writeFile(archive, Buffer.concat(parts))
    const into = join(tmp, 'files')
    mkdirSync(into)
    const unpacked = await run('tar', ['-xzf', archive, '-C', into, '--no-same-owner', '--no-same-permissions'])
    if (unpacked.code !== 0) throw new SpeakerError('The download of Spotify\'s player arrived damaged. Try again.')
    const found = [into, ...readdirSync(into).map((n) => join(into, n))].map((d) => join(d, 'soloist')).find((f) => {
      try {
        return lstatSync(f).isFile()
      } catch {
        return false
      }
    })
    if (!found) throw new SpeakerError('The download from Spotify holds no player. They may have changed it: look for an update of Pico-Bot.')
    chmodSync(found, 0o700)
    // Only one that runs here takes the place of the one before.
    const said = await run(found, ['--version'])
    if (said.code !== 0) {
      console.error('[spotify speaker]', said.out)
      throw new SpeakerError(whyNot(said.out))
    }
    renameSync(found, program())
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

let renewedAt = 0
/** A build that is getting old is swapped for a new one. True when the program changed. */
async function renew(): Promise<boolean> {
  renewedAt = Date.now()
  const said = await run(program(), ['--version'])
  version = said.out.match(/\b\d+\.\d+(\.\d+)*\b/)?.[0] ?? null
  const made = buildDate(said.out) ?? statSync(program()).mtimeMs
  if (said.code === 0 && Date.now() - made < RENEW_DAYS * DAY) return false
  await fetchProgram()
  version = (await run(program(), ['--version'])).out.match(/\b\d+\.\d+(\.\d+)*\b/)?.[0] ?? null
  return true
}

// --- the key ------------------------------------------------------------------------------------------

const keyMark = () => join(home(), 'has-key')
const hasKey = () => existsSync(keyMark())

async function saveKey(key: string): Promise<void> {
  const r = await run(program(), ['setup-api-key', '--data-dir', playerData()], `${key}\n`)
  if (r.code !== 0) throw new SpeakerError('Spotify\'s player didn\'t accept that key. Copy it again from Spotify\'s page, all of it.')
  await writeFile(keyMark(), '')
}

// --- the programs --------------------------------------------------------------------------------------

let pulse: ChildProcess | null = null
let player: ChildProcess | null = null
let socket: WebSocket | null = null
let playingAs = ''
let lastWords = ''
let startedAt = 0
let falls = 0
let notBefore = 0
/** Counts starts and stops: what still arrives from an earlier round is ignored. */
let round = 0

let pulseOk = false
const canPulse = () => (pulseOk ||= spawnSync('pulseaudio', ['--version'], { stdio: 'ignore' }).status === 0)

/** Programs on their way out. They clean up after themselves (the pipe, the sign-in's lock), so the next ones wait for that. */
const leaving = new Set<Promise<void>>()
const allGone = async (): Promise<void> => void (await Promise.all(leaving))

async function startPulse(): Promise<void> {
  if (pulse) return
  // (Its settings are split on spaces, with no way round that.)
  if (/\s/.test(pulseDir())) throw new SpeakerError('The data folder has a space in its name, which the sound part can\'t handle.')
  rmSync(join(pulseDir(), 'native'), { force: true })
  rmSync(pipe(), { force: true })
  // 48 kHz because that divides evenly into the robot's 16 kHz (see robotSound).
  const child = spawn('pulseaudio', ['--daemonize=no', '-n', '--use-pid-file=no', '--exit-idle-time=-1', '--log-target=stderr', '--log-level=error',
    '-L', `module-native-protocol-unix socket=${join(pulseDir(), 'native')} auth-anonymous=1`,
    '-L', `module-pipe-sink sink_name=robot file=${pipe()} format=s16le rate=${PIPE_RATE} channels=2`], { env: surroundings(), stdio: 'ignore' })
  pulse = child
  child.on('error', () => {})
  child.on('close', () => {
    if (pulse !== child) return
    // Without it there is no sound, and Soloist doesn't find its way back to a new one: start over.
    pulse = null
    stopPrograms()
  })
  for (let i = 0; i < 100; i++) {
    if (existsSync(join(pulseDir(), 'native')) && existsSync(pipe())) return
    if (pulse !== child) break
    await new Promise((r) => setTimeout(r, 100))
  }
  child.kill('SIGKILL')
  throw new SpeakerError('The sound part (PulseAudio) doesn\'t start on this server.')
}

async function startPrograms(name: string): Promise<void> {
  const mine = ++round
  state = 'starting'
  trouble = null
  now = nothing()
  makeFolders()
  await allGone()
  await startPulse()
  if (mine !== round) return
  for (const f of ['ws.addr', 'ws.port']) rmSync(join(playerData(), f), { force: true })
  lastWords = ''
  const child = spawn(program(), ['--device-name', name, '--data-dir', playerData(), '--cache-dir', join(home(), 'cache'), '--cache-size', '200', '--initial-volume', '70', '--ws', '127.0.0.1:0'], { env: surroundings(), stdio: ['ignore', 'pipe', 'pipe'] })
  player = child
  playingAs = name
  startedAt = Date.now()
  const hear = (d: Buffer) => {
    lastWords = (lastWords + d).slice(-3000)
    // It takes any key at first. Whether Spotify does shows when somebody picks the robot, and then it only says so here and waits on.
    if (player === child && !now.loggedIn && /login failed/i.test(String(d))) wrongKey()
  }
  child.stdout.on('data', hear)
  child.stderr.on('data', hear)
  child.on('error', () => {})
  child.on('close', (code) => {
    if (player !== child) return
    player = null
    void ended(code)
  })
  void connect(child)
}

/** It stopped by itself. Exit code 10 is Spotify's "this build is too old". */
async function ended(code: number | null): Promise<void> {
  const words = lastWords.trim().split('\n').slice(-4).join('\n')
  const ran = Date.now() - startedAt
  stopPrograms()
  falls = ran > 10 * 60_000 ? 1 : falls + 1
  notBefore = Date.now() + Math.min(10 * 60_000, 2000 * 2 ** falls)
  if (code === 10) {
    if (Date.now() - renewedAt > 3600_000 || falls < 2) {
      try {
        renewedAt = Date.now()
        await fetchProgram()
        notBefore = 0
        return
      } catch (error) {
        return fail(error instanceof SpeakerError ? error.message : 'Spotify\'s player is out of date and couldn\'t be renewed.')
      }
    }
    return fail('Spotify\'s player says it is out of date, and there is no newer one yet.')
  }
  if (falls >= 3) fail(/api.?key/i.test(words) ? 'Spotify doesn\'t accept the key. Make a new one on Spotify\'s page and put it in here.' : 'Spotify\'s player keeps stopping. It is tried again every few minutes.', words)
}

function stopPrograms(): void {
  round += 1
  const [p, a, s] = [player, pulse, socket]
  player = pulse = socket = null
  s?.close()
  for (const child of [p, a]) {
    if (!child) continue
    if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) continue
    const gone: Promise<void> = new Promise<void>((done) => child.once('exit', () => done())).then(() => void leaving.delete(gone))
    leaving.add(gone)
    child.kill('SIGTERM')
    setTimeout(() => child.kill('SIGKILL'), 3000).unref()
  }
  const was = speakerPlaying()
  now = nothing()
  if (state !== 'problem') state = 'starting'
  if (was) tell()
}

// --- steering it ----------------------------------------------------------------------------------------

/** It writes down where it can be reached once it is up. */
async function connect(child: ChildProcess): Promise<void> {
  while (player === child) {
    let address = ''
    try {
      const host = readFileSync(join(playerData(), 'ws.addr'), 'utf8').trim()
      const port = Number(readFileSync(join(playerData(), 'ws.port'), 'utf8'))
      if (/^(127\.0\.0\.1|localhost|::1)$/.test(host) && port > 0) address = `ws://${host.includes(':') ? `[${host}]` : host}:${port}`
    } catch { /* not yet */ }
    if (address) {
      await new Promise<void>((over) => {
        const ws = new WebSocket(address)
        ws.onopen = () => (socket = ws)
        ws.onmessage = (m) => player === child && heard(String(m.data))
        ws.onerror = () => {}
        ws.onclose = () => {
          if (socket === ws) socket = null
          over()
        }
      })
    }
    await new Promise((r) => setTimeout(r, 500))
  }
}

export type SpeakerCommand = 'play' | 'pause' | 'skip_next' | 'skip_prev' | 'activate'
/** Tells it to do something. False when it isn't there to be told. */
export function tellSpeaker(command: SpeakerCommand | 'set_volume', more: Record<string, unknown> = {}): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false
  socket.send(JSON.stringify({ type: 'command', command, ...more }))
  return true
}

interface Entity { uri?: string; decorations?: { identity?: { name?: string }; visual_identity?: { cover?: { url?: string; uri?: string }[] }; creators?: Entity[]; parent?: { entity?: Entity }; playback?: { duration_ms?: number } } }
function songOf(item: Entity | null | undefined): SpeakerSong | null {
  const d = item?.decorations
  if (!item?.uri || !d?.identity?.name) return null
  const by = (d.creators ?? []).map((c) => c.decorations?.identity?.name).filter(Boolean).join(', ')
  const cover = d.visual_identity?.cover?.map((c) => c.url ?? c.uri ?? '').find((u) => /^https:\/\/[a-z0-9.-]+\.(scdn\.co|spotifycdn\.com)\//.test(u))
  const ms = Number(d.playback?.duration_ms)
  // (A podcast has no artist; the show it belongs to says as much.)
  return { uri: item.uri, title: d.identity.name.slice(0, 200), artist: (by || d.parent?.entity?.decorations?.identity?.name || '').slice(0, 200) || null, duration: ms > 0 ? ms / 1000 : null, cover: cover ?? null }
}

/** What it says, as far as we need it. Anything else, now or in a later version, is passed over. */
export function heard(text: string): void {
  let m: { type?: string; logged_in?: boolean; is_active?: boolean; status?: string; item?: Entity | null; position?: { position_ms?: number; timestamp_ms?: number; speed?: number }; volume?: number; message?: string }
  try {
    m = JSON.parse(text)
  } catch {
    return
  }
  if (!m || typeof m !== 'object') return
  if (m.type === 'error') return console.warn('[spotify speaker]', String(m.message).slice(0, 200))
  if (typeof m.logged_in === 'boolean') {
    now.loggedIn = m.logged_in
    if (m.logged_in) trouble = null
    else now.active = false
    state = m.logged_in ? 'ready' : 'waiting'
  }
  if (typeof m.is_active === 'boolean') now.active = m.is_active && now.loggedIn
  if (typeof m.status === 'string') {
    // (Between two songs it says "buffering": that is not the end of the music.)
    if (m.status !== 'buffering') now.status = m.status
  }
  if ('item' in m) now.song = songOf(m.item) ?? (m.item ? now.song : null)
  if (typeof m.volume === 'number') now.volume = m.volume
  if (m.position && Number.isFinite(m.position.position_ms)) {
    now.at = m.position.position_ms! / 1000
    // Same machine, same clock; but a time from long ago would put it far past the end of the song.
    const age = Date.now() - (m.position.timestamp_ms ?? Date.now())
    now.since = age >= 0 && age < 6 * 3600_000 ? Date.now() - age : Date.now()
    now.speed = m.position.speed ?? 1
  }
  tell()
}

// --- keeping it going --------------------------------------------------------------------------------------

let working = false
/** Called every few seconds and after a change: starts, stops, renames or renews it, whatever is needed. */
export async function keepSpeaker(): Promise<void> {
  if (working) return
  working = true
  try {
    const name = speakerName()
    if (!name) {
      if (player || pulse) stopPrograms()
      state = 'off'
      trouble = null
      return
    }
    if (player) {
      if (name !== playingAs && !speakerPlaying()) stopPrograms()
      // Once a day a look at its age, when nobody is listening.
      else if (Date.now() - renewedAt > DAY && !speakerPlaying() && (await renew().catch(() => false))) stopPrograms()
      else return
    }
    if (!hasKey()) return void (state = 'key')
    if (Date.now() < notBefore) return
    if (!canPulse()) {
      state = 'packages'
      return
    }
    if (!existsSync(program())) {
      state = 'fetching'
      await fetchProgram()
    }
    await renew().catch((error) => console.warn('[spotify speaker]', error instanceof Error ? error.message : error))
    await startPrograms(name)
  } catch (error) {
    if (!(error instanceof SpeakerError)) problem('spotify speaker', error)
    notBefore = Date.now() + 5 * 60_000
    fail(error instanceof SpeakerError ? error.message : 'Something went wrong with Spotify\'s player.')
  } finally {
    working = false
  }
}

/** Switches it on, for one robot. With a new key, that is saved first (and the player fetched for it). */
export async function speakerOn(robotId: string, key = ''): Promise<void> {
  if (working) throw new SpeakerError('It is still busy with the last change. Try again in a moment.')
  if (!canPulse()) throw new SpeakerError('The server is missing PulseAudio. Run "update --force" on the server once, which installs it.')
  if (!key && !hasKey()) throw new SpeakerError('Paste your Soloist key first.')
  if (key && !/^[\x21-\x7e]{8,4096}$/.test(key)) throw new SpeakerError('That doesn\'t look like a key: it is one long word without spaces.')
  if (key) {
    working = true
    try {
      state = 'fetching'
      trouble = null
      if (!existsSync(program())) await fetchProgram()
      if (player) stopPrograms()
      await allGone()
      makeFolders()
      await saveKey(key)
    } catch (error) {
      state = chosen().on ? 'starting' : 'off'
      throw error
    } finally {
      working = false
    }
  }
  kvSet(KEY, { on: true, robotId })
  falls = 0
  notBefore = 0
  state = 'starting'
  void keepSpeaker()
}

/** Off. `forget` also throws away the key, the sign-in and the program. */
export async function speakerOff(forget = false): Promise<void> {
  kvSet(KEY, { ...chosen(), on: false })
  stopPrograms()
  state = 'off'
  trouble = null
  if (!forget) return
  await allGone()
  rmSync(home(), { recursive: true, force: true })
}

export const stopSpeaker = (): void => stopPrograms()

// --- the sound ----------------------------------------------------------------------------------------------

const PIPE_RATE = 48000
const RATE = 16000
/** 16-bit, two channels. */
const FRAME = 4
/** How far ahead of the ear: enough to ride out a hiccup on the Wi-Fi, short enough that pause and skip are quick. */
const AHEAD_MS = 900
const EVERY_MS = 100

/**
 * 48 kHz stereo into what the robot plays: 16 kHz mono, without the low notes that only make the
 * little speaker rattle, and a bit louder, with the peaks rounded off instead of cut.
 */
export function robotSound(): (input: Buffer) => Buffer {
  const taps = 48
  const cut = 7200 / PIPE_RATE
  const fir = Array.from({ length: taps }, (_, i) => {
    const x = i - (taps - 1) / 2
    return 2 * cut * (Math.sin(2 * Math.PI * cut * x) / (2 * Math.PI * cut * x)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (taps - 1)))
  })
  const sum = fir.reduce((a, b) => a + b, 0)
  const past = new Float64Array(taps)
  let at = 0
  let turn = 0
  // Two gentle steps at 160 Hz.
  const keep = Math.exp((-2 * Math.PI * 160) / RATE)
  const hp = [0, 0, 0, 0]
  const GAIN = 1.6
  return (input) => {
    const frames = Math.floor(input.length / FRAME)
    const out = Buffer.alloc(Math.floor((frames + turn) / 3) * 2)
    let o = 0
    for (let i = 0; i < frames; i++) {
      past[at] = (input.readInt16LE(i * FRAME) + input.readInt16LE(i * FRAME + 2)) / 65536
      at = (at + 1) % taps
      if (++turn < 3) continue
      turn = 0
      let x = 0
      for (let k = 0; k < taps; k++) x += past[(at + k) % taps]! * fir[k]!
      x /= sum
      for (const s of [0, 2]) {
        const y = keep * (hp[s + 1]! + x - hp[s]!)
        hp[s] = x
        hp[s + 1] = y
        x = y
      }
      x *= GAIN
      // Straight up to 0.6, then bending towards 1 and never past it.
      const loud = Math.abs(x)
      if (loud > 0.6) x = Math.sign(x) * (0.6 + 0.4 * Math.tanh((loud - 0.6) / 0.4))
      out.writeInt16LE(Math.round(x * 32767), o)
      o += 2
    }
    return out
  }
}

let listening: Readable | null = null
/**
 * What Spotify plays, for the robot, at the speed it is played. Nothing takes the sound out of the
 * pipe while the robot isn't there, and Soloist then waits: no song starts without its first notes.
 */
export function speakerStream(): Readable {
  let fd: number
  try {
    fd = openSync(pipe(), constants.O_RDONLY | constants.O_NONBLOCK)
  } catch {
    throw new SpeakerError('Spotify\'s player isn\'t running.')
  }
  // One pipe, one listener: a robot that comes back after losing its Wi-Fi takes over from itself.
  listening?.destroy()
  const convert = robotSound()
  const piece = Buffer.alloc((PIPE_RATE * FRAME * EVERY_MS) / 1000)
  let left = Buffer.alloc(0)
  let began = Date.now()
  let taken = 0
  let full = false
  const stream = new Readable({
    highWaterMark: RATE, // half a second
    read: () => void (full = false),
    destroy: (error, done) => {
      clearInterval(timer)
      closeSync(fd)
      if (listening === stream) listening = null
      done(error)
    },
  })
  const step = () => {
    // The robot was held up: go on from here, instead of catching up and staying behind for good.
    const owed = () => ((Date.now() - began + AHEAD_MS) / 1000) * PIPE_RATE * FRAME - taken
    if (owed() > 2 * AHEAD_MS * (PIPE_RATE / 1000) * FRAME) {
      began = Date.now() - AHEAD_MS
      taken = AHEAD_MS * (PIPE_RATE / 1000) * FRAME
    }
    while (!full && owed() >= piece.length) {
      let n = 0
      try {
        n = readSync(fd, piece, 0, piece.length, null)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EAGAIN') return
      }
      // Nobody at the other end any more: PulseAudio stopped.
      if (n <= 0) return void stream.push(null)
      taken += n
      const all = Buffer.concat([left, piece.subarray(0, n)])
      const whole = all.length - (all.length % FRAME)
      left = Buffer.from(all.subarray(whole))
      full = !stream.push(convert(all.subarray(0, whole)))
    }
  }
  const timer = setInterval(step, EVERY_MS)
  listening = stream
  step()
  return stream
}
