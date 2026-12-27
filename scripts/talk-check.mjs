// An end-to-end check of the conversation: a real portal server, a stand-in AI (scripts/fake-ai.mjs),
// and a pretend robot that "speaks" the way the firmware does (raw samples over HTTP/1.0).
// It needs no API key, no internet and no microphone, so it can run anywhere after `pnpm build`.
//
//   pnpm build && node scripts/talk-check.mjs
//
// The speech service is replaced by a small stand-in too, unless SPEECH_URL points at a real one
// (then the voice is really Piper's; speech-to-text is still the stand-in, see below).
//
// How the pretend robot talks without Whisper: its "recording" is the sentence as text, padded out,
// and the stand-in speech service hands that text back as what was heard.
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startFakeAi } from './fake-ai.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok })
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${detail ? `  (${detail})` : ''}`)
}

// --- a stand-in speech service: text in the "audio" is what was heard; a voice is silence of the right length
function startSpeech(realUrl) {
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = Buffer.concat(chunks)
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/health') return res.end(JSON.stringify({ ok: true }))
    if (url.pathname === '/stt') {
      // Skip the WAV header; the text ends at the first zero byte.
      const pcm = body.subarray(44)
      const end = pcm.indexOf(0)
      res.setHeader('content-type', 'application/json')
      return res.end(JSON.stringify({ text: pcm.subarray(0, end < 0 ? pcm.length : end).toString('utf8'), language: 'en' }))
    }
    if (url.pathname === '/tts') {
      if (realUrl) {
        const r = await fetch(`${realUrl}/tts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        res.writeHead(r.status, { 'content-type': r.headers.get('content-type') ?? 'audio/wav' })
        return res.end(Buffer.from(await r.arrayBuffer()))
      }
      const { text, sample_rate: rate = 16000 } = JSON.parse(body.toString() || '{}')
      // About 65 ms of sound a letter, and a wait like a small computer's Piper (a tenth of that).
      const samples = Math.round((rate * String(text).length * 65) / 1000)
      await sleep(Math.min(1500, String(text).length * 6))
      const header = Buffer.alloc(44)
      header.write('RIFF', 0); header.writeUInt32LE(36 + samples * 2, 4); header.write('WAVEfmt ', 8)
      header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22)
      header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34)
      header.write('data', 36); header.writeUInt32LE(samples * 2, 40)
      res.setHeader('content-type', 'audio/wav')
      return res.end(Buffer.concat([header, Buffer.alloc(samples * 2)]))
    }
    res.statusCode = 404
    res.end('{}')
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port, close: () => server.close() })))
}

// --- the pretend robot ---------------------------------------------------------------------------

/** One HTTP/1.0 request on a bare socket, as the firmware makes it. Reports when the first body byte and the last arrived. */
function raw10(port, method, path, headers, body) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const socket = connect(port, '127.0.0.1')
    const chunks = []
    let firstAt = 0
    let headEnd = -1
    socket.on('connect', () => {
      socket.write(`${method} ${path} HTTP/1.0\r\nHost: 127.0.0.1:${port}\r\n${Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join('')}Content-Length: ${body?.length ?? 0}\r\nConnection: close\r\n\r\n`)
      if (body) socket.write(body)
    })
    socket.on('data', (c) => {
      chunks.push(c)
      if (headEnd < 0) headEnd = Buffer.concat(chunks).indexOf('\r\n\r\n')
      if (headEnd >= 0 && !firstAt && Buffer.concat(chunks).length > headEnd + 4) firstAt = Date.now() - started
    })
    socket.on('error', reject)
    socket.on('close', () => {
      const all = Buffer.concat(chunks)
      const head = all.subarray(0, Math.max(0, headEnd)).toString()
      resolve({ status: Number(head.split(' ')[1]), head, body: all.subarray(headEnd + 4), firstMs: firstAt, totalMs: Date.now() - started })
    })
  })
}

async function main() {
  const dataDir = mkdtempSync(join(tmpdir(), 'pico-talk-'))
  const ai = await startFakeAi(0)
  const speech = await startSpeech(process.env.SPEECH_URL?.replace(/\/$/, ''))
  const port = 18095 + Math.floor(Math.random() * 500)
  const base = `http://127.0.0.1:${port}`
  const env = { ...process.env, PORT: String(port), NITRO_PORT: String(port), HOST: '127.0.0.1', NITRO_HOST: '127.0.0.1', DATA_DIR: dataDir, SPEECH_URL: `http://127.0.0.1:${speech.port}`, ANTHROPIC_BASE_URL: `http://127.0.0.1:${ai.port}`, ANTHROPIC_API_KEY: 'test', OPENAI_BASE_URL: `http://127.0.0.1:${ai.port}/v1`, OPENAI_API_KEY: '', NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }
  const portal = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '.output/server/index.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let portalLog = ''
  portal.stdout.on('data', (d) => { portalLog += d })
  portal.stderr.on('data', (d) => { portalLog += d })
  const stop = async () => {
    portal.kill()
    await ai.close()
    speech.close()
    rmSync(dataDir, { recursive: true, force: true })
  }

  const api = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await res.text()
    let data
    try { data = JSON.parse(text) } catch { data = text }
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 200)}`)
    return data
  }
  try {
    for (let i = 0; i < 80; i++) {
      try { await api('GET', '/api/health'); break } catch { await sleep(250) }
      if (i === 79) throw new Error(`The portal didn't start.\n${portalLog}`)
    }

    // A robot says hello and is paired.
    const me = { id: 'talk-check-robot', secret: 'a-long-secret-for-the-check' }
    const robotHeaders = { 'X-Robot-Id': me.id, Authorization: `Bearer ${me.secret}` }
    const hello = await api('POST', '/api/device/announce', { id: me.id, secret: me.secret, name: 'Pico', board: 'simulator', firmware: '0.10.0', ip: '127.0.0.1', capabilities: { matrix: 'max7219', audio: true, servos: true } }, robotHeaders)
    await api('POST', `/api/discovery/${me.id}`, { code: hello.code, name: 'Pico' })
    await api('PUT', '/api/settings/weather', { enabled: false }).catch(() => {})

    /** Says a sentence the way a robot does and plays the answer's sound. */
    const sayToRobot = async (sentence) => {
      const pcm = Buffer.alloc(6400)
      pcm.write(sentence, 0, 'utf8')
      const started = Date.now()
      const answer = await raw10(port, 'POST', '/api/device/converse', { ...robotHeaders, 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': 16000, 'X-Play-Rate': 16000 }, pcm)
      const reply = JSON.parse(answer.body.toString() || '{}')
      const replyMs = Date.now() - started
      let sound = null
      if (reply.audio) sound = await raw10(port, 'GET', `/api/device/audio/${reply.audio.id}`, robotHeaders)
      // A streamed answer only carries its first sentence; the whole of it is in the history once it has been said.
      let said = reply.say
      for (let i = 0; i < 20 && reply.audio?.live; i++) {
        const newest = (await api('GET', `/api/robots/${me.id}/conversations`))[0]
        if (newest?.heard === sentence) { said = newest.reply; break }
        await sleep(100)
      }
      return { reply, said, replyMs, sound, status: answer.status }
    }
    const queued = async () => (await api('POST', '/api/device/heartbeat', { state: { mode: 'idle' }, events: [] }, { 'x-robot-id': me.id, authorization: `Bearer ${me.secret}` })).commands ?? []
    const history = async () => (await api('GET', `/api/robots/${me.id}/conversations`))

    console.log('\nBuilt-in commands, through the microphone path')
    let r = await sayToRobot('Pico, set a time or for to minutes')
    check('a misheard timer is still a timer', r.reply.command === 'timer_set', r.reply.say)
    check('its voice arrives as sound', (r.sound?.body.length ?? 0) > 1000, `${r.sound?.body.length} bytes`)
    r = await sayToRobot('make it five')
    check('"make it five" changes that timer', r.reply.command === 'timer_set' && /five/i.test(r.reply.say), r.reply.say)
    r = await sayToRobot('add milk to the shopping list and remind me at 6pm to call mum')
    check('two requests in one sentence', r.reply.command === 'list_add+remind_set', r.reply.say)
    r = await sayToRobot('cancel that')
    check('"cancel that" removes the reminder just made', r.reply.command === 'remind_cancel' && /mum/.test(r.reply.say), r.reply.say)
    r = await sayToRobot('quiz me')
    check('a quiz round asks and listens again', /\?$/.test(r.reply.say) && r.reply.listen === true, r.reply.say.slice(0, 70))
    check('a "listen" command is queued after a question', (await queued()).some((c) => c.type === 'listen'))
    r = await sayToRobot('B')
    check('an answer in the round brings the next question', r.reply.command === 'game_answer' && /\?$/.test(r.reply.say), r.reply.say.slice(0, 80))
    r = await sayToRobot('stop')
    await queued()

    console.log('\nThe AI, streamed')
    r = await sayToRobot('Tell me a long story please')
    const live = /x-streaming: 1/i.test(r.sound?.head ?? '')
    check('the robot is answered before the AI has finished', live && r.reply.audio?.live === true, `answered after ${r.replyMs} ms`)
    check('the first sound arrives early and the rest follows', r.sound && r.sound.totalMs > r.sound.firstMs && r.sound.body.length > 100_000, `first sound ${r.replyMs + (r.sound?.firstMs ?? 0)} ms after speaking, all of it ${r.replyMs + (r.sound?.totalMs ?? 0)} ms`)
    await sleep(300)
    let log = await history()
    check('the whole story is in the history', /proud ever since/.test(log[0]?.reply ?? ''), (log[0]?.reply ?? '').slice(-50))
    const first = ai.state.calls.at(-1)
    check('the request asks for low effort, the reply format and server-side fallbacks', first.effort === 'low' && first.json && first.fallbacks === 'default' && first.stream === true, JSON.stringify({ effort: first.effort, fallbacks: first.fallbacks }))

    r = await sayToRobot('My sister is called Anna')
    await sleep(300)
    let memory = await api('GET', '/api/memory')
    check('it remembers a fact it was told in passing', memory.memories.some((m) => /Anna/.test(m.text) && m.kind === 'learned'), memory.memories.map((m) => m.text).join(' | '))
    check('a question back opens the microphone again', (await queued()).some((c) => c.type === 'listen'))
    r = await sayToRobot('What is my sister called?')
    check('and uses it later', /Anna/.test(r.said), r.said)
    check('the second request reads the cached instructions', ai.state.calls.at(-1).cached === true)
    const edit = memory.memories.find((m) => /Anna/.test(m.text))
    await api('PUT', `/api/memories/${edit.id}`, { text: 'Their sister is called Hannah.' })
    r = await sayToRobot('What is my sister called?')
    check('a memory changed on the Memory page is the one it uses', /Hannah/.test(r.said), r.said)
    await api('DELETE', `/api/memories/${edit.id}`)
    r = await sayToRobot('What is my sister called?')
    check('a deleted memory is gone', /haven't told me/.test(r.said), r.said)

    await sayToRobot('remind me at 5pm about the dentist')
    r = await sayToRobot('Can you sort out that dentist thing, I do not need it')
    await sleep(300)
    log = await history()
    check('the AI can use a built-in skill (cancel a reminder)', /dentist/i.test(log[0]?.reply ?? '') && !(await api('GET', '/api/reminders')).some?.((x) => /dentist/.test(x.text)), log[0]?.reply)

    const usage = await api('GET', '/api/ai/usage')
    check('today\'s AI use is counted, with a cost', usage.today.calls >= 5 && usage.today.cents > 0 && usage.today.cached > 0, `${usage.today.calls} calls, ${usage.today.cents.toFixed(2)} cents, ${usage.today.cached} cached tokens`)

    console.log('\nGames, stories and looking things up')
    /** One check-in of the pretend robot: what it finished, and what it is handed. */
    const beat = async (done = [], mode = 'idle') => api('POST', '/api/device/heartbeat', { state: { mode }, done, events: [] }, { 'x-robot-id': me.id, authorization: `Bearer ${me.secret}` })
    /** Plays a story or a stretch to the end the way a robot does: say each step, report it done, take the next. */
    const watchShow = async (most = 30) => {
      const steps = []
      let done = []
      let fast = false
      for (let i = 0; i < most; i++) {
        const answer = await beat(done)
        done = answer.commands.map((c) => ({ id: c.id, ok: true }))
        for (const c of answer.commands) if (c.type === 'say') steps.push(c)
        if (answer.commands.length && answer.pollMs < 1000) fast = true
        if (!answer.commands.length && answer.pollMs >= 1000 && steps.length) break
        await sleep(answer.commands.length ? 20 : 120)
      }
      return { steps, fast }
    }
    r = await sayToRobot('Tell me a story about a dragon')
    check('a story starts with its title, and does not open the microphone', r.reply.command === 'story' && /Dragon/.test(r.reply.say) && !r.reply.listen, r.reply.say)
    check('nothing of the story is handed over while the robot is still speaking', (await beat([], 'speaking')).commands.length === 0)
    let show = await watchShow()
    check('then it comes a scene at a time, each with a face and its voice ready', show.steps.length >= 6 && show.steps.every((c) => c.expression && c.audio?.bytes > 1000), `${show.steps.length} scenes, faces: ${[...new Set(show.steps.map((c) => c.expression))].join(' ')}`)
    check('with arms and chest drawings along the way, and "The end"', show.steps.some((c) => c.gesture) && show.steps.some((c) => c.show) && /The end\.$/.test(show.steps.at(-1)?.text ?? ''), show.steps.at(-1)?.text.slice(-40))
    check('the robot checks in faster while it performs', show.fast)
    const clip = show.steps[0] && await raw10(port, 'GET', `/api/device/audio/${show.steps.at(-1).audio.id}`, robotHeaders)
    check('a scene\'s voice can be fetched', (clip?.body.length ?? 0) > 1000, `${clip?.body.length} bytes`)

    r = await sayToRobot('Tell me a funny story')
    const one = await beat()
    await beat([{ id: one.commands.find((c) => c.type === 'say').id, ok: false, error: 'interrupted' }])
    check('stopping the robot stops the story', (await beat()).commands.every((c) => c.type !== 'say'))
    r = await sayToRobot('carry on')
    show = await watchShow()
    check('"carry on" picks it up from the scene that was cut', r.reply.command === 'story_continue' && show.steps[0]?.text === one.commands.find((c) => c.type === 'say').text && /The end\.$/.test(show.steps.at(-1)?.text ?? ''), `${show.steps.length} scenes more`)

    r = await sayToRobot('Tell me a story about a brave toaster')
    check('with an AI, a story about anything: it says it is thinking one up', r.reply.command === 'story' && /toaster/.test(r.reply.say), r.reply.say)
    show = await watchShow(60)
    check('and then tells the new story, acted out', /Brave Toaster/.test(show.steps[0]?.text ?? '') && show.steps.some((c) => c.expression === 'scared' && c.show === 'storm') && show.steps.at(-1)?.gesture === undefined && /The end\.$/.test(show.steps.at(-1)?.text ?? ''), show.steps.map((c) => c.expression).join(' '))

    r = await sayToRobot('let\'s stretch')
    {
      const first = await beat()
      check('a stretch moves its arms with each step', r.reply.command === 'stretch' && first.commands.some((c) => c.type === 'servo') && first.commands.some((c) => c.type === 'say'), first.commands.map((c) => c.type).join(' '))
      await sayToRobot('stop')
      await queued()
    }

    r = await sayToRobot('let\'s play twenty questions')
    check('twenty questions: with an AI it asks its own questions', r.reply.command === 'twenty_guess' && /breadbox/.test(r.reply.say) && r.reply.listen === true, r.reply.say)
    r = await sayToRobot('yes')
    check('a yes brings the next question', /keys\?$/.test(r.reply.say), r.reply.say)
    r = await sayToRobot('yeah it does')
    check('then it guesses', /piano\?$/.test(r.reply.say), r.reply.say)
    r = await sayToRobot('yes')
    check('and is pleased with itself when it is right', /piano/.test(r.reply.say) && r.reply.gesture === 'cheer' && !r.reply.listen, r.reply.say)
    r = await sayToRobot('you think of something')
    check('the other way round, it thinks of something', r.reply.command === 'twenty_think' && r.reply.listen === true, r.reply.say)
    r = await sayToRobot('is it an animal')
    check('and answers a question from what it knows', r.reply.command === 'game_answer' && /^(yes|no|it|nope|sort|sometimes)/i.test(r.reply.say), r.reply.say)
    r = await sayToRobot('is it shiny')
    check('a question it has no fact for goes to the AI', /sometimes|sort of|yes and no/i.test(r.reply.say), r.reply.say)
    r = await sayToRobot('I give up')
    check('"I give up" gets the answer', /was|thinking of/.test(r.reply.say) && !r.reply.listen, r.reply.say)
    await queued()

    r = await sayToRobot('quiz me on formula one')
    check('with an AI, a quiz on any subject', r.reply.command === 'quiz_start' && /formula one/i.test(r.reply.say) && /Question 1 about formula one/.test(r.reply.say), r.reply.say.slice(0, 110))
    r = await sayToRobot('Right 1')
    check('answered by saying the answer', /correct|yes|that's it/i.test(r.reply.say) && /Question 2/.test(r.reply.say), r.reply.say.slice(0, 80))
    await sayToRobot('stop')
    await queued()

    const before = (await api('GET', '/api/ai/usage')).today
    r = await sayToRobot('Who won the rugby last night?')
    const searchCall = ai.state.calls.at(-1)
    check('a question about today is looked up on the web', searchCall.searching && searchCall.tools?.[0]?.type === 'web_search_20260318' && /Let me check/.test(r.said) && /thirty-one to twelve/.test(r.said), r.said)
    check('what it found is said without footnote marks', !/\[1\]/.test(r.said) && /Cape Town/.test(r.said))
    check('it started talking before it had searched', r.reply.audio?.live === true && /Let me check/.test(r.reply.say) && !/thirty-one/.test(r.reply.say), `answered after ${r.replyMs} ms; the sound took ${r.sound?.totalMs} ms`)
    const after = (await api('GET', '/api/ai/usage')).today
    check('the search is counted and costed', after.searches === (before.searches ?? 0) + 1 && after.cents >= before.cents + 1, `${after.searches} search, ${(after.cents - before.cents).toFixed(2)} cents for this answer`)
    r = await sayToRobot('Who won the rugby last night? pause')
    check('a search that pauses half way is carried on', /thirty-one to twelve/.test(r.said), r.said)
    r = await sayToRobot('Who won the rugby? nowhere to be found')
    check('a search that finds nothing is owned up to', /couldn't look that up|didn't answer/.test(r.said), r.said)
    r = await sayToRobot('Any new audiobook worth hearing?')
    check('the names in what it found are said, italics and links or not', /The Long Tide arrived/.test(r.said) && /Quiet Harbour is also/.test(r.said) && /1984 came back in 2026/.test(r.said) && !/[*[\]]/.test(r.said), r.said)
    r = await sayToRobot('Ok, but what is the book?')
    check('and a follow-up question can still name them', /The Long Tide\. Or Quiet Harbour/.test(r.said), r.said)
    await api('PUT', '/api/settings/chat', { webSearch: false })
    r = await sayToRobot('Who won the rugby last night?')
    check('switched off, it says it can\'t look things up', !ai.state.calls.at(-1).searching && /can't look/.test(r.said), r.said)
    await api('PUT', '/api/settings/chat', { webSearch: true })
    const playPage = await api('GET', '/api/play')
    check('the Games page has the tally', playPage.tally.stories >= 3 && playPage.tally.robotGuessed === 1 && playPage.tally.youGaveUp === 1 && playPage.stories.length >= 12, JSON.stringify(playPage.tally))

    console.log('\nWhen things go wrong')
    r = await sayToRobot('please refuse this one')
    check('a declined request gets a kind answer', /not something I can help with/.test(r.reply.say), r.reply.say)
    r = await sayToRobot('bad format please')
    check('a broken reply format is asked again', /forty-two/.test(r.said), r.said)
    r = await sayToRobot('you are overloaded now')
    check('an overloaded AI is said in character', r.reply.source === 'system' && /minute|moment/.test(r.reply.say), r.reply.say)
    await api('PUT', '/api/settings/chat', { dailyCents: 0.0001, atLimit: 'stop' })
    r = await sayToRobot('What do you think about clouds?')
    check('the daily limit stops the AI but not the robot', r.reply.source === 'system' && /today/.test(r.reply.say), r.reply.say)
    r = await sayToRobot('what time is it')
    check('built-in commands still work at the limit', r.reply.command === 'time', r.reply.say)
    await api('PUT', '/api/settings/chat', { atLimit: 'cheaper' })
    r = await sayToRobot('What do you think about clouds?')
    check('or it carries on with the cheapest model', ai.state.calls.at(-1).model === 'claude-haiku-5-5' && r.reply.source !== 'system', ai.state.calls.at(-1).model)
    await api('PUT', '/api/settings/chat', { dailyCents: 0 })

    await api('PUT', '/api/settings/ai', { anthropicKey: 'bad', openaiKey: 'test' })
    r = await sayToRobot('Is it going to be a good day?')
    check('a refused Claude key falls back to OpenAI', ai.state.calls.at(-1).kind === 'responses' && r.reply.source !== 'system', `${ai.state.calls.at(-1).kind} ${ai.state.calls.at(-1).model}`)
    await api('PUT', '/api/settings/ai', { provider: 'openai', anthropicKey: null })
    r = await sayToRobot('Tell me a long story please')
    check('OpenAI (Responses API) streams too', ai.state.calls.at(-1).kind === 'responses' && r.reply.audio?.live === true, `answered after ${r.replyMs} ms`)
    await api('PUT', '/api/settings/ai', { provider: 'local', localUrl: `http://127.0.0.1:${ai.port}`, localModel: 'llama3.2', openaiKey: null })
    r = await sayToRobot('Tell me a long story please')
    check('your own AI (LM Studio style) works without a key', ai.state.calls.at(-1).kind === 'chat' && /proud ever since/.test(r.said), ai.state.calls.at(-1).model)
    const ollama = await startFakeAi(0, { ollama: true })
    await api('PUT', '/api/settings/ai', { localUrl: `127.0.0.1:${ollama.port}`, localModel: 'gemma4:e4b' })
    r = await sayToRobot('Tell me a long story please')
    check('Ollama is asked in its own language, and streams', ollama.state.calls.at(-1)?.kind === 'ollama' && r.reply.audio?.live === true && /proud ever since/.test(r.said), `answered after ${r.replyMs} ms`)
    check('Ollama loads the model while you speak', ollama.state.loaded?.model === 'gemma4:e4b')
    ollama.close()
    await api('PUT', '/api/settings/chat', { useOtherAi: false })
    r = await sayToRobot('What do you think about clouds?')
    check('your own AI that is off is said in character', r.reply.source === 'system' && /switched on/.test(r.reply.say), r.reply.say)
    await api('PUT', '/api/settings/ai', { provider: 'openai', openaiModel: 'gpt-6.1-terra' })
    r = await sayToRobot('What do you think about clouds?')
    check('no key says where to add one', r.reply.source === 'system' && /key/.test(r.reply.say), r.reply.say)
    await api('PUT', '/api/settings/chat', { useOtherAi: true })
    await api('PUT', '/api/settings/ai', { provider: 'none' })
    r = await sayToRobot('What do you think about clouds?')
    check('with the AI switched off it says so', r.reply.source === 'system', r.reply.say)

    console.log('\nThe diary')
    await api('PUT', '/api/settings/ai', { provider: 'anthropic' })
    await sayToRobot('I have a job interview on Friday and I am a bit nervous')
    await sayToRobot('Do you think I should wear the blue shirt?')
    const wrote = await api('POST', `/api/memory/diary`, { robotId: me.id })
    memory = await api('GET', '/api/memory')
    check('a conversation becomes a diary line', /interview/.test(wrote.text ?? '') && memory.diary.some((d) => /interview/.test(d.text)), wrote.text)
    r = await sayToRobot('What did we talk about last time?')
    check('and the diary is used in a later chat', /interview/.test(r.said), r.said)
    await api('DELETE', '/api/memory?what=diary')
    check('the diary can be wiped', (await api('GET', '/api/memory')).diary.length === 0)

    console.log('\nHow much sooner it starts talking (the stand-in AI writing at a real model\'s speed)')
    await api('PUT', '/api/settings/chat', { sentenceBySentence: false })
    const whole = await sayToRobot('Tell me a story, slowly')
    await api('PUT', '/api/settings/chat', { sentenceBySentence: true })
    const bit = await sayToRobot('Tell me a story, slowly')
    const wholeMs = whole.replyMs + (whole.sound?.firstMs ?? 0)
    const bitMs = bit.replyMs + (bit.sound?.firstMs ?? 0)
    check('sentence by sentence starts talking sooner', bitMs < wholeMs, `first sound after ${bitMs} ms instead of ${wholeMs} ms`)

    console.log('\nInterrupting')
    {
      const pcm = Buffer.alloc(6400)
      pcm.write('Tell me a story, slowly', 0, 'utf8')
      const answer = await raw10(port, 'POST', '/api/device/converse', { ...robotHeaders, 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': 16000, 'X-Play-Rate': 16000 }, pcm)
      const reply = JSON.parse(answer.body.toString())
      const playing = raw10(port, 'GET', `/api/device/audio/${reply.audio.id}`, robotHeaders)
      await sleep(150)
      const t0 = Date.now()
      await api('POST', '/api/device/heartbeat', { state: { mode: 'idle' }, events: [{ type: 'interrupt' }] }, { 'x-robot-id': me.id, authorization: `Bearer ${me.secret}` })
      const sound = await playing
      await sleep(400)
      const kept = (await history())[0]
      check('an interrupt ends the sound and the rest of the reply', Date.now() - t0 < 2500 && !/proud ever since/.test(kept.reply) && kept.reply.length > 10, `sound closed ${Date.now() - t0 - 400} ms after the interrupt, ${sound.body.length} bytes; kept "${kept.reply.slice(0, 60)}"`)
      check('nothing is queued after an interrupt', !(await queued()).some((c) => c.type === 'say' || c.type === 'listen'))
    }

    console.log('\nMuted')
    await api('PUT', '/api/settings/sound', { muted: true })
    r = await sayToRobot('what time is it')
    check('a muted robot gets words on its chest, no sound', r.reply.audio === null && (await queued()).some((c) => c.type === 'matrix'))
  } catch (error) {
    check('the check ran to the end', false, error.message)
    if (process.env.DEBUG) console.log(portalLog)
  } finally {
    if (results.some((x) => !x.ok) && portalLog.trim()) console.log(`\nPortal output:\n${portalLog.split('\n').slice(-25).join('\n')}`)
    await stop()
  }
  const failed = results.filter((x) => !x.ok).length
  console.log(`\n${results.length - failed} of ${results.length} checks passed.`)
  process.exit(failed ? 1 : 0)
}

main()
