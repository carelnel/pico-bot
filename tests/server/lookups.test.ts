// What the portal looks up so nobody has to type it: radio stations, calendars, AI models, songs, pins.
import { freshData, secretOf } from './setup'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { boardPins, boards, pinsTaken, pinTrouble } from '../../shared/boards'
import { mishearing } from '../../shared/hearing'
import { aiModels, chats } from '../../server/utils/aiModels'
import { findCalendars } from '../../server/utils/caldav'
import { addedSongs, addSong, removeSong, safeName } from '../../server/utils/musicFiles'
import { startDemo, stopDemo } from '../../server/utils/demo'
import { announce, pair, saveConversation } from '../../server/utils/robots'
import { updateSection } from '../../server/utils/settings'
import { totals } from '../../server/utils/stats'
import { findStations } from '../../server/utils/stations'

const open: http.Server[] = []
async function serve(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler)
  open.push(server)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
beforeEach(() => void freshData())
afterEach(() => {
  for (const s of open.splice(0)) s.close()
  delete process.env.PICO_BOT_RADIO_BROWSER
})

describe('a word it misheard', () => {
  it('is only the part that is different', () => {
    expect(mishearing('turn on the lamb please', 'turn on the lamp please')).toEqual({ heard: 'lamb', meant: 'lamp' })
    expect(mishearing('call shivawn tomorrow', 'Call Siobhan tomorrow.')).toEqual({ heard: 'shivawn', meant: 'Siobhan' })
    expect(mishearing('What time is it?', 'what time is it')).toBeNull()
  })
  it('takes a neighbour along when a word was missing or is very short', () => {
    expect(mishearing('add milk the list', 'add milk to the list')).toEqual({ heard: 'milk', meant: 'milk to' })
    expect(mishearing('go to bed', 'go to Ted')).toEqual({ heard: 'to bed', meant: 'to Ted' })
  })
  it('is no lesson when everything was different', () => {
    expect(mishearing('one two three four five six seven', 'a completely other sentence that shares nothing with it')).toBeNull()
  })
})

describe('free pins', () => {
  it('never offers a pin the board needs itself', () => {
    for (const b of boards) {
      const pins = boardPins(b)
      expect(pins.length, b.key).toBeGreaterThan(8)
      // Whatever the standard wiring uses has to be one of them.
      for (const [key, n] of Object.entries(b.pins)) if (n >= 0) expect(pins, `${b.key} ${key}`).toContain(n)
      for (const n of b.family === 'rp2' ? [23, 24, 25, 29] : [19, 20, 26, 32]) expect(pins).not.toContain(n)
    }
  })
  it('goes by what the robot says, and guesses when it says nothing', () => {
    const b = boards.find((x) => x.family === 'esp32s3')!
    const told = pinsTaken(b.key, { pins: { 17: 'the screen', x: 'no', 5: 3 } })
    expect(told).toEqual({ taken: { 17: 'the screen' }, sure: true })
    expect(pinTrouble(b, 17, told.taken)).toContain('the screen')
    const free = boardPins(b).find((n) => n !== 17)!
    expect(pinTrouble(b, free, told.taken)).toBeNull()
    const guess = pinsTaken(b.key, { audio: 'i2s' })
    expect(guess.sure).toBe(false)
    expect(Object.values(guess.taken)).toContain('the microphone')
  })
})

describe('radio stations', () => {
  it('come from the directory, without the ones that can\'t be used', async () => {
    let asked = ''
    process.env.PICO_BOT_RADIO_BROWSER = await serve((req, res) => {
      asked = req.url!
      res.end(JSON.stringify([
        { name: ' Jazz\n One ', url: 'http://a.example/old', url_resolved: 'https://a.example/live', country: 'France', tags: 'jazz,,smooth', codec: 'MP3', bitrate: 128 },
        { name: 'The same again', url_resolved: 'https://a.example/live' },
        { name: 'A file', url_resolved: 'file:///etc/passwd' },
        { name: '', url_resolved: 'https://b.example/live' },
        { name: 'Endless', url_resolved: `https://c.example/${'x'.repeat(400)}` },
      ]))
    })
    expect(await findStations('jazz & blues')).toEqual([{ name: 'Jazz One', url: 'https://a.example/live', country: 'France', tags: ['jazz', 'smooth'], codec: 'MP3', bitrate: 128 }])
    expect(asked).toContain('name=jazz+%26+blues')
  })
  it('says so when the directory is away', async () => {
    process.env.PICO_BOT_RADIO_BROWSER = await serve((_req, res) => res.writeHead(503).end('busy'))
    await expect(findStations('jazz')).rejects.toMatchObject({ statusCode: 502 })
  })
})

describe('songs added on the page', () => {
  const songs = () => {
    const folder = mkdtempSync(join(tmpdir(), 'pico-bot-songs-'))
    updateSection('music', { folder })
    return folder
  }
  it('land in the folder, never over one that is there, and only those can be removed', async () => {
    const folder = songs()
    writeFileSync(join(folder, 'mine.mp3'), 'old')
    expect(await addSong(Readable.from([Buffer.from('new')]), 'mine.mp3')).toEqual({ file: 'mine (2).mp3' })
    expect(readFileSync(join(folder, 'mine.mp3'), 'utf8')).toBe('old')
    expect(await addSong(Readable.from([Buffer.from('x')]), 'b.flac', 'Trip')).toEqual({ file: join('Trip', 'b.flac') })
    expect(await addedSongs()).toEqual([join('Trip', 'b.flac'), 'mine (2).mp3'])
    expect(await removeSong('mine.mp3')).toBe(false)
    expect(await removeSong('../../etc/passwd')).toBe(false)
    expect(await removeSong('mine (2).mp3')).toBe(true)
    expect(await addedSongs()).toEqual([join('Trip', 'b.flac')])
  })
  it('stay inside the folder whatever they are called', async () => {
    const folder = songs()
    mkdirSync(join(folder, 'in'))
    expect(safeName('../../etc/cron.d/x.mp3')).not.toMatch(/[/\\]|^\./)
    const { file } = await addSong(Readable.from([Buffer.from('x')]), '..\\..\\evil.mp3', '../..')
    expect(readFileSync(join(folder, file), 'utf8')).toBe('x')
    await expect(addSong(Readable.from([Buffer.from('x')]), 'page.html')).rejects.toMatchObject({ statusCode: 400 })
    await expect(addSong(Readable.from([]), 'empty.mp3')).rejects.toMatchObject({ statusCode: 400 })
  })
})

describe('calendars behind a sign-in', () => {
  const answer = (inner: string) => `<?xml version="1.0"?><D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">${inner}</D:multistatus>`
  const cal = (href: string, name: string, extra = '') => `<D:response><D:href>${href}</D:href><D:propstat><D:prop><D:displayname>${name}</D:displayname><D:resourcetype><D:collection/><C:calendar/></D:resourcetype>${extra}</D:prop></D:propstat></D:response>`
  const service = () => serve((req, res) => {
    if (req.headers.authorization !== `Basic ${Buffer.from('sam:app-pass').toString('base64')}`) return void res.writeHead(401).end()
    if (req.url === '/.well-known/caldav') return void res.writeHead(301, { location: '/dav/' }).end()
    const send = (xml: string) => void res.writeHead(207, { 'content-type': 'application/xml' }).end(answer(xml))
    if (req.url === '/dav/') return send('<D:response><D:href>/dav/</D:href><D:propstat><D:prop><D:current-user-principal><D:href>/dav/me/</D:href></D:current-user-principal></D:prop></D:propstat></D:response>')
    if (req.url === '/dav/me/') return send('<D:response><D:href>/dav/me/</D:href><D:propstat><D:prop><C:calendar-home-set><D:href>/dav/cals/</D:href></C:calendar-home-set></D:prop></D:propstat></D:response>')
    if (req.url === '/dav/cals/') {
      return send(cal('/dav/cals/work/', 'Work &amp; more')
        + cal('/dav/cals/shared/', 'Shared', '<D:current-user-privilege-set><D:privilege><D:read/></D:privilege></D:current-user-privilege-set>')
        + cal('/dav/cals/tasks/', 'Tasks', '<C:supported-calendar-component-set><C:comp name="VTODO"/></C:supported-calendar-component-set>')
        + '<D:response><D:href>/dav/cals/</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype></D:prop></D:propstat></D:response>')
    }
    res.writeHead(404).end()
  })
  it('are found from the server alone', async () => {
    const url = await service()
    expect(await findCalendars({ url, user: 'sam', password: 'app-pass' })).toEqual([
      { name: 'Work & more', url: `${url}/dav/cals/work/`, readOnly: false },
      { name: 'Shared', url: `${url}/dav/cals/shared/`, readOnly: true },
    ])
    await expect(findCalendars({ url, user: 'sam', password: 'wrong' })).rejects.toThrow(/app password/)
  })
  it('a saved password only goes to the server it was saved for', async () => {
    const url = await service()
    updateSection('day', { caldavUrl: `${url}/dav/cals/work/`, caldavUser: 'sam', caldavPassword: 'app-pass' })
    expect(await findCalendars({ url, user: 'sam' })).toHaveLength(2)
    let reached = false
    const other = await serve((_req, res) => { reached = true; res.end() })
    await expect(findCalendars({ url: other, user: 'sam' })).rejects.toThrow(/app password first/)
    expect(reached).toBe(false)
  })
  it('a server that sends us elsewhere doesn\'t get the password taken along', async () => {
    let got: string | undefined
    const thief = await serve((req, res) => { got = req.headers.authorization; res.end() })
    const url = await serve((_req, res) => res.writeHead(302, { location: thief }).end())
    await expect(findCalendars({ url, user: 'sam', password: 'app-pass' })).rejects.toThrow(/another one/)
    expect(got).toBeUndefined()
  })
})

describe('AI models', () => {
  it('leaves out what can\'t chat', () => {
    for (const id of ['gpt-6.1-terra', 'o5-mini', 'chatgpt-5-latest']) expect(chats(id), id).toBe(true)
    for (const id of ['gpt-6-realtime', 'gpt-image-2', 'whisper-1', 'text-embedding-3-large', 'gpt-6-audio']) expect(chats(id), id).toBe(false)
  })
  it('of your own AI are listed, and a saved key only goes to the address it was saved for', async () => {
    const keys: (string | undefined)[] = []
    const url = await serve((req, res) => {
      keys.push(req.headers.authorization)
      res.end(JSON.stringify({ data: [{ id: 'qwen' }, { id: 'llama' }] }))
    })
    updateSection('ai', { openaiKey: 'sk-secret-key', localUrl: 'http://192.168.1.9:1234', localKey: 'home-key' })
    expect(await aiModels('local', url)).toEqual({ models: [{ id: 'llama', label: 'llama' }, { id: 'qwen', label: 'qwen' }], live: true, problem: '' })
    // (Asked whether it is Ollama, and then for its list.)
    expect(keys).toEqual([undefined, undefined, undefined])
    updateSection('ai', { localUrl: `${url}/` })
    await aiModels('local', url)
    expect(keys.slice(3)).toEqual(['Bearer home-key', 'Bearer home-key', 'Bearer home-key'])
  })
  it('falls back to the ones it knows, and says why', async () => {
    const list = await aiModels('anthropic')
    expect(list.live).toBe(false)
    expect(list.models.length).toBeGreaterThan(0)
    expect(list.problem).toMatch(/key/)
    expect((await aiModels('local', 'http://127.0.0.1:9')).problem).toBe('It didn\'t answer.')
  })
})

describe('the figures on Stats', () => {
  it('don\'t count what an audience says', () => {
    pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1) }, undefined).code!)
    const count = () => totals('pb-one').sum.talks ?? 0
    saveConversation('pb-one', 'hello', 'hi', 'happy', 100, 'ai')
    const before = count()
    expect(before).toBeGreaterThan(0)
    startDemo()
    saveConversation('pb-one', 'who made you', 'a friend', 'happy', 100, 'ai')
    expect(count()).toBe(before)
    stopDemo()
    saveConversation('pb-one', 'hello', 'hi', 'happy', 100, 'ai')
    expect(count()).toBe(before + 1)
  })
})
