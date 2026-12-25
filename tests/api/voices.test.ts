// The voice library's routes on the built server, with a few lines standing in for the speech
// service: what the portal passes on, what it refuses before asking, and how it hands back sound.
import { createServer } from 'node:http'
import type { Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { startServer } from './server'
import type { TestServer } from './server'

describe('the voice library', () => {
  let s: TestServer
  let speech: Server
  const asked: { method: string; url: string; body: string }[] = []

  beforeAll(async () => {
    speech = createServer((req, res) => {
      let body = ''
      req.on('data', (d) => (body += d))
      req.on('end', () => {
        asked.push({ method: req.method ?? '', url: req.url ?? '', body })
        const url = new URL(req.url ?? '/', 'http://speech')
        const json = (status: number, value: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
        if (url.pathname === '/library') return json(200, { voices: [], others: [], disk: { freeMb: 1, voicesMb: 0 }, online: true, cardsReady: true, jobs: [] })
        if (url.pathname === '/library/sample') return res.writeHead(200, { 'content-type': url.searchParams.get('key') === 'page' ? 'text/html' : 'audio/mpeg' }).end('<script>alert(1)</script>')
        if (url.pathname === '/library/community/sample') return res.writeHead(200, { 'content-type': 'audio/wav' }).end('RIFF')
        if (url.pathname === '/library/card') return json(404, { detail: 'No such voice in Piper\'s collection.' })
        if (url.pathname === '/library/download') return json(200, { id: 'abc123', state: 'waiting', ...JSON.parse(body) })
        if (url.pathname === '/library/jobs/abc123') return json(200, { id: 'abc123', state: 'stopped' })
        if (url.pathname === '/library/community/repo') return json(400, { detail: 'That repository is closed or asks for a login,\r\nSet-Cookie: x=1' })
        return json(404, { detail: 'Not Found' })
      })
    })
    await new Promise<void>((done) => speech.listen(0, '127.0.0.1', done))
    s = await startServer({ SPEECH_URL: `http://127.0.0.1:${(speech.address() as { port: number }).port}`, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' })
  })
  afterAll(async () => {
    await s?.stop()
    speech?.close()
  })

  it('hands on the list, and the speech service\'s own sentence when it says no', async () => {
    expect((await s.api('/api/speech/library')).json.online).toBe(true)
    const card = await s.api('/api/speech/library/card?key=no_SUCH-voice-medium')
    expect(card.status).toBe(404)
    expect(card.json.statusMessage).toBe('No such voice in Piper\'s collection.')
    // A sentence from far away can't bring a header along.
    const closed = await s.api('/api/speech/library/community/repo?repo=some/one')
    expect(closed.status).toBe(400)
    expect(closed.headers.get('set-cookie')).toBeNull()
    expect(closed.json.statusMessage).toContain('closed or asks for a login')
  })

  it('says so when the speech service is older than the portal', async () => {
    const jobs = await s.api('/api/speech/library/jobs')
    expect(jobs.status).toBe(503)
    expect(jobs.json.statusMessage).toContain('older than the portal')
  })

  it('refuses names that are not names before the speech service hears of them', async () => {
    asked.length = 0
    const bad = [
      '/api/speech/library/card?key=../../etc/passwd',
      '/api/speech/library/card',
      '/api/speech/library/sample?key=a/b',
      '/api/speech/library/sample?key=en_GB-alba-medium&speaker=-1',
      '/api/speech/library/sample?key=en_GB-alba-medium&speaker=1.5',
      '/api/speech/library/community/repo?repo=nobody',
      '/api/speech/library/community/repo?repo=../../x',
      '/api/speech/library/community/repo?repo=https://evil.example/x',
      `/api/speech/library/community/sample?repo=a/b&path=../x.wav&revision=${'a'.repeat(40)}`,
      `/api/speech/library/community/sample?repo=a/b&path=/etc/passwd&revision=${'a'.repeat(40)}`,
      '/api/speech/library/community/sample?repo=a/b&path=x.wav&revision=main',
    ]
    for (const path of bad) expect([path, (await s.api(path)).status]).toEqual([path, 400])
    expect((await s.api('/api/speech/library/jobs/..%2Fx', { method: 'DELETE' })).status).toBe(400)
    expect(asked).toEqual([])
  })

  it('downloads a stranger\'s voice only when the person has said yes to that', async () => {
    asked.length = 0
    const theirs = { source: 'community', repo: 'some/one', file: 'voices/v.onnx' }
    for (const body of [theirs, { ...theirs, accept: false }, { ...theirs, accept: 'yes' }, { ...theirs, accept: true, file: 'v.exe' }, { ...theirs, accept: true, file: '../v.onnx' }, { ...theirs, accept: true, repo: 'x' }, { source: 'official', key: '../x' }, { source: 'link', url: 'https://evil.example/v.onnx' }, {}]) {
      expect([body, (await s.api('/api/speech/library/download', { body })).status]).toEqual([body, 400])
    }
    expect(asked).toEqual([])
    expect((await s.api('/api/speech/library/download', { body: { ...theirs, accept: true } })).json.id).toBe('abc123')
    expect((await s.api('/api/speech/library/download', { body: { source: 'official', key: 'en_GB-alba-medium', extra: 'ignored' } })).status).toBe(200)
    expect(asked.map((a) => JSON.parse(a.body))).toEqual([{ ...theirs, accept: true }, { source: 'official', key: 'en_GB-alba-medium' }])
    expect((await s.api('/api/speech/library/jobs/abc123', { method: 'DELETE' })).json.state).toBe('stopped')
  })

  it('hands samples to the browser as sound and nothing else', async () => {
    const sample = await s.api('/api/speech/library/sample?key=en_GB-alba-medium&speaker=3')
    expect(sample.status).toBe(200)
    expect(sample.headers.get('content-type')).toBe('audio/mpeg')
    expect(sample.headers.get('x-content-type-options')).toBe('nosniff')
    expect(sample.headers.get('content-security-policy')).toContain('sandbox')
    // Whatever arrives labelled as a page is not passed on.
    expect((await s.api('/api/speech/library/sample?key=page')).status).toBe(502)
    const theirs = await s.api(`/api/speech/library/community/sample?repo=some/one&path=samples/hello%20there.wav&revision=${'a'.repeat(40)}`)
    expect(theirs.headers.get('content-type')).toBe('audio/wav')
    expect(asked.at(-1)?.url).toBe(`/library/community/sample?repo=some%2Fone&path=samples%2Fhello+there.wav&revision=${'a'.repeat(40)}`)
  })

  it('takes no orders from another website, and asks for the password when one is set', async () => {
    const elsewhere = await s.api('/api/speech/library/download', { body: { source: 'official', key: 'en_GB-alba-medium' }, headers: { origin: 'https://evil.example' } })
    expect(elsewhere.status).toBe(403)
    expect((await s.api('/api/auth/password', { method: 'PUT', body: { next: 'a long enough password' } })).status).toBe(200)
    for (const path of ['/api/speech/library', '/api/speech/library/sample?key=en_GB-alba-medium', '/api/speech/library/community?q=x', '/api/speech/library/jobs']) {
      expect([path, (await s.api(path)).status]).toEqual([path, 401])
    }
    expect((await s.api('/api/speech/library/download', { body: { source: 'official', key: 'en_GB-alba-medium' } })).status).toBe(401)
  })
})
