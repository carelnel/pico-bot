// Music. Two ways to play:
//   - Spotify, on your own speakers: the robot is the remote control. Spotify can't be played on
//     the robot itself (its Web API only steers devices that are already Spotify players).
//   - Radio stations and your own files, on the robot's little speaker: this server turns them
//     into the plain 16 kHz sound the robot plays, with ffmpeg, and the robot streams that.
import { AsyncLocalStorage } from 'node:async_hooks'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { basename, extname, join, relative, resolve } from 'node:path'
import type { Readable } from 'node:stream'
import type { Command } from '../../shared/protocol'
import { marqueeFrames, framesToHex } from '../../shared/marquee'
import type { NoiseKey } from '../../shared/sounds'
import { MAX_STOP_SECONDS, noises } from '../../shared/sounds'
import { dataDir, kvGet, kvSet } from './db'
import { modernFirmware } from './notify'
import { getRobot, hasQueued, queueCommand } from './robots'
import { getSettings } from './settings'

// --- Spotify ---------------------------------------------------------------------------------------

const ACCOUNTS = 'https://accounts.spotify.com'
const API = 'https://api.spotify.com/v1'
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private user-library-read'

interface Tokens { access: string; refresh: string; expiresAt: number; name?: string }
const tokens = () => kvGet<Tokens | null>('spotify-tokens', null)

export class MusicError extends Error {}

/** The address to send the person to. They come back with a code in the address bar. */
export function spotifyAuthUrl(redirectUri: string): string {
  const { spotifyClientId } = getSettings().music
  if (!spotifyClientId) throw new MusicError('Add your Spotify Client ID first.')
  const verifier = randomBytes(48).toString('base64url')
  kvSet('spotify-pending', { verifier, redirectUri, at: Date.now() })
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const q = new URLSearchParams({ client_id: spotifyClientId, response_type: 'code', redirect_uri: redirectUri, code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES })
  return `${ACCOUNTS}/authorize?${q}`
}

async function tokenRequest(form: Record<string, string>): Promise<Tokens> {
  const r = await fetch(`${ACCOUNTS}/api/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form), signal: AbortSignal.timeout(15_000) })
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string; error?: string }
  if (!r.ok || !j.access_token) throw new MusicError(`Spotify said no: ${j.error_description ?? j.error ?? r.status}`)
  const old = tokens()
  return { access: j.access_token, refresh: j.refresh_token ?? old?.refresh ?? '', expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 - 60_000, name: old?.name }
}

/** Finishes connecting: takes the code, or the whole address the browser ended up on. */
export async function spotifyFinish(codeOrUrl: string): Promise<string> {
  const pending = kvGet<{ verifier: string; redirectUri: string; at: number } | null>('spotify-pending', null)
  if (!pending) throw new MusicError('Press Connect first, then paste the address you end up on.')
  let code = codeOrUrl.trim()
  if (code.includes('code=') || code.includes('error=')) {
    const q = new URLSearchParams(code.slice(code.indexOf('?') + 1))
    if (q.get('error')) throw new MusicError(`Spotify didn't connect: ${q.get('error')}.`)
    code = q.get('code') ?? ''
  }
  if (!code) throw new MusicError('That address has no code in it. Copy the whole address from the browser\'s address bar.')
  const t = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: pending.redirectUri, client_id: getSettings().music.spotifyClientId, code_verifier: pending.verifier })
  kvSet('spotify-tokens', t)
  kvSet('spotify-pending', null)
  const me = await spotify<{ display_name?: string; id?: string }>('GET', '/me').catch(() => null)
  t.name = me?.display_name || me?.id || 'your account'
  kvSet('spotify-tokens', t)
  return t.name
}

export function spotifyDisconnect(): void {
  kvSet('spotify-tokens', null)
}

export const spotifyConnected = (): boolean => Boolean(tokens()?.refresh)
export const spotifyName = (): string | null => tokens()?.name ?? null

async function accessToken(): Promise<string> {
  let t = tokens()
  if (!t?.refresh) throw new MusicError('Spotify isn\'t connected.')
  if (Date.now() > t.expiresAt) {
    t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: getSettings().music.spotifyClientId })
    kvSet('spotify-tokens', t)
  }
  return t.access
}

async function spotify<T = unknown>(method: string, path: string, body?: unknown): Promise<T | null> {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12_000),
  })
  if (r.status === 204 || r.status === 202) return null
  const text = await r.text()
  const j = text ? (JSON.parse(text.startsWith('{') || text.startsWith('[') ? text : '{}') as Record<string, unknown>) : null
  if (!r.ok) {
    const e = (j?.error ?? {}) as { message?: string; reason?: string }
    if (e.reason === 'PREMIUM_REQUIRED' || r.status === 403) throw new MusicError('Spotify only lets Premium accounts be steered from outside.')
    if (e.reason === 'NO_ACTIVE_DEVICE' || r.status === 404) throw new MusicError('No Spotify player is on. Open Spotify on a phone, computer or speaker first.')
    throw new MusicError(`Spotify: ${e.message ?? r.status}`)
  }
  return j as T
}

export interface SpotifyDevice { id: string; name: string; type: string; is_active: boolean }

export async function spotifyDevices(): Promise<SpotifyDevice[]> {
  return (await spotify<{ devices: SpotifyDevice[] }>('GET', '/me/player/devices'))?.devices ?? []
}

/** The player to use: the one named in the settings, else the active one, else the first. */
async function spotifyTarget(): Promise<SpotifyDevice> {
  const devices = await spotifyDevices()
  const wanted = getSettings().music.spotifyDevice.toLowerCase()
  const d = (wanted && devices.find((x) => x.name.toLowerCase() === wanted)) || devices.find((x) => x.is_active) || devices[0]
  if (!d) throw new MusicError('No Spotify player is on. Open Spotify on a phone, computer or speaker first.')
  return d
}

interface SpotifyItem { uri: string; name: string; artists?: { name: string }[]; owner?: { display_name?: string } }

export async function spotifyPlaylists(): Promise<{ name: string; uri: string }[]> {
  const j = await spotify<{ items: SpotifyItem[] }>('GET', '/me/playlists?limit=50')
  return (j?.items ?? []).filter(Boolean).map((p) => ({ name: p.name, uri: p.uri }))
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Starts something on Spotify: liked songs, one of your playlists by name, or the best match for the words. */
async function spotifyPlay(query: string): Promise<{ title: string; where: string }> {
  const device = await spotifyTarget()
  const start = async (body: Record<string, unknown>, shuffle = false) => {
    if (shuffle) await spotify('PUT', `/me/player/shuffle?state=true&device_id=${device.id}`).catch(() => null)
    await spotify('PUT', `/me/player/play?device_id=${device.id}`, body)
  }
  const q = plain(query)
  if (!q || /^(music|some music|something|anything|a song|songs|my music|my songs|my favou?rites|my liked songs|liked songs|my likes|favou?rites)$/.test(q)) {
    const liked = await spotify<{ items: { track: SpotifyItem }[] }>('GET', '/me/tracks?limit=50')
    const uris = (liked?.items ?? []).map((i) => i.track?.uri).filter(Boolean)
    if (uris.length) {
      await start({ uris: uris.sort(() => Math.random() - 0.5) })
      return { title: 'your liked songs', where: device.name }
    }
    await start({})
    return { title: 'music', where: device.name }
  }
  const mine = await spotifyPlaylists().catch(() => [])
  const wanted = q.replace(/^(my |the )/, '').replace(/ playlist$/, '')
  const playlist = mine.find((p) => plain(p.name) === wanted) ?? mine.find((p) => plain(p.name).includes(wanted) && wanted.length >= 3)
  if (playlist) {
    await start({ context_uri: playlist.uri }, true)
    return { title: `your playlist ${playlist.name}`, where: device.name }
  }
  const found = await spotify<{ tracks?: { items: SpotifyItem[] }; artists?: { items: SpotifyItem[] }; playlists?: { items: (SpotifyItem | null)[] } }>('GET', `/search?q=${encodeURIComponent(query)}&type=track,artist,playlist&limit=5`)
  const artist = found?.artists?.items.find((a) => plain(a.name) === wanted)
  if (artist) {
    await start({ context_uri: artist.uri }, true)
    return { title: artist.name, where: device.name }
  }
  const track = found?.tracks?.items[0]
  if (track) {
    await start({ uris: [track.uri] })
    return { title: `${track.name} by ${track.artists?.map((a) => a.name).join(' and ') ?? 'someone'}`, where: device.name }
  }
  const list = found?.playlists?.items.find(Boolean)
  if (list) {
    await start({ context_uri: list.uri }, true)
    return { title: list.name, where: device.name }
  }
  throw new MusicError(`I couldn't find ${query} on Spotify.`)
}

// --- radio and your own files, on the robot --------------------------------------------------------

let ffmpegOk: boolean | null = null
export function hasFfmpeg(): boolean {
  if (ffmpegOk === null) ffmpegOk = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0
  return ffmpegOk
}

export function musicFolder(): string {
  const folder = getSettings().music.folder.trim() || join(dataDir(), 'music')
  if (!existsSync(folder)) {
    try {
      mkdirSync(folder, { recursive: true })
    } catch {
      /* a folder that can't be made just has no music in it */
    }
  }
  return folder
}

export interface Track { id: string; title: string; folder: string; path: string }
let trackCache: { at: number; folder: string; tracks: Track[] } | null = null
const soundFiles = new Set(['.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.aac', '.wav', '.wma'])

/** Every song in the music folder (and the folders in it), by name. */
export function tracks(): Track[] {
  const root = musicFolder()
  if (trackCache && trackCache.folder === root && Date.now() - trackCache.at < 30_000) return trackCache.tracks
  const out: Track[] = []
  const walk = (dir: string, depth: number) => {
    let names: string[]
    try {
      names = readdirSync(dir).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    } catch {
      return
    }
    for (const name of names) {
      if (name.startsWith('.') || out.length >= 5000) continue
      const full = join(dir, name)
      let st
      try {
        st = statSync(full)
      } catch {
        continue
      }
      if (st.isDirectory() && depth < 4) walk(full, depth + 1)
      else if (st.isFile() && soundFiles.has(extname(name).toLowerCase())) {
        const rel = relative(root, full)
        out.push({ id: createHash('sha1').update(rel).digest('hex').slice(0, 12), title: basename(name, extname(name)).replace(/^\d+[\s._-]+/, '').replace(/_/g, ' '), folder: relative(root, dir), path: full })
      }
    }
  }
  walk(root, 0)
  trackCache = { at: Date.now(), folder: root, tracks: out }
  return out
}

export interface Playing {
  source: 'spotify' | 'radio' | 'folder' | 'noise'
  title: string
  where: string
  since: number
  /** For your own files: what comes next, as track ids. */
  queue?: string[]
  station?: string
  /** For rain, sea or a fan: which. */
  noise?: NoiseKey
  /** Started by an alarm: a tap on the robot's head stops it, wherever it plays. */
  alarm?: boolean
  /** The robot's own speaker was needed for something else (it listened or talked) since this moment. */
  pausedAt?: number
  /** When it was last seen listening, thinking or talking since then: a conversation can take a while. */
  talkedAt?: number
  /** How many times in a row it stopped right after starting, so a station that is down isn't tried for ever. */
  falls?: number
}
const playing = new Map<string, Playing>()
export const nowPlaying = (robotId: string): Playing | null => playing.get(robotId) ?? null

const robotCanPlay = (robotId: string, needsFfmpeg = true): string | null => {
  const robot = getRobot(robotId)
  if (!robot.capabilities.audio && robot.firmware !== 'sim') return 'I have no speaker yet, so I can\'t play that myself.'
  const [major = 0, minor = 0] = (robot.firmware ?? '0').split('.').map(Number)
  if (robot.firmware !== 'sim' && !(major > 0 || minor >= 8)) return 'I need the 0.8 firmware before I can play music myself.'
  if (needsFfmpeg && !hasFfmpeg()) return 'The server needs ffmpeg before I can play music myself.'
  return null
}

/** Commands a voice answer holds back until the robot has finished speaking (speaking stops its own music). */
// Kept per request: with two robots asking at once, one must never collect (and later play) the other's commands.
const holding = new AsyncLocalStorage<Command[]>()
const send = (robotId: string, command: Command) => {
  const held = holding.getStore()
  if (held) held.push(command)
  else queueCommand(robotId, command, 'system')
}

/** Runs `job` with its robot commands collected instead of sent: the caller sends them after the reply is said. */
export async function holdingCommands<T>(job: () => Promise<T>): Promise<{ result: T; commands: Command[] }> {
  const commands: Command[] = []
  const result = await holding.run(commands, job)
  return { result, commands }
}

function announce(robotId: string, title: string): void {
  const robot = getRobot(robotId)
  if (modernFirmware(robot)) send(robotId, { type: 'matrix', frames: framesToHex(marqueeFrames(title).slice(0, 400)), ms: 75, loops: 1, label: `Now playing: ${title}`.slice(0, 60) })
  else send(robotId, { type: 'chest', name: 'music', seconds: 8 })
}

function startOnRobot(robotId: string, path: string, now: Playing): void {
  playing.set(robotId, now)
  send(robotId, { type: 'music', path, title: now.title.slice(0, 80) })
  // (No words across the chest for somebody who is trying to sleep.)
  if (now.source === 'noise') send(robotId, { type: 'chest', name: now.noise === 'rain' ? 'rain' : 'music', seconds: 6 })
  else announce(robotId, now.title)
}

function playStation(robotId: string, index: number): Playing {
  const station = getSettings().music.stations[index]!
  const now: Playing = { source: 'radio', title: station.name, where: 'me', since: Date.now(), station: station.name }
  startOnRobot(robotId, `/api/device/music/radio?i=${index}`, now)
  return now
}

function playTracks(robotId: string, list: Track[], what: string): Playing {
  const now: Playing = { source: 'folder', title: list.length > 1 ? what : list[0]!.title, where: 'me', since: Date.now(), queue: list.slice(1, 200).map((t) => t.id) }
  startOnRobot(robotId, `/api/device/music/file?id=${list[0]!.id}`, { ...now, title: list[0]!.title })
  return now
}

// --- sleep and focus sounds -------------------------------------------------------------------------

/** Rain, the sea, a fan or white noise on the robot's own speaker (see noise.ts), for a while or until stopped. */
export function playNoise(robotId: string, key: NoiseKey, seconds?: number): Played {
  const no = robotCanPlay(robotId, false)
  if (no) throw new MusicError(no)
  const title = noises.find((n) => n.key === key)!.label
  const now: Playing = { source: 'noise', title, where: 'me', since: Date.now(), noise: key }
  stopMusicIn(robotId, seconds ?? null)
  startOnRobot(robotId, `/api/device/music/noise?kind=${key}`, now)
  return { title, where: 'me', source: 'noise' }
}

// --- stopping after a while -------------------------------------------------------------------------

/** When each robot's music stops by itself. */
const stopsAt = new Map<string, number>()
/** A sleep sound gets softer over its last half minute instead of breaking off. */
export const FADE_SECONDS = 30

/** "Stop in thirty minutes", for whatever is playing. Null takes it back. */
export function stopMusicIn(robotId: string, seconds: number | null): void {
  if (seconds === null) stopsAt.delete(robotId)
  else stopsAt.set(robotId, Date.now() + Math.min(MAX_STOP_SECONDS, Math.max(5, seconds)) * 1000)
}

/** How many seconds until the music stops by itself, or null when it plays on. */
export function musicStopsIn(robotId: string): number | null {
  const at = stopsAt.get(robotId)
  return at === undefined ? null : Math.max(0, Math.round((at - Date.now()) / 1000))
}

/** A robot has one speaker: talking or listening ends what it was playing. These have no end of their own, so they can go on after it. */
const goesOn = (p: Playing) => p.source === 'noise' || p.source === 'radio'
const PAUSE_MS = 90_000
/** ... and after a long conversation nobody expects it any more. */
const TALK_MS = 15 * 60_000

/** After a question or a reminder: a sleep sound, or a station with a stop timer, goes on once the robot is quiet again. */
function carryOn(robotId: string, was: Playing): void {
  const robot = getRobot(robotId)
  if (robot.online && ['listening', 'thinking', 'speaking'].includes(robot.state.mode ?? '') && Date.now() - was.pausedAt! < TALK_MS) was.talkedAt = Date.now()
  const since = Date.now() - Math.max(was.pausedAt!, was.talkedAt ?? 0)
  const heard = Date.parse(robot.lastSeen ?? '') >= was.pausedAt! + 2000
  // It is playing already: something newer was started, or the end that was reported was the one before.
  if (robot.state.music && heard) return void playing.set(robotId, { ...was, pausedAt: undefined, talkedAt: undefined })
  if (since > PAUSE_MS || (was.source === 'radio' && !stopsAt.has(robotId) && since > 30_000)) {
    playing.delete(robotId)
    stopsAt.delete(robotId)
    return
  }
  if (since < 4000 || !robot.online || robot.state.music || !['idle', 'clock', 'sleeping'].includes(robot.state.mode ?? 'idle')) return
  if (!heard || hasQueued(robotId)) return
  if (was.source === 'radio' && !stopsAt.has(robotId)) return
  const at = was.source === 'radio' ? getSettings().music.stations.findIndex((s) => s.name === was.station) : 0
  if (at < 0) return void playing.delete(robotId)
  playing.set(robotId, { ...was, pausedAt: undefined, talkedAt: undefined, since: Date.now() })
  queueCommand(robotId, { type: 'music', path: was.source === 'noise' ? `/api/device/music/noise?kind=${was.noise}` : `/api/device/music/radio?i=${at}`, title: was.title.slice(0, 80) }, 'system')
}

/** Every second: stops the music of each robot whose time is up, and picks up what a conversation cut off. */
export function tickMusic(): void {
  for (const [robotId, was] of playing) {
    if (!was.pausedAt) continue
    try {
      carryOn(robotId, was)
    } catch {
      playing.delete(robotId) // the robot was removed
    }
  }
  for (const [robotId, at] of stopsAt) {
    if (Date.now() < at) continue
    stopsAt.delete(robotId)
    void (async () => stopMusic(robotId))().catch(() => null)
  }
}

const shuffled = <T>(list: T[]): T[] => list.map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).map(([, v]) => v)

// --- one front door --------------------------------------------------------------------------------

export interface Played { title: string; where: string; source: Playing['source'] }

/** "Play …": works out what is meant and where it can play. Throws a MusicError with a sentence the robot can say. */
export async function playMusic(robotId: string, query = ''): Promise<Played> {
  const { music } = getSettings()
  const q = plain(query).replace(/^(some |the |a |my )/, '')
  // Something new to play plays on, unless a time is said with it.
  stopsAt.delete(robotId)
  const generic = !q || /^(music|something|anything|song|songs|tunes?)$/.test(q)
  const done = (p: Playing): Played => ({ title: p.title, where: p.where, source: p.source })

  // A station by name, or "the radio".
  const stationAt = music.stations.findIndex((s) => plain(s.name) === q.replace(/ radio$/, '') || (q.length >= 4 && plain(s.name).includes(q.replace(/ radio$/, ''))))
  const wantsRadio = /^(radio|the radio|a radio station|radio station)$/.test(plain(query))
  if (stationAt >= 0 || wantsRadio || (generic && music.source === 'radio')) {
    if (!music.stations.length) throw new MusicError('There are no radio stations set up yet. Add one on the Music page.')
    const no = robotCanPlay(robotId)
    if (no) throw new MusicError(no)
    return done(playStation(robotId, stationAt >= 0 ? stationAt : Math.floor(Math.random() * music.stations.length)))
  }

  // Your own files: a song or a folder by name, or all of it shuffled.
  const all = tracks()
  const wantsFolder = /^(my (own )?(music|songs|files|collection)|my music folder|local music)$/.test(plain(query))
  if (all.length && !generic && !wantsFolder) {
    const folder = all.filter((t) => plain(t.folder).split(' ').length && plain(basename(t.folder)) === q)
    const hit = folder.length ? folder : all.filter((t) => plain(t.title) === q)
    const loose = hit.length ? hit : q.length >= 4 ? all.filter((t) => plain(t.title).includes(q)) : []
    if (loose.length) {
      const no = robotCanPlay(robotId)
      if (no) throw new MusicError(no)
      return done(playTracks(robotId, loose, folder.length ? basename(folder[0]!.folder) : loose[0]!.title))
    }
  }
  const folderFirst = wantsFolder || (generic && (music.source === 'folder' || (music.source === 'auto' && !spotifyConnected() && all.length > 0)))
  if (folderFirst) {
    if (!all.length) throw new MusicError('There is no music in my folder yet. Copy some songs into it; the Music page says where it is.')
    const no = robotCanPlay(robotId)
    if (no) throw new MusicError(no)
    return done(playTracks(robotId, shuffled(all), 'your music'))
  }

  if (spotifyConnected()) {
    const p = await spotifyPlay(generic ? '' : query)
    const now: Playing = { source: 'spotify', title: p.title, where: p.where, since: Date.now() }
    playing.set(robotId, now)
    announce(robotId, p.title)
    return done(now)
  }
  if (generic && music.stations.length && !robotCanPlay(robotId)) return done(playStation(robotId, Math.floor(Math.random() * music.stations.length)))
  throw new MusicError(generic ? 'There is nothing to play music with yet. Connect Spotify or add a radio station on the Music page.' : `I couldn't find ${query}. Connect Spotify on the Music page and I can look there.`)
}

/** Stops whatever this robot started (its own speaker, and Spotify). Returns whether anything was playing. */
export async function stopMusic(robotId: string): Promise<boolean> {
  const was = playing.get(robotId)
  playing.delete(robotId)
  stopsAt.delete(robotId)
  const robot = getRobot(robotId)
  let stopped = false
  if (was && was.source !== 'spotify') {
    queueCommand(robotId, { type: 'music_stop' }, 'system')
    stopped = true
  } else if (robot.state.music) {
    queueCommand(robotId, { type: 'music_stop' }, 'system')
    stopped = true
  }
  if (spotifyConnected() && (!was || was.source === 'spotify')) {
    const state = await spotify<{ is_playing?: boolean }>('GET', '/me/player').catch(() => null)
    if (state?.is_playing) {
      await spotify('PUT', '/me/player/pause').catch(() => null)
      stopped = true
    }
  }
  return stopped
}

export async function resumeMusic(robotId: string): Promise<Played> {
  if (!spotifyConnected()) return playMusic(robotId)
  const device = await spotifyTarget()
  await spotify('PUT', `/me/player/play?device_id=${device.id}`)
  const now = (await whatsPlaying(robotId)) ?? { title: 'music', where: device.name, source: 'spotify' as const }
  playing.set(robotId, { ...now, since: Date.now() })
  return now
}

/** Next (or the one before): the next file in the queue, another station, or Spotify's own next. */
export async function skipMusic(robotId: string, back = false): Promise<Played | null> {
  const was = playing.get(robotId)
  if (was?.source === 'folder') {
    const next = tracks().find((t) => t.id === was.queue?.[0])
    if (!next) {
      await stopMusic(robotId)
      return null
    }
    const now: Playing = { ...was, title: next.title, since: Date.now(), queue: was.queue!.slice(1) }
    startOnRobot(robotId, `/api/device/music/file?id=${next.id}`, now)
    return now
  }
  if (was?.source === 'noise') {
    const at = noises.findIndex((n) => n.key === was.noise)
    return playNoise(robotId, noises[(at + (back ? noises.length - 1 : 1)) % noises.length]!.key, musicStopsIn(robotId) ?? undefined)
  }
  if (was?.source === 'radio') {
    const { stations } = getSettings().music
    const at = stations.findIndex((s) => s.name === was.station)
    return playStation(robotId, (at + (back ? stations.length - 1 : 1)) % stations.length)
  }
  if (!spotifyConnected()) return null
  await spotify('POST', back ? '/me/player/previous' : '/me/player/next')
  await new Promise((r) => setTimeout(r, 700))
  return whatsPlaying(robotId)
}

/** A tap on its head: the robot has already stopped its own speaker; music an alarm started on Spotify stops too. */
export function onMusicTouch(robotId: string): void {
  const was = playing.get(robotId)
  if (!was) return
  if (was.source !== 'spotify') {
    playing.delete(robotId)
    stopsAt.delete(robotId)
  } else if (was.alarm) void stopMusic(robotId).catch(() => null)
}

/** A song the robot was playing itself came to its end: on to the next one in the queue. */
export function onMusicEnd(robotId: string): void {
  const was = playing.get(robotId)
  if (!was || was.source === 'spotify' || Date.now() - was.since < 3000) return
  if (was.source === 'folder' && was.queue?.length) void skipMusic(robotId).catch(() => null)
  else if (goesOn(was) && (musicStopsIn(robotId) ?? 1) > 0) {
    const falls = Date.now() - was.since < 15_000 ? (was.falls ?? 0) + 1 : 0
    if (falls < 3) playing.set(robotId, { ...was, pausedAt: Date.now(), falls })
    else {
      playing.delete(robotId)
      stopsAt.delete(robotId)
    }
  } else {
    playing.delete(robotId)
    stopsAt.delete(robotId)
  }
}

export async function whatsPlaying(robotId: string): Promise<Played | null> {
  const was = playing.get(robotId)
  if (was && was.source !== 'spotify') return { title: was.title, where: was.where, source: was.source }
  if (!spotifyConnected()) return null
  const s = await spotify<{ is_playing?: boolean; item?: SpotifyItem; device?: { name: string } }>('GET', '/me/player').catch(() => null)
  if (!s?.is_playing || !s.item) return null
  return { title: `${s.item.name}${s.item.artists?.length ? ` by ${s.item.artists.map((a) => a.name).join(' and ')}` : ''}`, where: s.device?.name ?? 'Spotify', source: 'spotify' }
}

/** Louder or softer on Spotify. Returns the new volume, or null when Spotify isn't the one playing. */
export async function spotifyVolume(step: number): Promise<number | null> {
  if (!spotifyConnected()) return null
  const s = await spotify<{ is_playing?: boolean; device?: { volume_percent?: number; id: string } }>('GET', '/me/player').catch(() => null)
  if (!s?.is_playing || !s.device || s.device.volume_percent === undefined) return null
  const to = Math.max(0, Math.min(100, s.device.volume_percent + step))
  await spotify('PUT', `/me/player/volume?volume_percent=${to}&device_id=${s.device.id}`)
  return to
}

/** What an alarm starts, once it has spoken (see settings.music.alarm). */
export async function alarmMusic(robotId: string): Promise<void> {
  const { alarm, alarmVolume } = getSettings().music
  if (!alarm) return
  const query = alarm === 'liked' ? '' : alarm === 'folder' ? 'my music folder' : alarm.replace(/^(radio|playlist):/, '')
  const p = await playMusic(robotId, query)
  const now = playing.get(robotId)
  if (now) now.alarm = true
  if (p.source === 'spotify' && alarmVolume > 0) {
    const device = await spotifyTarget().catch(() => null)
    if (device) await spotify('PUT', `/me/player/volume?volume_percent=${alarmVolume}&device_id=${device.id}`).catch(() => null)
  }
}

// --- the stream itself -----------------------------------------------------------------------------

/** Any sound ffmpeg can read, as the robot wants it: 16-bit, one channel, 16 kHz, a little louder for a tiny speaker. */
export function pcmStream(input: string, live: boolean): { stream: Readable; stop: () => void } {
  if (!hasFfmpeg()) throw new MusicError('ffmpeg is not installed on the server.')
  // A station is a web address and nothing else: ffmpeg would also open files, pipes and other
  // protocols if handed them, and a playlist on the web must not be able to point it at local files.
  if (live && !/^https?:\/\//i.test(input)) throw new MusicError('A radio station needs an address that starts with http:// or https://.')
  const protocols = live ? 'http,https,tcp,tls,crypto,httpproxy' : 'file'
  const args = ['-hide_banner', '-loglevel', 'error', '-protocol_whitelist', protocols, ...(live ? ['-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5'] : []), '-i', live ? input : `file:${input}`, '-vn', '-ac', '1', '-ar', '16000', '-af', 'highpass=f=180,dynaudnorm=f=250:g=15', '-f', 's16le', 'pipe:1']
  const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] })
  // ffmpeg that can't be started (taken off the server since the last check) ends the sound, not the server.
  child.on('error', () => {
    ffmpegOk = null
    child.stdout.destroy()
  })
  return { stream: child.stdout, stop: () => child.kill('SIGKILL') }
}

export function trackPath(id: string): string | null {
  const t = tracks().find((x) => x.id === id)
  // Only files inside the music folder are ever handed to ffmpeg.
  return t && resolve(t.path).startsWith(resolve(musicFolder())) ? t.path : null
}
