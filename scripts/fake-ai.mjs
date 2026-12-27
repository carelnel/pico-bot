// A stand-in for Claude and OpenAI, for testing the conversation code without a key or the internet.
// It speaks the three shapes the portal uses, all streamed the way the real services stream:
//   POST /v1/messages          (Anthropic Messages)
//   POST /v1/responses         (OpenAI Responses)
//   POST /v1/chat/completions  (OpenAI-compatible servers such as LM Studio)
//   POST /api/chat             (Ollama's own, with /api/version and /api/tags, when started with `ollama`)
// It is not clever: it answers from a few rules, slowly enough to see the streaming work.
//
//   node scripts/fake-ai.mjs [port]
//
// Asked with the web search tool it "searches" and answers about the rugby ("pause" makes it stop
// half way once, "nowhere to be found" finds nothing). It also writes quiz questions and stories and
// plays twenty questions (it always ends up guessing a piano).
//
// Things to say to it:  "overloaded" (answers 529/503), "refuse" (declines), "bad format" (breaks
// the reply format once), "drop" (cuts the connection half way), "slowly" (writes at a real model's speed). An API key of "bad" is refused.
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** What the stand-in says back: the reply object, or plain text for jobs without a reply format. */
export function think(heard, { system = '', json = true, past = '' } = {}) {
  const t = heard.toLowerCase()
  if (!json) {
    // Jobs for the games: quiz questions, a story, twenty questions.
    if (/multiple-choice quiz questions/.test(system)) {
      const subject = /Subject: (.+)/.exec(heard)?.[1] ?? 'things'
      return Array.from({ length: 11 }, (_, i) => `Question ${i + 1} about ${subject}, which is right? | Right ${i + 1} | Wrong ${i + 1} | Other ${i + 1}`).join('\n')
    }
    if (/You write very short stories/.test(system)) {
      const about = /A story about: (.+)/.exec(heard)?.[1] ?? 'a robot'
      if (/nothing at all/.test(about)) return 'I would rather not.'
      return [`TITLE: The Tale of ${about.replace(/^(a|an|the) /, '').replace(/\b\w/g, (c) => c.toUpperCase())}`, `[happy] Once there was ${about}.`, '[surprised] One day something odd happened.', '[scared storm] It was a dark and windy night.', '[thinking] What to do?', '[excited cheer] Then it had an idea!', '[love star] And everything turned out well.'].join('\n')
    }
    if (/conversations between two small desk robots/.test(system)) {
      const about = /They talk about: (.+)/.exec(heard)?.[1]
      if (!about) return 'I would rather not.'
      return [`A: [happy wave] Hey Botje, have you heard about ${about}?`, `B: [thinking] ${about.replace(/^./, (c) => c.toUpperCase())}? Only good things.`, 'A: [excited cheer] Then we agree on something.', 'B: [surprised] That has never happened before!', 'A: [wink] Don\'t get used to it.'].join('\n')
    }
    if (/You are playing twenty questions\. The other player/.test(system)) {
      const asked = (heard.match(/^\d+\. /gm) ?? []).length
      return asked === 0 ? 'ASK: Is it bigger than a breadbox?' : asked === 1 ? 'ASK: Does it have keys?' : 'GUESS: a piano'
    }
    if (/the secret thing is: /.test(system)) {
      const secret = /the secret thing is: (.+?)\.\n/.exec(system)?.[1] ?? ''
      if (secret && t.includes(secret.replace(/^(a|an|the) /, ''))) return 'correct'
      return /\?/.test(heard) || /^(is|does|can|do|would|has|was) /.test(t) ? (/shiny|heavy/.test(t) ? 'Sometimes.' : 'no') : 'unclear'
    }
    // The diary job.
    if (/nothing much|^test$/.test(t)) return 'nothing'
    const topic = /interview/.test(t) ? 'was nervous about a job interview on Friday' : /holiday|trip/.test(t) ? 'is planning a trip' : 'chatted about their day'
    return `The owner ${topic}.`
  }
  const reply = { expression: 'happy', gesture: 'none', chest: 'speaking', screen: '', actions: [], say: '' }
  const knows = (word) => new RegExp(`^- .*${word}`, 'im').test(system)
  if (/my sister(?:'s| is) (?:called |named )?(\w+)/.test(t)) {
    const name = /my sister(?:'s| is) (?:called |named )?(\w+)/.exec(t)[1]
    reply.actions.push({ type: 'remember', text: `Their sister is called ${name[0].toUpperCase()}${name.slice(1)}.`, when: '', minutes: 0 })
    reply.say = `${name[0].toUpperCase()}${name.slice(1)}, that's a lovely name. Does she live nearby?`
    reply.expression = 'love'
  } else if (/what(?:'s| is) my sister(?:'s)? (?:called|name)|who is my sister/.test(t)) {
    const m = /sister is called (\w+)/i.exec(system)
    reply.say = m ? `Your sister is ${m[1]}. I remembered!` : 'Hmm, you haven\'t told me about your sister yet.'
    reply.expression = m ? 'excited' : 'confused'
  } else if (/(dentist|doctor).*(sort|deal|get rid|don'?t need)|(sort|deal|get rid|don'?t need).*(dentist|doctor)/.test(t)) {
    reply.actions.push({ type: 'do', text: `cancel the reminder about the ${/dentist/.test(t) ? 'dentist' : 'doctor'}`, when: '', minutes: 0 })
    reply.say = ''
  } else if (/too dark in the (\w+)/.test(t)) {
    // Only when it was told about the house.
    if (system.includes('# The house')) reply.actions.push({ type: 'do', text: `turn on the ${/too dark in the (\w+)/.exec(t)[1]} lights`, when: '', minutes: 0 })
    else reply.say = 'Then I would find a torch.'
  } else if (/let the car in/.test(t)) {
    reply.actions.push({ type: 'do', text: 'open the garage door', when: '', minutes: 0 })
  } else if (/wake me|get me up/.test(t)) {
    reply.actions.push({ type: 'alarm', text: '', when: '', minutes: 480 })
    reply.say = 'Alarm set. Sleep well.'
    reply.chest = 'alarm'
  } else if (/forget.*sister|not my sister/.test(t)) {
    reply.actions.push({ type: 'forget', text: 'sister', when: '', minutes: 0 })
    reply.say = 'Okay, forgotten.'
  } else if (/yesterday|last time|earlier this week/.test(t)) {
    const m = /^- (\d{4}-\d\d-\d\d): (.+)$/m.exec(system.split('# Your diary')[1] ?? '')
    reply.say = m ? `Last time? My diary says: ${m[2]}` : 'I don\'t have anything in my diary yet.'
  } else if (/who won|new audiobook|latest news|look (it|that) up|price of|opening hours/.test(t)) {
    if (/can't look things up/.test(system)) reply.say = 'I can\'t look that up, sorry.'
    else {
      reply.actions.push({ type: 'look_up', text: heard.trim(), when: '', minutes: 0 })
      reply.say = 'Let me check.'
      reply.expression = 'thinking'
    }
  } else if (/what is the book/.test(t)) {
    // A follow-up: answered from what was said before, if the names are in it.
    const names = ['The Long Tide', 'Quiet Harbour', '1984'].filter((name) => past.includes(name))
    reply.say = names.length ? `*${names[0]}*. Or *${names[1]}*, if you like it calm.` : 'Oops, I dropped the titles.'
  } else if (/firmware|which release/.test(t)) {
    // Asked in a way no built-in command knows: answered from the facts it was given.
    const v = /version (\d+\.\d+\.\d+)/.exec(system.split('# Facts about yourself')[1] ?? '')
    reply.say = v ? `That would be ${v[1].split('.').join(' point ')}, as far as I know.` : 'No idea, sorry.'
    reply.screen = 'version'
  } else if (/everest/.test(t)) {
    reply.say = 'It is eight thousand eight hundred and forty-nine metres high. Quite a climb.'
    reply.screen = '8,849 m'
  } else if (/story|\blong\b/.test(t)) {
    reply.say = 'Once there was a very small screw who lived at the bottom of a drawer. Every day it dreamed of holding something together. One morning a hand came down and picked it up. It went into a robot, right behind the left eye, and it has been proud ever since.'
    reply.chest = 'sparkle'
  } else if (/rain|weather/.test(t)) {
    reply.say = 'It looks like rain later, so take an umbrella. I like the sound of it on the window.'
    reply.expression = 'neutral'
  } else {
    reply.say = `Hmm, "${heard.slice(0, 60)}". That's a good one to think about. I reckon the answer is forty-two, give or take.${knows('sister') ? ' Say hi to your sister for me.' : ''}`
    reply.expression = 'neutral'
  }
  return JSON.stringify(reply)
}

/** Cuts text into the small pieces a stream arrives in. */
const pieces = (text, size = 14) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g')) ?? []
const tokens = (text) => Math.ceil(text.length / 4)

export function startFakeAi(port = 0, { thinkMs = 350, pieceMs = 25, log = false, ollama = false } = {}) {
  const seenPrefixes = new Set()
  const state = { calls: [], brokeFormat: false }
  const usualPieceMs = pieceMs
  const server = createServer(async (req, res) => {
    pieceMs = usualPieceMs
    if (ollama && req.url === '/api/version') return res.end(JSON.stringify({ version: '0.40.0' }))
    if (ollama && req.url === '/api/tags') {
      return res.end(JSON.stringify({ models: [
        { name: 'gemma4:e4b', size: 6_600_000_000, capabilities: ['completion', 'thinking'] },
        { name: 'big-one:cloud', size: 300, capabilities: ['completion'], remote_host: 'https://ollama.com' },
        { name: 'nomic-embed-text:latest', size: 270_000_000, capabilities: ['embedding'] },
      ] }))
    }
    let raw = ''
    for await (const chunk of req) raw += chunk
    let body = {}
    try {
      body = JSON.parse(raw || '{}')
    } catch {
      /* not JSON */
    }
    const key = (req.headers['x-api-key'] ?? String(req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')).toString()
    const kind = req.url.includes('/messages') ? 'anthropic' : req.url.includes('/responses') ? 'responses' : req.url.includes('/chat/completions') ? 'chat' : ollama && req.url === '/api/chat' ? 'ollama' : ''
    const fail = (status, type, message) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(kind === 'anthropic' ? { type: 'error', error: { type, message } } : { error: { type, message } }))
    }
    if (!kind) return fail(404, 'not_found_error', 'No such route on the stand-in AI.')
    if (kind === 'ollama') {
      if (body.model !== 'gemma4:e4b') return res.writeHead(404).end(JSON.stringify({ error: `model '${body.model}' not found` }))
      // Only to load the model.
      if (!body.messages?.length) {
        state.loaded = body
        return res.end(JSON.stringify({ model: body.model, message: { role: 'assistant', content: '' }, done: true, done_reason: 'load' }))
      }
    }
    if (key === 'bad') return fail(401, 'authentication_error', 'invalid x-api-key')

    const system = kind === 'anthropic' ? (Array.isArray(body.system) ? body.system.map((b) => b.text).join('\n\n') : String(body.system ?? '')) : kind === 'responses' ? String(body.instructions ?? '') : String(body.messages?.find((m) => m.role === 'system')?.content ?? '')
    const turns = (kind === 'responses' ? body.input : body.messages)?.filter((m) => m.role !== 'system') ?? []
    const last = turns.at(-1)
    const heard = typeof last?.content === 'string' ? last.content : (last?.content ?? []).map((b) => b.text ?? '').join('')
    const searching = (body.tools ?? []).some((tool) => /^web_search/.test(tool.type ?? ''))
    const json = kind === 'anthropic' ? Boolean(body.output_config?.format) : kind === 'responses' ? Boolean(body.text?.format) : kind === 'ollama' ? Boolean(body.format) : Boolean(body.response_format)
    const stablePrefix = kind === 'anthropic' && Array.isArray(body.system) ? body.system.filter((b) => b.cache_control).map((b) => b.text).join('') : system.slice(0, 2000)
    const cached = seenPrefixes.has(`${kind}:${body.model}:${stablePrefix}`)
    seenPrefixes.add(`${kind}:${body.model}:${stablePrefix}`)
    state.calls.push({ kind, model: body.model, heard, json, cached, turns: turns.length, system, effort: body.output_config?.effort ?? body.reasoning?.effort, fallbacks: body.fallbacks, stream: body.stream, searching, tools: body.tools, body, key })
    if (log) console.log(`[fake-ai] ${kind} ${body.model} "${heard.slice(0, 50)}"${cached ? ' (cached)' : ''}`)

    if (json && /overloaded/i.test(heard)) return fail(kind === 'anthropic' ? 529 : 503, 'overloaded_error', 'Overloaded')
    const refuse = json && /\brefuse\b/i.test(heard)
    // Titles in italics and links, the way real models write them whatever they are told.
    const found = /nowhere to be found/i.test(heard) ? '' : /new audiobook/i.test(heard) ? 'Copy that: *The Long Tide* arrived May fifth. *Quiet Harbour* is also at four point eight, and [1984](https://example.com/b_(novel)) came back in 2026. It won a prize.' : 'The Springboks won, thirty-one to twelve [1]. It was played in Cape Town last night.'
    let text = searching ? found : refuse ? '' : think(heard, { system, json, past: turns.slice(0, -1).map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n') })
    let stop = 'end_turn'
    if (json && /bad format/i.test(heard) && !state.brokeFormat) {
      // Once: stop without a usable answer, as the newest models occasionally do.
      state.brokeFormat = true
      text = ''
      stop = 'schema_enforcement_failed'
    }
    const stableTokens = tokens(stablePrefix)
    const inputTokens = tokens(system) + turns.reduce((n, m) => n + tokens(typeof m.content === 'string' ? m.content : ''), 0)
    const outputTokens = Math.max(1, tokens(text))
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' })
    const send = (event, data) => res.write(`${kind === 'chat' ? '' : `event: ${event}\n`}data: ${JSON.stringify(data)}\n\n`)
    await sleep(thinkMs)
    const drop = json && /\bdrop\b/i.test(heard)
    // "Slowly": at about the speed a real model writes (some forty tokens a second).
    if (json && /\bslowly\b/i.test(heard)) pieceMs = 90

    if (kind === 'anthropic') {
      const usage = { input_tokens: cached ? inputTokens - stableTokens : kind === 'anthropic' && stableTokens ? inputTokens - stableTokens : inputTokens, cache_creation_input_tokens: cached ? 0 : stableTokens, cache_read_input_tokens: cached ? stableTokens : 0, output_tokens: 1 }
      send('message_start', { type: 'message_start', message: { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } })
      if (refuse) {
        send('message_delta', { type: 'message_delta', delta: { stop_reason: 'refusal', stop_sequence: null }, usage: { output_tokens: 1 } })
        send('message_stop', { type: 'message_stop' })
        return res.end()
      }
      if (searching) {
        // A web search: the search and its results come first, as blocks of their own, then the answer.
        // Asked to "pause", it stops after the search once and carries on when sent back.
        const resumed = turns.at(-1)?.role === 'assistant'
        if (!resumed) {
          send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: {} } })
          send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ query: heard.slice(0, 80) }) } })
          send('content_block_stop', { type: 'content_block_stop', index: 0 })
          await sleep(thinkMs * 3)
          send('content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', url: 'https://example.com/rugby', title: 'Rugby results', encrypted_content: 'x', page_age: null }] } })
          send('content_block_stop', { type: 'content_block_stop', index: 1 })
          if (/pause/i.test(heard)) {
            send('message_delta', { type: 'message_delta', delta: { stop_reason: 'pause_turn', stop_sequence: null }, usage: { output_tokens: 5, server_tool_use: { web_search_requests: 1 } } })
            send('message_stop', { type: 'message_stop' })
            return res.end()
          }
        }
        const at = resumed ? 0 : 2
        send('content_block_start', { type: 'content_block_start', index: at, content_block: { type: 'text', text: '' } })
        for (const piece of pieces(text)) {
          send('content_block_delta', { type: 'content_block_delta', index: at, delta: { type: 'text_delta', text: piece } })
          await sleep(pieceMs)
        }
        send('content_block_stop', { type: 'content_block_stop', index: at })
        send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: outputTokens, server_tool_use: { web_search_requests: resumed ? 0 : 1 } } })
        send('message_stop', { type: 'message_stop' })
        return res.end()
      }
      send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
      for (const [i, piece] of pieces(text).entries()) {
        if (drop && i === 6) return res.destroy()
        send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: piece } })
        await sleep(pieceMs)
      }
      send('content_block_stop', { type: 'content_block_stop', index: 0 })
      send('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: outputTokens } })
      send('message_stop', { type: 'message_stop' })
      return res.end()
    }

    if (kind === 'responses') {
      send('response.created', { type: 'response.created', response: { id: 'resp_1', model: body.model, status: 'in_progress' } })
      if (refuse) send('response.refusal.done', { type: 'response.refusal.done', refusal: 'I can\'t help with that.' })
      if (searching) {
        await sleep(thinkMs * 3)
        send('response.web_search_call.completed', { type: 'response.web_search_call.completed', output_index: 0, item_id: 'ws_1' })
      }
      for (const [i, piece] of pieces(text).entries()) {
        if (drop && i === 6) return res.destroy()
        send('response.output_text.delta', { type: 'response.output_text.delta', output_index: 0, content_index: 0, delta: piece })
        await sleep(pieceMs)
      }
      send('response.output_text.done', { type: 'response.output_text.done', text })
      send('response.completed', { type: 'response.completed', response: { id: 'resp_1', model: body.model, status: 'completed', usage: { input_tokens: inputTokens, input_tokens_details: { cached_tokens: cached ? stableTokens : 0 }, output_tokens: outputTokens, total_tokens: inputTokens + outputTokens } } })
      return res.end()
    }

    if (kind === 'ollama') {
      const line = (data) => res.write(`${JSON.stringify({ model: body.model, ...data })}\n`)
      for (const piece of pieces(text)) {
        line({ message: { role: 'assistant', content: piece }, done: false })
        await sleep(pieceMs)
      }
      line({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: inputTokens, eval_count: outputTokens })
      return res.end()
    }

    for (const piece of pieces(text)) {
      send('', { id: 'chatcmpl_1', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] })
      await sleep(pieceMs)
    }
    send('', { id: 'chatcmpl_1', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
    send('', { id: 'chatcmpl_1', object: 'chat.completion.chunk', model: body.model, choices: [], usage: { prompt_tokens: inputTokens, completion_tokens: outputTokens, prompt_tokens_details: { cached_tokens: 0 } } })
    res.write('data: [DONE]\n\n')
    res.end()
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ port: server.address().port, state, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r) }) })))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { port } = await startFakeAi(Number(process.argv[2]) || 8099, { log: true })
  console.log(`Stand-in AI listening on http://127.0.0.1:${port}`)
  console.log(`Start the portal with ANTHROPIC_BASE_URL=http://127.0.0.1:${port} ANTHROPIC_API_KEY=test (or OPENAI_BASE_URL=http://127.0.0.1:${port}/v1 OPENAI_API_KEY=test).`)
}
