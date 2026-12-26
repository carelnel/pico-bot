// Backups kept somewhere else: each day's backup is also copied to a network drive (SMB, with the
// smbclient program), a cloud folder (WebDAV) or a folder on a drive that is connected to the server.
// A backup on the same disk as the thing it is a backup of only helps with half of what goes wrong.
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, sep } from 'node:path'
import type { CopiesState, CopyFile, Place, PublicPlace } from '../../shared/backup'
import { backupName, listBackups, lockBackup, readBackupFile } from './backup'
import { dataDir, kvGet, kvSet } from './db'
import { report } from './diagnostics'
import { getSettings } from './settings'

// (Both start with "portal-", so they stay out of the backups themselves and survive putting one back.)
const PLACE = 'portal-copies'
const STATE = 'portal-copies-state'
const RETRY_MS = 3600_000

interface Drive {
  list(): Promise<CopyFile[]>
  put(name: string, text: string): Promise<void>
  get(name: string): Promise<string>
  remove(name: string): Promise<void>
}

/** Something the person can do something about, said in their words. */
class PlaceError extends Error {}
const wrong = (text: string): never => {
  throw new PlaceError(text)
}

// --- a folder on the server --------------------------------------------------------------------------

/** Where drives are connected to a Linux machine. The service may write nowhere else (see `sandbox` in install.sh). */
const roots = () => (process.env.PICO_BOT_COPY_ROOTS ?? '/mnt:/media').split(':').filter(Boolean)
const under = (path: string, root: string) => path === root || path.startsWith(root + sep)

function realFolder(address: string): string {
  if (!isAbsolute(address)) wrong('Type the whole path, starting with /mnt or /media.')
  if (!existsSync(address)) wrong(`There is no folder ${address} on the server.`)
  const path = realpathSync(address)
  if (!statSync(path).isDirectory()) wrong(`${address} is a file, not a folder.`)
  if (!roots().some((r) => existsSync(r) && under(path, realpathSync(r)))) wrong(`Only folders under ${roots().join(' or ')} can be used.`)
  return path
}

function folderDrive(place: Place): Drive {
  const top = () => {
    const dir = place.folder ? join(realFolder(place.address), place.folder) : realFolder(place.address)
    if (place.folder) mkdirSync(dir, { recursive: true })
    return realFolder(dir)
  }
  const friendly = <T>(run: () => T): T => {
    try {
      return run()
    } catch (error) {
      const code = (error as { code?: string }).code
      if (code === 'EACCES' || code === 'EPERM') wrong('Pico-Bot may not write in that folder. On the server, give it to the pico-bot user (chown).')
      if (code === 'EROFS') wrong('That folder can only be read. Run "pico-bot update --force" once on the server, which lets Pico-Bot write under /mnt and /media, or check how the drive is connected.')
      if (code === 'ENOSPC') wrong('That drive is full.')
      throw error
    }
  }
  return {
    list: async () => friendly(() => readdirSync(top()).filter((n) => backupName.test(n)).map((name) => ({ name, bytes: statSync(join(top(), name)).size }))),
    put: async (name, text) => friendly(() => {
      // Written beside it first: a copy that stops halfway never takes the place of a whole one.
      const part = join(top(), `${name}.part`)
      writeFileSync(part, text, { mode: 0o600 })
      renameSync(part, join(top(), name))
    }),
    get: async (name) => friendly(() => readFileSync(join(top(), name), 'utf8')),
    remove: async (name) => friendly(() => rmSync(join(top(), name), { force: true })),
  }
}

/** Drives connected under /mnt and /media, to pick from. */
export function connectedFolders(): string[] {
  try {
    return readFileSync('/proc/self/mounts', 'utf8').split('\n').map((l) => (l.split(' ')[1] ?? '').replace(/\\040/g, ' ')).filter((p) => roots().some((r) => under(p, r)))
  } catch {
    return []
  }
}

/** On the very disk the server is on, a copy is lost together with the server. */
function sameDisk(place: Place): boolean {
  try {
    return place.kind === 'folder' && statSync(realFolder(place.address)).dev === statSync(dataDir()).dev
  } catch {
    return false
  }
}

// --- a network drive ----------------------------------------------------------------------------------

// smbclient reads commands from text ("put a b; rm c", and "!" runs a program on this very machine),
// so nothing that means something there is let into a name.
// eslint-disable-next-line no-control-regex -- control characters are exactly what this refuses
const badName = /["';`!|<>*?\\:\u0000-\u001f\u007f]/

const smbSays: [RegExp, string][] = [
  [/LOGON_FAILURE|WRONG_PASSWORD|NO_SUCH_USER/, 'It does not accept that user name and password.'],
  [/ACCOUNT_(LOCKED|DISABLED)|PASSWORD_(EXPIRED|MUST)/, 'That account is locked, switched off or needs a new password.'],
  [/BAD_NETWORK_NAME/, 'There is no shared folder by that name on it.'],
  [/ACCESS_DENIED|MEDIA_WRITE_PROTECTED|NETWORK_ACCESS_DENIED/, 'It lets you in, but not to write in that folder.'],
  [/DISK_FULL|QUOTA/, 'That drive is full.'],
  [/OBJECT_(NAME|PATH)_(NOT_FOUND|INVALID)|NO_SUCH_FILE/, 'That folder is not there.'],
  [/HOST_UNREACHABLE|IO_TIMEOUT|CONNECTION_REFUSED|NETWORK_UNREACHABLE|NOT_FOUND|UNSUCCESSFUL|CONNECTION_(RESET|DISCONNECTED)/, 'Nothing answers at that address. Is it switched on, and is file sharing (SMB) on?'],
]

function smb(args: string[], place: Pick<Place, 'user' | 'password'>): Promise<string> {
  const [domain, user] = place.user.includes('\\') ? place.user.split('\\', 2) as [string, string] : ['', place.user]
  // The name and password travel in the environment: arguments can be read by every user of the machine.
  const env = { PATH: process.env.PATH, HOME: tmpdir(), LC_ALL: 'C.UTF-8', USER: user || 'guest', PASSWD: place.password }
  const all = [...args, ...(user ? [] : ['-N']), ...(domain ? ['-W', domain] : []), '-t', '20', '--option=client min protocol=SMB2']
  return new Promise((done, fail) => {
    execFile('smbclient', all, { env, timeout: 90_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      const text = `${stdout}\n${stderr}`
      if ((error as { code?: string } | null)?.code === 'ENOENT') return fail(new PlaceError('The server has no smbclient program yet. Run "pico-bot update" on it, or: apt install smbclient'))
      // A wrong password makes it try again as nobody at all, which would only show up as "no access" later.
      const status = user && /Anonymous login successful/.test(text) ? 'NT_STATUS_LOGON_FAILURE' : /NT_STATUS_[A-Z_]+/.exec(text)?.[0]
      if (error || status) {
        const known = status && smbSays.find(([re]) => re.test(status))
        return fail(new PlaceError(known ? known[1] : (error as { killed?: boolean } | null)?.killed ? 'It took too long to answer.' : `The network drive refused${status ? ` (${status})` : ''}.`))
      }
      done(stdout)
    })
  })
}

const host = (address: string): string => {
  const name = address.trim().replace(/^(smb:)?[\\/]+/i, '').replace(/[\\/]+$/, '')
  if (!/^[a-z0-9][a-z0-9._-]{0,250}$/i.test(name)) wrong('Type the name or the IP address of the machine, like 192.168.1.20.')
  return name
}
const cleanFolder = (folder: string): string => {
  const parts = folder.split(/[\\/]+/).map((p) => p.trim()).filter(Boolean)
  if (parts.some((p) => p === '.' || p === '..' || badName.test(p))) wrong('That folder name has a character in it that can\'t be used.')
  return parts.join('/')
}
const shareOf = (place: Pick<Place, 'address' | 'share'>): string => {
  const share = place.share.trim()
  if (!share || share.includes('/') || badName.test(share)) wrong('Choose the shared folder.')
  return `//${host(place.address)}/${share}`
}

/** The lines of smbclient's `ls`: "  name     DA     0  Sat Dec 26 10:00:00 2026". */
function smbList(text: string): { name: string; dir: boolean; bytes: number }[] {
  return text.split('\n').flatMap((line) => {
    const m = /^ {2}(.+?)\s+([A-Z]*)\s+(\d+) {2}\w{3} \w{3}\s+\d+ [\d:]+ \d{4}\s*$/.exec(line)
    return m && m[1] !== '.' && m[1] !== '..' ? [{ name: m[1]!, dir: m[2]!.includes('D'), bytes: Number(m[3]) }] : []
  })
}

function smbDrive(place: Place): Drive {
  const share = shareOf(place)
  const folder = cleanFolder(place.folder)
  const run = (commands: string) => smb([share, ...(folder ? ['-D', folder] : []), '-c', commands], place)
  async function make() {
    let at = ''
    for (const part of folder ? folder.split('/') : []) {
      at = at ? `${at}/${part}` : part
      // Already there is fine; whether it can be used shows when something is put in it.
      await smb([share, '-c', `mkdir "${at}"`], place).catch((error: Error) => {
        if (/user name|Nothing answers|no shared folder|smbclient|too long/.test(error.message)) throw error
      })
    }
  }
  const withFile = async <T>(use: (file: string) => Promise<T>): Promise<T> => {
    const dir = mkdtempSync(join(tmpdir(), 'pico-copy-'))
    try {
      return await use(join(dir, 'backup.json'))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  return {
    list: async () => smbList(await run('ls').catch((error: Error) => (/folder is not there/.test(error.message) ? '' : Promise.reject(error)))).filter((f) => !f.dir && backupName.test(f.name)).map(({ name, bytes }) => ({ name, bytes })),
    put: (name, text) => withFile(async (file) => {
      writeFileSync(file, text, { mode: 0o600 })
      await make()
      await run(`put "${file}" "${name}.part"`)
      await run(`del "${name}"`).catch(() => {})
      await run(`rename "${name}.part" "${name}"`)
    }),
    get: (name) => withFile(async (file) => {
      await run(`get "${name}" "${file}"`)
      return readFileSync(file, 'utf8')
    }),
    remove: async (name) => void (await run(`del "${name}"`)),
  }
}

// --- a cloud folder -------------------------------------------------------------------------------------

const unxml = (t: string) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&#(x?)([0-9a-f]+);/gi, (_, x: string, n: string) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&amp;/g, '&')

/** What a WebDAV server says is in a folder, itself left out. The tags carry whatever prefix it likes (d:, D:, none). */
export function davList(xml: string, self: string): { name: string; dir: boolean; bytes: number }[] {
  const path = (href: string) => {
    const p = unxml(href.trim()).replace(/^https?:\/\/[^/]+/i, '').replace(/\/+$/, '')
    try {
      return decodeURIComponent(p)
    } catch {
      return p
    }
  }
  const tag = (block: string, name: string) => new RegExp(`<(?:[\\w-]+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${name}>`, 'i').exec(block)?.[1] ?? ''
  const me = path(self)
  return [...xml.matchAll(/<(?:[\w-]+:)?response\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?response>/gi)].flatMap((m) => {
    const at = path(tag(m[1]!, 'href'))
    if (!at || at === me) return []
    return [{ name: at.split('/').pop()!, dir: /<(?:[\w-]+:)?collection\b/i.test(tag(m[1]!, 'resourcetype')), bytes: Number(tag(m[1]!, 'getcontentlength')) || 0 }]
  })
}

function davDrive(place: Place) {
  let base: URL
  try {
    base = new URL(place.address)
    if (!/^https?:$/.test(base.protocol)) throw new Error('scheme')
  } catch {
    return wrong('Type the web address of the cloud folder, starting with https://.')
  }
  const folder = cleanFolder(place.folder)
  const top = `${base.origin}${base.pathname.replace(/\/+$/, '')}`
  const url = (path: string) => `${top}/${path.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`
  async function ask(method: string, to: string, init: { body?: string; headers?: Record<string, string>; ok?: number[] } = {}): Promise<Response> {
    let res: Response
    try {
      res = await fetch(to, {
        method, body: init.body, redirect: 'manual', signal: AbortSignal.timeout(60_000),
        headers: { ...(place.user ? { authorization: `Basic ${Buffer.from(`${place.user}:${place.password}`).toString('base64')}` } : {}), ...init.headers },
      })
    } catch (error) {
      const why = String(((error as Error).cause as { code?: string } | undefined)?.code ?? (error as Error).name)
      return wrong(/CERT|SELF_SIGNED|SSL|ALTNAME/.test(why) ? 'Its https certificate is not one the server trusts. For a NAS at home, use its http address, or give it a real certificate.' : /Timeout/.test(why) ? 'It took too long to answer.' : 'Nothing answers at that address.')
    }
    if (res.ok || init.ok?.includes(res.status)) return res
    if (res.status >= 300 && res.status < 400) return wrong(`That address sends you on to ${res.headers.get('location')?.slice(0, 120) ?? 'another one'}. Use that one instead.`)
    return wrong(({
      401: 'It does not accept that user name and password. Many clouds want an app password here.',
      403: 'It lets you in, but not to write in that folder.',
      404: 'There is nothing at that address. Check it, and your user name.',
      405: 'There is no WebDAV at that address.',
      409: 'That folder is not there.',
      507: 'That cloud folder is full.',
    } as Record<number, string>)[res.status] ?? `The cloud answered with an error (${res.status}).`)
  }
  const look = async (path: string) => {
    const res = await ask('PROPFIND', `${url(path)}/`.replace(/\/+$/, '/'), { headers: { 'depth': '1', 'content-type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>', ok: path ? [404] : [] })
    if (res.status === 404) return []
    if (res.status !== 207) wrong('There is no WebDAV at that address.')
    return davList(await res.text(), url(path))
  }
  const at = (name: string) => url(folder ? `${folder}/${name}` : name)
  return {
    list: async () => (await look(folder)).filter((f) => !f.dir && backupName.test(f.name)).map(({ name, bytes }) => ({ name, bytes })),
    put: async (name: string, text: string) => {
      let made = ''
      for (const part of folder ? folder.split('/') : []) {
        made = made ? `${made}/${part}` : part
        await ask('MKCOL', url(made), { ok: [405, 301, 409] })
      }
      await ask('PUT', at(name), { body: text, headers: { 'content-type': 'application/json' } })
    },
    get: async (name: string) => (await ask('GET', at(name))).text(),
    remove: async (name: string) => void (await ask('DELETE', at(name), { ok: [404] })),
    folders: async (path: string) => (await look(path)).filter((f) => f.dir).map((f) => f.name),
  }
}

const driveFor = (place: Place): Drive => (place.kind === 'smb' ? smbDrive(place) : place.kind === 'webdav' ? davDrive(place) : folderDrive(place))

// --- what the portal asks ------------------------------------------------------------------------------

type State = Pick<CopiesState, 'lastAt' | 'lastName' | 'error' | 'failingSince'> & { triedAt: number; told: boolean }
const noState: State = { lastAt: null, lastName: '', error: '', failingSince: null, triedAt: 0, told: false }
const getPlace = () => kvGet<Place | null>(PLACE, null)
const getState = (): State => ({ ...noState, ...kvGet<Partial<State>>(STATE, {}) })
let busy: Promise<void> | null = null

const forPortal = ({ password, lock, ...rest }: Place): PublicPlace => ({ ...rest, passwordSet: Boolean(password), locked: Boolean(lock) })

export function copiesState(): CopiesState {
  const place = getPlace()
  const { lastAt, lastName, error, failingSince } = getState()
  return { place: place && forPortal(place), lastAt, lastName, error, failingSince, busy: Boolean(busy), note: place && sameDisk(place) ? 'That folder is on the server\'s own disk, so a copy there is lost together with the server.' : '' }
}

/** What went wrong, for the portal. */
function told(error: unknown): string {
  if (error instanceof PlaceError) return error.message
  console.error('[copies]', error)
  return 'That did not work. The server\'s log says more.'
}
const refuse = (error: unknown): never => {
  throw createError({ statusCode: 400, statusMessage: told(error) })
}

/** A place as typed in the portal; a password left empty is the one saved before, for the same machine and user. */
export function placeFrom(typed: Omit<Place, 'lock'> & { lock?: string }): Place {
  const old = getPlace()
  const sameOne = old && old.kind === typed.kind && old.address === typed.address && old.user === typed.user
  return { ...typed, password: typed.password || (sameOne ? old.password : ''), lock: typed.lock ?? old?.lock ?? '' }
}

/** Shared folders on a machine, or folders in a cloud, so nobody has to type one. */
export async function offers(place: Place, what: 'shares' | 'folders', inside = ''): Promise<string[]> {
  try {
    if (what === 'shares') {
      const text = await smb(['-g', '-L', `//${host(place.address)}`], place)
      return text.split('\n').flatMap((l) => (/^Disk\|/.test(l) ? [l.split('|')[1]!] : [])).filter((n) => n && !n.endsWith('$'))
    }
    const folder = cleanFolder(inside)
    const names = place.kind === 'smb'
      ? smbList(await smb([shareOf(place), ...(folder ? ['-D', folder] : []), '-c', 'ls'], place)).filter((f) => f.dir).map((f) => f.name)
      : place.kind === 'webdav' ? await (davDrive(place)).folders(folder) : connectedFolders()
    return names.filter((n) => !n.startsWith('.')).sort((a, b) => a.localeCompare(b)).slice(0, 200)
  } catch (error) {
    return refuse(error)
  }
}

/** Saves the place, once a copy has really arrived there. */
export async function usePlace(place: Place): Promise<CopiesState> {
  await busy
  const old = getPlace()
  kvSet(PLACE, { ...place, folder: place.folder ? await Promise.resolve().then(() => cleanFolder(place.folder)).catch(refuse) : '' })
  const newest = listBackups()[0]
  await copy(newest!.name)
  const state = getState()
  if (state.error) {
    kvSet(PLACE, old)
    kvSet(STATE, null)
    throw createError({ statusCode: 400, statusMessage: state.error })
  }
  return copiesState()
}

export function forgetPlace(): CopiesState {
  kvSet(PLACE, null)
  kvSet(STATE, null)
  return copiesState()
}

/** Copies one of the server's own backups there, checks that all of it arrived, and drops the oldest beyond the number to keep. */
function copy(name: string): Promise<void> {
  const place = getPlace()
  if (!place) return Promise.resolve()
  busy ??= (async () => {
    // (Not before `busy` is set: a place that fails at once would otherwise clear it too soon, and leave it set for ever.)
    await Promise.resolve()
    const state = getState()
    try {
      const drive = driveFor(place)
      const plain = readBackupFile(name)
      const text = place.lock ? lockBackup(plain, place.lock) : plain
      await drive.put(name, text)
      const there = await drive.list()
      if (there.find((f) => f.name === name)?.bytes !== Buffer.byteLength(text)) wrong('The copy did not arrive whole.')
      kvSet(STATE, { ...noState, lastAt: new Date().toISOString(), lastName: name, triedAt: Date.now() } satisfies State)
      const old = there.map((f) => f.name).sort().reverse().slice(getSettings().system.keepBackups)
      for (const gone of old) await drive.remove(gone).catch((error) => console.error('[copies]', error))
    } catch (error) {
      const failingSince = state.failingSince ?? new Date().toISOString()
      // A NAS that is off for the night is no news; one that has not been there for two days is.
      const tell = !state.told && Date.now() - Date.parse(failingSince) > 2 * 86400_000
      const text = told(error)
      kvSet(STATE, { ...state, error: text, failingSince, triedAt: Date.now(), told: state.told || tell } satisfies State)
      if (tell) report('warn', `Backups have not been copied for two days: ${text}`, null, null, 'server')
    } finally {
      busy = null
    }
  })()
  return busy
}

/** Copies the newest backup now, whether or not it is there already. */
export async function copyNow(): Promise<CopiesState> {
  const newest = listBackups()[0]
  if (newest) await copy(newest.name)
  return copiesState()
}

/** Called every few minutes: a new day's backup goes on its way, and one that failed is tried again every hour. */
export function tickCopies(): void {
  if (busy || !getPlace()) return
  const newest = listBackups()[0]
  const state = getState()
  if (!newest || (newest.name === state.lastName && !state.error) || (state.error && Date.now() - state.triedAt < RETRY_MS)) return
  void copy(newest.name)
}

export async function listCopies(): Promise<CopyFile[]> {
  const place = getPlace()
  if (!place) return []
  try {
    return (await driveFor(place).list()).sort((a, b) => b.name.localeCompare(a.name))
  } catch (error) {
    return refuse(error)
  }
}

/** One of the copies, opened with the password it was locked with when that is still the one set here. */
export async function readCopy(name: string): Promise<{ data: unknown; lock: string }> {
  const place = getPlace()
  if (!place || !backupName.test(name)) throw createError({ statusCode: 404, statusMessage: 'There is no such backup.' })
  try {
    return { data: JSON.parse(await driveFor(place).get(name)), lock: place.lock }
  } catch (error) {
    if (error instanceof SyntaxError) throw createError({ statusCode: 400, statusMessage: 'That copy is damaged.' })
    return refuse(error)
  }
}
