import { freshData, secretOf, statusOf } from './setup'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Place } from '../../shared/backup'
import { backupParts, cloudAddress } from '../../shared/backup'
import { kvGet, kvSet } from '../../server/utils/db'
import { lockBackup, lookInBackup, makeBackup, openBackup, restoreBackup, tickAutoBackup } from '../../server/utils/backup'
import { copiesState, copyNow, davList, forgetPlace, listCopies, offers, placeFrom, readCopy, usePlace } from '../../server/utils/copies'
import { addListItems, addReminder, listItems, pendingReminders } from '../../server/utils/reminders'
import { announce, listRobots, pair } from '../../server/utils/robots'
import { baseSettings, settingsFor, updateSection } from '../../server/utils/settings'

const add = (id: string, name: string, n: number) => pair(id, announce({ id, secret: secretOf(n) }, undefined).code!, name)
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T
const place = (p: Partial<Place>): Place => ({ kind: 'folder', address: '', share: '', folder: '', user: '', password: '', lock: '', ...p })
/** The reason a promise was refused with. */
const why = (p: Promise<unknown>) => p.then(() => 'it worked', (e: Error) => e.message)

beforeEach(() => {
  freshData()
  add('pb-a', 'Pico', 1)
})

describe('putting back one part of a backup', () => {
  it('says what is in it, and touches only what was chosen', () => {
    updateSection('face', { theme: 'anime' }, 'pb-a')
    updateSection('weather', { units: 'imperial' })
    addListItems('shopping', ['milk'])
    const backup = json(makeBackup('1.2.3'))
    const look = lookInBackup(backup)
    expect(look.version).toBe('1.2.3')
    expect(Object.fromEntries(look.parts.map((p) => [p.key, p.count]))).toMatchObject({ robots: 1, lists: 1, reminders: 0 })
    updateSection('face', { theme: 'pixel' }, 'pb-a')
    updateSection('weather', { units: 'metric' })
    addListItems('shopping', ['bread'])
    restoreBackup(backup, ['lists'])
    expect(listItems('shopping').map((i) => i.text)).toEqual(['milk'])
    expect(settingsFor('pb-a').face.theme).toBe('pixel')
    restoreBackup(backup, ['settings'])
    expect(settingsFor('pb-a').face.theme).toBe('anime')
    expect(baseSettings().weather.units).toBe('imperial')
  })

  it('keeps what belongs together: list names with the lists, habits with the reminders, rooms with the robots', () => {
    kvSet('lists', [{ key: 'books', name: 'Books' }])
    kvSet('habits', [{ id: 'h1', text: 'stretch' }])
    kvSet('room:pb-a', 'kitchen')
    kvSet('looks', [{ id: '0000000a', name: 'Work' }])
    const backup = json(makeBackup('x'))
    expect(Object.fromEntries(lookInBackup(backup).parts.map((p) => [p.key, p.count]))).toMatchObject({ reminders: 1 })
    for (const key of ['lists', 'habits', 'room:pb-a', 'looks']) kvSet(key, null)
    const there = () => ['lists', 'habits', 'room:pb-a', 'looks'].filter((key) => kvGet(key, null) !== null)
    restoreBackup(backup, ['lists'])
    expect(there()).toEqual(['lists'])
    restoreBackup(backup, ['reminders'])
    restoreBackup(backup, ['robots'])
    expect(there()).toEqual(['lists', 'habits', 'room:pb-a'])
    kvSet('habits', [])
    restoreBackup(backup, ['rest'])
    expect(there()).toHaveLength(4)
    expect(kvGet('habits', null)).toEqual([])
  })

  it('works when the robots in it are not here', () => {
    add('pb-gone', 'Old', 2)
    updateSection('voice', { speed: 1.4 }, 'pb-gone')
    addReminder({ robotId: 'pb-gone', kind: 'reminder', text: 'water the plants', dueAt: new Date(Date.now() + 3600_000) })
    const backup = json(makeBackup('x'))
    freshData()
    add('pb-new', 'New', 3)
    updateSection('voice', { speed: 0.8 }, 'pb-new')
    restoreBackup(backup, ['reminders', 'settings'])
    expect(listRobots('paired').map((r) => r.id)).toEqual(['pb-new'])
    // A reminder for a robot that isn't here is for everybody.
    expect(pendingReminders()[0]).toMatchObject({ text: 'water the plants', robotId: null })
    updateSection('voice', { speed: 0.9 }, 'pb-new')
    // The robots alone: they bring their own settings along.
    restoreBackup(backup, ['robots'])
    expect(listRobots('paired').map((r) => r.id).sort()).toEqual(['pb-a', 'pb-gone'])
    expect(settingsFor('pb-gone').voice.speed).toBe(1.4)
  })

  it('still puts everything back when no parts are named', () => {
    addListItems('todo', ['x'])
    const backup = json(makeBackup('x'))
    freshData()
    restoreBackup(backup)
    expect(listRobots('paired')).toHaveLength(1)
    expect(listItems('todo')).toHaveLength(1)
    expect(new Set(backupParts.map((p) => p.key)).size).toBe(8)
  })

  it('opens a locked one only with its password', () => {
    const locked = lockBackup(JSON.stringify(makeBackup('x')), 'open sesame')
    expect(locked).not.toContain('pb-a')
    expect(lookInBackup(openBackup(JSON.parse(locked), 'open sesame')).parts).toHaveLength(8)
    expect(statusOf(() => openBackup(JSON.parse(locked)))).toBe(423)
    expect(statusOf(() => openBackup(JSON.parse(locked), 'wrong'))).toBe(423)
  })
})

/** What every kind of place has to do. */
async function doesItAll(where: Place, there: () => string[]) {
  tickAutoBackup(true)
  const state = await usePlace(where)
  expect(state.error).toBe('')
  expect(state.place).toMatchObject({ kind: where.kind, passwordSet: Boolean(where.password), locked: true })
  expect(JSON.stringify(state)).not.toMatch(/hunter2|sesame/)
  const [copy] = await listCopies()
  expect(there()).toEqual([copy!.name])
  const { data, lock } = await readCopy(copy!.name)
  expect(lookInBackup(openBackup(data, lock)).parts.find((p) => p.key === 'robots')!.count).toBe(1)
  // It goes over the old one of the same day without a fuss.
  expect((await copyNow()).error).toBe('')
  expect(there()).toEqual([copy!.name])
  // The place and its password are not in the backups.
  expect(JSON.stringify(makeBackup('x'))).not.toMatch(/hunter2|portal-copies/)
}

describe('copies in a folder on the server', () => {
  let root = ''
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'pico-mnt-'))
    process.env.PICO_BOT_COPY_ROOTS = root
    mkdirSync(join(root, 'nas'))
  })
  afterAll(() => {
    delete process.env.PICO_BOT_COPY_ROOTS
    rmSync(root, { recursive: true, force: true })
  })

  it('puts them there, reads them back, and warns when it is the same disk', async () => {
    await doesItAll(place({ address: join(root, 'nas'), folder: 'pico/backups', lock: 'sesame' }), () => readdirSync(join(root, 'nas/pico/backups')))
    expect(copiesState().note).toMatch(/own disk/)
  })

  it('keeps as many as were asked for, and nothing that isn\'t its own', async () => {
    const dir = join(root, 'nas/keep')
    mkdirSync(dir)
    for (const d of ['01', '02', '03']) writeFileSync(join(dir, `pico-bot-2020-01-${d}.json`), 'x')
    writeFileSync(join(dir, 'holiday.jpg'), 'x')
    updateSection('system', { keepBackups: 2 })
    tickAutoBackup(true)
    await usePlace(place({ address: dir }))
    expect(readdirSync(dir).sort().slice(0, 2)).toEqual(['holiday.jpg', 'pico-bot-2020-01-03.json'])
    expect(readdirSync(dir)).toHaveLength(3)
  })

  it('refuses places outside the drives, and keeps the old place when a new one doesn\'t work', async () => {
    tickAutoBackup(true)
    await usePlace(place({ address: join(root, 'nas') }))
    expect(await why(usePlace(place({ address: '/etc' })))).toMatch(/Only folders under/)
    expect(await why(usePlace(place({ address: join(root, 'nas'), folder: '../../etc' })))).toMatch(/can't be used/)
    expect(await why(usePlace(place({ address: join(root, 'nowhere') })))).toMatch(/There is no folder/)
    expect(copiesState().place!.address).toBe(join(root, 'nas'))
    expect(forgetPlace().place).toBeNull()
  })

  it('says why when a copy fails later on', async () => {
    tickAutoBackup(true)
    mkdirSync(join(root, 'usb'))
    await usePlace(place({ address: join(root, 'usb') }))
    rmSync(join(root, 'usb'), { recursive: true })
    const state = await copyNow()
    expect(state.error).toMatch(/There is no folder/)
    expect(state.failingSince).toBeTruthy()
    expect(state.place).not.toBeNull()
  })
})

describe('copies in a cloud folder', () => {
  const files = new Map<string, string>()
  const dirs = new Set(['/dav'])
  let server: Server
  let address = ''
  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (d) => (body += d))
      req.on('end', () => {
        const path = decodeURIComponent(req.url!).replace(/\/+$/, '')
        const end = (status: number, text = '') => { res.statusCode = status; res.end(text) }
        if (req.headers.authorization !== `Basic ${Buffer.from('sam:hunter2').toString('base64')}`) return end(401)
        if (!path.startsWith('/dav')) return end(path === '/old' ? 302 : 405)
        const parent = path.split('/').slice(0, -1).join('/')
        if (req.method === 'MKCOL') return dirs.has(path) ? end(405) : dirs.has(parent) ? (dirs.add(path), end(201)) : end(409)
        if (req.method === 'PUT') return dirs.has(parent) ? (files.set(path, body), end(201)) : end(409)
        if (req.method === 'GET') return files.has(path) ? end(200, files.get(path)) : end(404)
        if (req.method === 'DELETE') return end(files.delete(path) ? 204 : 404)
        if (req.method === 'PROPFIND') {
          if (!dirs.has(path)) return end(404)
          const inside = (p: string) => p === path || p.split('/').slice(0, -1).join('/') === path
          const one = (p: string, dir: boolean) => `<D:response><D:href>${encodeURI(p)}${dir ? '/' : ''}</D:href><D:propstat><D:prop><D:resourcetype>${dir ? '<D:collection/>' : ''}</D:resourcetype>${dir ? '' : `<D:getcontentlength>${Buffer.byteLength(files.get(p)!)}</D:getcontentlength>`}</D:prop></D:propstat></D:response>`
          return end(207, `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">${[...dirs].filter(inside).map((d) => one(d, true)).join('')}${[...files.keys()].filter(inside).map((f) => one(f, false)).join('')}</D:multistatus>`)
        }
        end(405)
      })
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => void server.close())

  it('makes the folder, puts them there and reads them back', async () => {
    const mine = place({ kind: 'webdav', address: `${address}/dav/`, folder: 'My robots/pico', user: 'sam', password: 'hunter2', lock: 'sesame' })
    await doesItAll(mine, () => [...files.keys()].map((f) => f.replace('/dav/My robots/pico/', '')))
    expect(await offers(mine, 'folders')).toEqual(['My robots'])
    expect(await offers(mine, 'folders', 'My robots')).toEqual(['pico'])
    // The password doesn't have to be typed again for the same cloud, and goes nowhere else.
    expect(placeFrom({ ...mine, password: '' }).password).toBe('hunter2')
    expect(placeFrom({ ...mine, address: 'https://evil.example', password: '' }).password).toBe('')
    expect(placeFrom({ ...mine, lock: undefined }).lock).toBe('sesame')
  })

  it('says what is wrong in plain words', async () => {
    tickAutoBackup(true)
    const at = (path: string, password = 'hunter2') => why(usePlace(place({ kind: 'webdav', address: address + path, user: 'sam', password })))
    expect(await at('/dav', 'nope')).toMatch(/does not accept/)
    expect(await at('/elsewhere')).toMatch(/no WebDAV/)
    expect(await at('/dav/not here')).toMatch(/not there|nothing at/)
    expect(await why(usePlace(place({ kind: 'webdav', address: 'nas' })))).toMatch(/https:\/\//)
    expect(await why(usePlace(place({ kind: 'webdav', address: 'http://127.0.0.1:9' })))).toMatch(/Nothing answers/)
  })

  it('reads the lists of different servers', () => {
    expect(davList('<multistatus xmlns="DAV:"><response><href>/a/</href></response><response><href>http://x/a/b%20c&amp;d/</href><propstat><prop><resourcetype><collection/></resourcetype></prop></propstat></response></multistatus>', 'https://x/a')).toEqual([{ name: 'b c&d', dir: true, bytes: 0 }])
  })

  it('fills in the address of a known cloud', () => {
    expect(cloudAddress('nextcloud', 'cloud.example.com/', 'sam smith')).toBe('https://cloud.example.com/remote.php/dav/files/sam%20smith')
    expect(cloudAddress('nextcloud', 'cloud.example.com', '')).toBe('')
    expect(cloudAddress('koofr', '', 'x')).toBe('https://app.koofr.net/dav/Koofr')
    expect(cloudAddress('other', 'http://nas:5005/home', '')).toBe('http://nas:5005/home')
  })
})

// With a real Samba server, where one is installed (apt install samba smbclient) and port 445 is free to use.
const samba = spawnSync('smbd', ['-V']).status === 0 && spawnSync('smbclient', ['-V']).status === 0 && userInfo().uid === 0
describe.runIf(samba)('copies on a network drive', () => {
  let dir = ''
  let smbd: ReturnType<typeof spawn>
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pico-smb-'))
    chmodSync(dir, 0o755)
    for (const d of ['share', 'share/Backups', 'locked', 'state']) mkdirSync(join(dir, d))
    chmodSync(join(dir, 'share'), 0o777)
    writeFileSync(join(dir, 'smb.conf'), ['[global]', 'server role = standalone server', 'map to guest = never', 'log level = 0', 'disable spoolss = yes', 'bind interfaces only = yes', 'interfaces = 127.0.0.1/8',
      ...['private dir', 'lock directory', 'state directory', 'cache directory', 'pid directory', 'ncalrpc dir'].map((k) => `${k} = ${dir}/state`), `log file = ${dir}/log`,
      '[Family files]', `path = ${dir}/share`, 'read only = no', '[Read only]', `path = ${dir}/locked`, 'read only = yes'].join('\n'))
    spawnSync('smbpasswd', ['-c', join(dir, 'smb.conf'), '-s', '-a', 'root'], { input: 'hunter2\nhunter2\n' })
    // (In a group of its own: smbd stops its whole group when it stops, and that would be the tests as well.)
    smbd = spawn('smbd', ['-s', join(dir, 'smb.conf'), '-F', '--no-process-group'], { stdio: 'ignore', detached: true })
    for (let i = 0; i < 50; i++) {
      if (!/Nothing answers/.test(await why(offers(place({ kind: 'smb', address: '127.0.0.1', user: 'root', password: 'hunter2' }), 'shares')))) break
      await new Promise((r) => setTimeout(r, 200))
    }
  }, 30_000)
  afterAll(() => {
    smbd?.kill()
    // Its helpers stay behind otherwise.
    spawnSync('pkill', ['-f', `configfile=${dir}/smb.conf`])
    rmSync(dir, { recursive: true, force: true })
  })
  const drive = (p: Partial<Place> = {}) => place({ kind: 'smb', address: '\\\\127.0.0.1', share: 'Family files', user: 'root', password: 'hunter2', ...p })

  it('finds the shared folders, puts copies there and reads them back', async () => {
    expect(await offers(drive(), 'shares')).toEqual(['Family files', 'Read only'])
    expect(await offers(drive(), 'folders')).toEqual(['Backups'])
    await doesItAll(drive({ folder: 'Backups/Pico bot', lock: 'sesame' }), () => readdirSync(join(dir, 'share/Backups/Pico bot')))
    const [name] = readdirSync(join(dir, 'share/Backups/Pico bot'))
    expect(readFileSync(join(dir, 'share/Backups/Pico bot', name!), 'utf8')).toContain('"locked":1')
  }, 30_000)

  it('says what is wrong in plain words, and runs nothing a name asks for', async () => {
    tickAutoBackup(true)
    expect(await why(usePlace(drive({ password: 'no' })))).toMatch(/does not accept/)
    expect(await why(usePlace(drive({ share: 'Photos' })))).toMatch(/no shared folder/)
    expect(await why(usePlace(drive({ share: 'Read only' })))).toMatch(/not to write/)
    for (const folder of [`x"; !touch ${dir}/hacked; "`, '!id', 'a;b']) expect(await why(usePlace(drive({ folder })))).toMatch(/can't be used/)
    expect(await why(offers(drive({ address: '-x' }), 'shares'))).toMatch(/name or the IP/)
    expect(existsSync(join(dir, 'hacked'))).toBe(false)
  }, 30_000)
})
