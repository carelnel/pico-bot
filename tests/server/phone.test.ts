// Notifications on a phone: the encryption against the example in the RFC, who gets what and when,
// and the buttons.
import { freshData, secretOf } from './setup'
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeBackup, restoreBackup } from '../../server/utils/backup'
import { useDb } from '../../server/utils/db'
import { alert } from '../../server/utils/notify'
import { addDevice, phoneInfo, removeDevice, sendToPhones, setNtfy, tellPhone, useTicket } from '../../server/utils/phone'
import { addReminder } from '../../server/utils/reminders'
import { announce, pair, touchRobot } from '../../server/utils/robots'
import { fire } from '../../server/utils/scheduler'
import { updateSection } from '../../server/utils/settings'
import { encryptPush, knownPushService, makePushKeys, vapidHeader } from '../../server/utils/webpush'

;(globalThis as Record<string, unknown>).useStorage = () => ({ getKeys: async () => [], getItem: async () => null })

const settle = () => new Promise((r) => setTimeout(r, 30))
let sent: { url: string; init: RequestInit }[] = []
let answer = 201
const messages = () => sent.filter((s) => s.url === 'https://ntfy.sh').map((s) => JSON.parse(String(s.init.body)) as { topic: string; title: string; message: string; click?: string; actions?: { url: string; label: string }[] })

/** A browser: it can read what is sent to it. */
function browser(endpoint = 'https://fcm.googleapis.com/fcm/send/one') {
  const ec = createECDH('prime256v1')
  ec.generateKeys()
  const auth = randomBytes(16)
  return {
    target: { endpoint, keys: { p256dh: ec.getPublicKey('base64url'), auth: auth.toString('base64url') } },
    read(body: Uint8Array) {
      const b = Buffer.from(body)
      const salt = b.subarray(0, 16)
      const theirs = b.subarray(21, 21 + b[20]!)
      const text = b.subarray(21 + b[20]!)
      const ikm = Buffer.from(hkdfSync('sha256', ec.computeSecret(theirs), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ec.getPublicKey(), theirs]), 32))
      const d = createDecipheriv('aes-128-gcm', Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16)), Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12)))
      d.setAuthTag(text.subarray(-16))
      const plain = Buffer.concat([d.update(text.subarray(0, -16)), d.final()])
      return JSON.parse(plain.subarray(0, -1).toString()) as { title: string; body: string; actions: { title: string; url: string }[] }
    },
  }
}
function robot(id: string, n: number, state: Record<string, unknown> = {}) {
  pair(id, announce({ id, secret: secretOf(n), firmware: 'sim', capabilities: { audio: 'i2s', presence: true } } as never, undefined).code!)
  touchRobot(id, { mode: 'idle', ...state } as never, undefined)
}

beforeEach(() => {
  freshData()
  sent = []
  answer = 201
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    sent.push({ url: String(url), init })
    return /ntfy|push|fcm/.test(String(url)) ? new Response('', { status: answer }) : new Response('', { status: 503 })
  }))
})
afterEach(() => void vi.unstubAllGlobals())

describe('the encryption', () => {
  it('gives the very bytes of the example in RFC 8291', () => {
    const body = encryptPush('When I grow up, I want to be a watermelon', {
      p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
      auth: 'BTBZMqHH6r4Tts7J_aSIgg',
    }, { salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url') })
    expect(body.toString('base64url')).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  })
  it('signs for the service it goes to, without a word about whose server it is', () => {
    const keys = makePushKeys()
    const [, token, k] = /^vapid t=(\S+), k=(\S+)$/.exec(vapidHeader('https://web.push.apple.com/abc', keys, 1_800_000_000_000))!
    expect(k).toBe(keys.publicKey)
    const [head, body, signature] = token!.split('.')
    const claims = JSON.parse(Buffer.from(body!, 'base64url').toString())
    expect(claims.aud).toBe('https://web.push.apple.com')
    expect(claims.exp - 1_800_000_000).toBeLessThanOrEqual(86400)
    expect(Object.keys(claims).sort()).toEqual(['aud', 'exp', 'sub'])
    const point = Buffer.from(keys.publicKey, 'base64url')
    const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
    expect(verify('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature!, 'base64url'))).toBe(true)
  })
  it('only ever sends to the browser makers\' own services', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) expect(knownPushService(ok), ok).toBe(true)
    for (const no of ['http://fcm.googleapis.com/x', 'https://192.168.1.1/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evil.example/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'nonsense']) expect(knownPushService(no), no).toBe(false)
    expect(() => addDevice(browser('https://192.168.1.1/x').target, 'x')).toThrow()
  })
})

describe('who is told', () => {
  beforeEach(() => setNtfy({ on: true, address: 'http://192.168.1.50:8095/' }))

  it('one message for one event, however many robots say it', async () => {
    robot('pb-one', 1)
    robot('pb-two', 2)
    await fire(addReminder({ text: 'call the plumber', dueAt: new Date() }))
    await settle()
    expect(messages()).toHaveLength(1)
    expect(messages()[0]).toMatchObject({ title: 'Reminder', message: 'Call the plumber', click: 'http://192.168.1.50:8095/today' })
    expect(messages()[0]!.actions![0]!.url).toMatch(/^http:\/\/192\.168\.1\.50:8095\/api\/phone\/do\/[\w-]{24}$/)
  })
  it('without any robot too', async () => {
    await fire(addReminder({ text: 'water the plants', dueAt: new Date() }))
    await settle()
    expect(messages().map((m) => m.message)).toEqual(['Water the plants'])
  })
  it('nothing while a sensor sees someone, unless it is set to always', async () => {
    robot('pb-one', 1, { present: true })
    expect(phoneInfo().home).toBe(true)
    expect(tellPhone({ kind: 'reminder', key: 'a', title: 'a', body: 'a' })).toBe(false)
    updateSection('phone', { when: 'always' })
    expect(tellPhone({ kind: 'reminder', key: 'a', title: 'a', body: 'a' })).toBe(true)
    updateSection('phone', { when: 'out' })
    touchRobot('pb-one', { mode: 'idle', present: false } as never, undefined)
    expect(tellPhone({ kind: 'reminder', key: 'b', title: 'b', body: 'b' })).toBe(true)
  })
  it('only the kinds that were chosen, and nothing marked as not for the phone', async () => {
    robot('pb-one', 1)
    await alert({ kind: 'chatter', text: 'I wonder what clouds taste like.' })
    await alert({ kind: 'timer', text: 'Your timer is done.' })
    await alert({ kind: 'reminder', text: 'You missed two things.', phone: false })
    await settle()
    expect(messages()).toEqual([])
    await alert({ kind: 'message', text: 'The washing machine is done.' })
    await settle()
    expect(messages().map((m) => [m.title, m.message])).toEqual([['Message', 'The washing machine is done.']])
  })
})

describe('the ways there', () => {
  it('a browser can read it, and is forgotten once it says it is gone', async () => {
    const b = browser()
    addDevice(b.target, 'Phone')
    // Switching it on again on the same browser doesn't make two of it.
    addDevice(b.target, 'Phone')
    expect(phoneInfo().devices).toHaveLength(1)
    expect(await sendToPhones({ kind: 'reminder', key: 'k', title: 'Reminder', body: 'Tea — ☕', actions: [{ title: 'Later', url: '/api/reminders/1/snooze' }] })).toEqual(['ok'])
    const note = b.read(sent[0]!.init.body as Uint8Array)
    expect(note).toMatchObject({ title: 'Reminder', body: 'Tea — ☕' })
    expect(useTicket(note.actions[0]!.url.split('/').pop()!)).toBe('/api/reminders/1/snooze')
    answer = 410
    expect(await sendToPhones({ kind: 'reminder', key: 'k', title: 'x', body: 'y' })).toEqual(['gone'])
    expect(phoneInfo().devices).toEqual([])
    expect(removeDevice('nobody')).toBe(false)
  })
  it('says what went wrong with ntfy, and keeps a token to the server it was for', async () => {
    setNtfy({ on: true, server: 'https://ntfy.example/', token: 'tk_secret' })
    const topic = phoneInfo().ntfy.topic
    expect(topic.length).toBeGreaterThan(20)
    expect(JSON.stringify(phoneInfo())).not.toContain('tk_secret')
    answer = 403
    expect(await sendToPhones({ kind: 'message', key: 'k', title: 'x', body: 'y' })).toEqual(['the ntfy server wants an access token'])
    expect(phoneInfo().ntfy.problem).toContain('token')
    setNtfy({ server: 'https://ntfy.sh' })
    expect(phoneInfo().ntfy).toMatchObject({ hasToken: false, topic, problem: null })
    setNtfy({ newTopic: true })
    expect(phoneInfo().ntfy.topic).not.toBe(topic)
    expect(() => setNtfy({ server: 'file:///etc/passwd' })).toThrow()
  })
  it('a button works once, and only for this server\'s own things', async () => {
    setNtfy({ on: true, address: 'http://home.example' })
    await sendToPhones({ kind: 'reminder', key: 'k', title: 'x', body: 'y', actions: [{ title: 'a', url: 'https://evil.example/x' }, { title: 'b', url: '/api/auth/password' }, { title: 'c', url: '/api/memories/12/seen' }] })
    const { actions } = messages()[0]!
    expect(actions!.map((a) => a.label)).toEqual(['c'])
    const ticket = actions![0]!.url.split('/').pop()!
    expect(useTicket(ticket)).toBe('/api/memories/12/seen')
    expect(useTicket(ticket)).toBeNull()
    expect(useTicket('constructor')).toBeNull()
  })
})

it('phones stay out of a backup, and are not lost by putting one back', () => {
  setNtfy({ on: true })
  addDevice(browser().target, 'Phone')
  const backup = makeBackup('test')
  expect(JSON.stringify(backup)).not.toMatch(/phone-|fcm\.googleapis/)
  restoreBackup(backup)
  expect(phoneInfo().devices).toHaveLength(1)
  expect(useDb().prepare('SELECT COUNT(*) AS n FROM kv WHERE key LIKE \'phone-%\'').get()).toMatchObject({ n: 3 })
})
