import { unzipSync, strFromU8 } from 'fflate'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { robot, startServer } from './server'
import type { TestServer } from './server'

describe('the portal\'s everyday API', () => {
  let s: TestServer
  beforeAll(async () => {
    s = await startServer()
    await s.api('/api/settings/clock', { method: 'PUT', body: { timeZone: 'Africa/Johannesburg' } })
  })
  afterAll(() => s.stop())

  it('answers every page\'s first request on an empty server', async () => {
    for (const path of ['/api/health', '/api/settings', '/api/robots', '/api/discovery', '/api/today', '/api/habits', '/api/stats', '/api/stats/charts?days=30', '/api/stats/export', '/api/diagnostics', '/api/diagnostics/unseen', '/api/diagnostics/bundle', '/api/updates', '/api/checkup', '/api/personalities', '/api/calendar', '/api/calendar/events', '/api/calendar/feed.ics', '/api/presence', '/api/backup', '/api/backup/list', '/api/firmware/meta', '/api/ai/models', '/api/auth', '/api/wake', '/api/system/update']) {
      expect([path, (await s.api(path)).status]).toEqual([path, 200])
    }
    expect(s.log()).not.toMatch(/uncaughtException|unhandledRejection/)
  })

  it('saves settings, keeps secrets to itself, and refuses what doesn\'t fit', async () => {
    const saved = await s.api('/api/settings/ai', { method: 'PUT', body: { anthropicKey: 'sk-ant-secret-key', robotName: 'Bolt' } })
    expect(saved.status).toBe(200)
    expect(saved.text).not.toContain('sk-ant-secret-key')
    const all = await s.api('/api/settings')
    expect(all.json.ai.robotName).toBe('Bolt')
    expect(all.json.ai.anthropicKey).toBe('')
    expect(all.json.secretsSet['ai.anthropicKey']).toBe(true)
    expect((await s.api('/api/settings/voice', { method: 'PUT', body: { volume: 'loud' } })).status).toBe(400)
    expect((await s.api('/api/settings/music', { method: 'PUT', body: { stations: [{ name: 'x', url: 'file:///etc/passwd' }] } })).status).toBe(400)
    // The diagnostics file is for sharing: no key, no name of the owner.
    expect((await s.api('/api/diagnostics/bundle')).text).not.toContain('sk-ant-secret-key')
  })

  it('keeps facts with their date and category, and changes both', async () => {
    const { json: kept } = await s.api('/api/memories', { body: { text: 'Anna\'s birthday is on the 14th of August' } })
    const read = async () => (await s.api('/api/memory')).json.memories.find((m: { id: number }) => m.id === kept.id)
    expect(await read()).toMatchObject({ topic: 'dates', remind: true, date: { day: 14, month: 8, repeat: 'yearly' }, told: [] })
    expect((await s.api('/api/today')).json.dates).toMatchObject([{ id: kept.id, remind: true, next: { on: expect.stringMatching(/-08-14$/) } }])
    expect((await s.api(`/api/memories/${kept.id}`, { method: 'PUT', body: { remind: false, topic: 'people' } })).status).toBe(200)
    expect(await read()).toMatchObject({ topic: 'people', remind: false })
    for (const body of [{ topic: 'secrets' }, { date: { month: 2, day: 30, year: null, repeat: 'yearly' } }, { date: { month: 2, day: 3, year: null, repeat: 'once' } }]) expect((await s.api(`/api/memories/${kept.id}`, { method: 'PUT', body })).status).toBe(400)
    // Nothing said about it yet, so nothing to tick off.
    expect((await s.api(`/api/memories/${kept.id}/seen`, { method: 'POST' })).json.ok).toBe(false)
    expect((await s.api(`/api/memories/${kept.id}`, { method: 'DELETE' })).status).toBe(200)
  })

  it('keeps habits, and an answer per day', async () => {
    const made = await s.api('/api/habits', { body: { text: 'I did my exercises', days: [0, 1, 2, 3, 4, 5, 6], at: '18:00' } })
    expect(made.json).toMatchObject({ text: 'do your exercises', streak: 0 })
    const url = `/api/habits/${made.json.id}`
    expect((await s.api(`${url}/day`, { body: { done: true } })).json).toMatchObject({ streak: 1, best: 1 })
    expect((await s.api(`${url}/day`, { body: { done: null } })).json.streak).toBe(0)
    expect((await s.api(url, { method: 'PUT', body: { paused: true, days: [1] } })).json).toMatchObject({ paused: true, days: [1] })
    for (const body of [{ text: 'x', days: [1], at: '18:00' }, { text: 'floss', days: [], at: '18:00' }, { text: 'floss', days: [7], at: '18:00' }, { text: 'floss', days: [1], at: '25:00' }]) expect((await s.api('/api/habits', { body })).status).toBe(400)
    expect((await s.api(`${url}/day`, { body: { on: '1999-01-01' } })).status).toBe(400)
    expect((await s.api(url, { method: 'DELETE' })).json.ok).toBe(true)
    expect((await s.api(`${url}/day`, { body: {} })).status).toBe(404)
  })

  it('looks for news only at a real address', async () => {
    for (const address of ['', 'nonsense', 'file:///etc/passwd']) expect((await s.api('/api/news/find', { body: { address } })).status, address).toBe(400)
  })

  it('takes reminders the way they are said, on the robots\' clock', async () => {
    const r = await s.api('/api/reminders', { body: { say: 'call mum tomorrow at 3pm' } })
    expect(r.status).toBe(200)
    expect(r.json.text).toBe('call mum')
    // 3 in the afternoon in Johannesburg is 13:00 UTC, whatever zone the server itself is in.
    expect(r.json.dueAt).toMatch(/T13:00:00\.000Z$/)
    const daily = await s.api('/api/reminders', { body: { kind: 'alarm', say: 'every day at 7 am' } })
    expect(daily.json.repeat).toBe('daily')
    expect(daily.json.dueAt).toMatch(/T05:00:00\.000Z$/)
    const timer = await s.api('/api/reminders', { body: { kind: 'timer', say: 'pasta 10 minutes' } })
    expect(timer.json.seconds).toBe(600)
    expect(Math.abs(Date.parse(timer.json.dueAt) - Date.now() - 600_000)).toBeLessThan(5000)
    expect((await s.api('/api/reminders', { body: { at: '2001-01-01T00:00:00Z', text: 'long gone' } })).status).toBe(400)
    expect((await s.api('/api/reminders', { body: { say: 'something with no time in it' } })).status).toBe(400)

    // Snoozing the daily alarm rings once more soon; tomorrow's 7 o'clock stays where it is.
    const snoozed = await s.api(`/api/reminders/${daily.json.id}`, { method: 'PATCH', body: { snoozeMinutes: 10 } })
    expect(snoozed.json.id).not.toBe(daily.json.id)
    expect(snoozed.json.repeat).toBe('')
    const pending = (await s.api('/api/today')).json.reminders as { id: number; dueAt: string; repeat: string }[]
    expect(pending.find((p) => p.id === daily.json.id)!.dueAt).toBe(daily.json.dueAt)
    expect(pending).toHaveLength(4)
    // Changed by hand, on the robots' clock again.
    const year = new Date().getFullYear() + 1
    const moved = await s.api(`/api/reminders/${r.json.id}`, { method: 'PATCH', body: { text: 'call gran', wall: `${year}-05-04T09:15`, repeat: '' } })
    expect(moved.json).toMatchObject({ text: 'call gran', dueAt: `${year}-05-04T07:15:00.000Z` })
    expect((await s.api(`/api/reminders/${r.json.id}`, { method: 'PATCH', body: { wall: '2001-01-01T09:15' } })).status).toBe(400)
    expect((await s.api(`/api/reminders/${r.json.id}`, { method: 'PATCH', body: { wall: 'tomorrow' } })).status).not.toBe(200)
    expect((await s.api(`/api/reminders/${timer.json.id}`, { method: 'DELETE' })).json.ok).toBe(true)
    expect((await s.api(`/api/reminders/${timer.json.id}`, { method: 'DELETE' })).json.ok).toBe(false)
  })

  it('keeps lists, notes and its own calendar', async () => {
    expect((await s.api('/api/lists/shopping', { body: { text: 'milk, eggs and bread' } })).json).toHaveLength(3)
    const today = (await s.api('/api/today')).json
    expect(today.lists.shopping.map((i: { text: string }) => i.text)).toEqual(['milk', 'eggs', 'bread'])
    await s.api(`/api/lists/items/${today.lists.shopping[0].id}`, { method: 'PATCH', body: { done: true } })
    expect((await s.api('/api/lists/shopping?done=1', { method: 'DELETE' })).json.removed).toBe(1)
    expect((await s.api('/api/memories', { body: { text: 'likes rooibos tea' } })).status).toBe(200)

    const event = await s.api('/api/calendar/events', { body: { say: 'lunch with Sam on friday at 1pm' } })
    expect(event.status).toBe(200)
    expect(event.json.event.title.toLowerCase()).toContain('lunch with sam')
    expect(event.json.event.start).toMatch(/T11:00:00\.000Z$/)
    const ics = await s.api('/api/calendar/feed.ics')
    expect(ics.headers.get('content-type')).toContain('text/calendar')
    expect(ics.text).toMatch(/SUMMARY:lunch with sam/i)
  })

  it('makes the firmware bundle with the Wi-Fi in config.py, and the program-only bundle without it', async () => {
    const meta = (await s.api('/api/firmware/meta')).json
    const board = meta.boards.find((b: { key: string }) => b.key === 'firebeetle2_s3') ?? meta.boards[0]
    const request = { board: board.key, robotName: 'Pico "the" Bot', wifiSsid: 'Home\'s "Wi-Fi"\nx', wifiPassword: 'pa"ss\\word', serverUrl: 'http://192.168.1.20:8095', matrix: 'max7219', audio: true, servos: true, touch: 'none', pins: {} }
    const zip = await fetch(`${s.url}/api/firmware`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) })
    expect(zip.status).toBe(200)
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()))
    const config = strFromU8(Object.entries(files).find(([name]) => name.endsWith('/config.py'))![1])
    // Quotes, backslashes and a line break in a name stay inside the string: nothing becomes code.
    expect(config).toContain('WIFI_SSID = "Home\'s \\"Wi-Fi\\"\\nx"')
    expect(config).toContain('WIFI_PASSWORD = "pa\\"ss\\\\word"')
    expect(config.split('\n').filter((l) => l.startsWith('WIFI_'))).toHaveLength(2)
    expect(Object.keys(files).some((n) => n.endsWith('/main.py'))).toBe(true)

    const program = await fetch(`${s.url}/api/firmware/program`)
    const names = Object.keys(unzipSync(new Uint8Array(await program.arrayBuffer())))
    expect(names.some((n) => n.endsWith('/main.py'))).toBe(true)
    expect(names.some((n) => n.endsWith('/config.py'))).toBe(false)
    expect((await s.api('/api/firmware', { body: { ...request, pins: { lcd_dc: '5; import os' } } })).status).toBe(400)
  })

  it('writes personalities only under names that are names', async () => {
    const made = await s.api('/api/personalities', { body: { name: 'Grumpy Gus' } })
    expect(made.status).toBe(200)
    expect(made.json.id).toBe('grumpy-gus')
    for (const id of ['..%2f..%2fetc%2fpasswd', 'UPPER', 'a%2fb', '.hidden', 'x'.repeat(60)]) {
      const r = await s.api(`/api/personalities/${id}`, { method: 'PUT', body: { source: '---\nname: X\n---\n## Who you are\nx' } })
      expect([id, r.status >= 400]).toEqual([id, true])
    }
    expect((await s.api('/api/personalities/grumpy-gus', { method: 'DELETE' })).status).toBe(200)
    expect((await s.api('/api/personalities/grumpy-gus', { method: 'DELETE' })).status).toBe(404)
  })

  it('sends what other systems ask for to the robot, and forgets a removed robot completely', async () => {
    const pico = robot(s, 'pb-pico')
    await pico.pair()
    await pico.beat()
    // Shown rather than said, so this doesn't wait for a speech service that isn't there.
    await s.api('/api/sound', { body: { mode: 'visual' } })
    const sent = await s.api('/api/notify', { body: { text: 'The washing is done', robot: 'pb-pico' } })
    expect(sent.json.delivered).toEqual(['visual'])
    const commands = (await pico.beat()).json.commands as { type: string }[]
    expect(commands.map((c) => c.type)).toContain('expression')
    expect((await s.api('/api/notify', { body: { text: 'x', robot: 'nobody' } })).status).toBe(404)

    await s.api('/api/reminders', { body: { text: 'only for pico', at: new Date(Date.now() + 3600_000).toISOString(), robotId: 'pb-pico' } })
    expect((await s.api('/api/robots/pb-pico', { method: 'DELETE' })).status).toBe(200)
    expect((await s.api('/api/robots/pb-pico')).status).toBe(404)
    expect((await pico.beat()).status).toBe(401)
    const left = (await s.api('/api/today')).json.reminders as { text: string }[]
    expect(left.some((r) => r.text === 'only for pico')).toBe(false)
  })

  it('keeps lists with names of their own, and changes its own calendar', async () => {
    const { id } = (await s.api('/api/lists', { body: { name: 'Packing' } })).json
    expect((await s.api(`/api/lists/${id}`, { body: { text: 'sunscreen' } })).status).toBe(200)
    expect((await s.api(`/api/lists/${id}`, { method: 'PATCH', body: { name: 'Camping' } })).status).toBe(200)
    expect((await s.api('/api/lists/shopping', { method: 'PATCH', body: { name: 'Food' } })).status).toBeGreaterThanOrEqual(400)
    expect((await s.api('/api/lists/nonsense', { body: { text: 'x' } })).status).toBeGreaterThanOrEqual(400)
    let today = (await s.api('/api/today')).json
    expect(today.listNames.at(-1)).toEqual({ id, name: 'Camping', own: true })
    expect(today.lists[id]).toHaveLength(1)
    await s.api(`/api/lists/${id}?list=1`, { method: 'DELETE' })
    today = (await s.api('/api/today')).json
    expect(today.lists[id]).toBeUndefined()
    const { event } = (await s.api('/api/calendar/events', { body: { say: 'dentist tomorrow at 10' } })).json
    expect((await s.api(`/api/calendar/events/${event.localId}`, { method: 'PATCH', body: { title: 'Dentist, upstairs', date: '2030-05-04', time: '11:30' } })).json.result).toBe('ok')
    expect((await s.api(`/api/calendar/events/${event.localId}`, { method: 'PATCH', body: { date: 'soon' } })).status).toBe(400)
    expect((await s.api('/api/calendar/feed.ics')).text).toMatch(/DTSTART:20300504T/)
    expect((await s.api(`/api/calendar/events/${event.localId}`, { method: 'DELETE' })).json.result).toBe('ok')
  })

  it('makes a backup that brings another server to the same state', async () => {
    const backup = await s.api('/api/backup')
    expect(backup.headers.get('content-disposition')).toContain('attachment')
    const other = await startServer()
    try {
      const restored = await other.api('/api/backup', { body: backup.json })
      expect(restored.status).toBe(200)
      const a = (await s.api('/api/today')).json
      const b = (await other.api('/api/today')).json
      expect(b.reminders.map((r: { text: string; dueAt: string }) => [r.text, r.dueAt])).toEqual(a.reminders.map((r: { text: string; dueAt: string }) => [r.text, r.dueAt]))
      expect(b.lists).toEqual(a.lists)
      expect(b.memories.map((m: { text: string }) => m.text)).toEqual(['likes rooibos tea'])
      expect((await other.api('/api/settings')).json.ai.robotName).toBe('Bolt')
      expect((await other.api('/api/settings')).json.secretsSet['ai.anthropicKey']).toBe(true)
    } finally {
      await other.stop()
    }
  })
})
