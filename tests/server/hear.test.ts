import './setup'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
// @ts-expect-error a plain script, shared with the checks in scripts/
import { acceptWebSocket } from '../../scripts/ws-standin.mjs'
import { hearLive } from '../../server/utils/speech'

// A stand-in speech service: /hear says "end" once it has had `endAfter` bytes of sound, and then
// the words; /stt (the old way: the whole recording at once) answers with what it was given.
interface StandIn { url: string; asked: string; heardBytes: number; sttCalls: number; close: () => void }
const open: StandIn[] = []
async function speech(opts: { hear?: boolean; endAfter?: number; text?: string; dropAfterEnd?: boolean; voice?: boolean } = {}): Promise<StandIn> {
  const state: StandIn = { url: '', asked: '', heardBytes: 0, sttCalls: 0, close: () => {} }
  const server = createServer(async (req, res) => {
    let size = 0
    for await (const chunk of req) size += (chunk as Buffer).length
    state.sttCalls += 1
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ text: `whole recording of ${size - 44} bytes` }))
  })
  server.on('upgrade', (req, socket) => {
    if (opts.hear === false || !req.url?.startsWith('/hear')) return socket.destroy()
    state.asked = req.url
    const peer = acceptWebSocket(req, socket)
    let ended = false
    peer.send(JSON.stringify({ event: 'ready' }))
    const say = () => {
      if (opts.dropAfterEnd) return socket.destroy()
      peer.send(JSON.stringify({ event: 'text', text: opts.text ?? 'what time is it', speech: opts.voice }))
      peer.close()
    }
    peer.onMessage = (data: Buffer | string, binary: boolean) => {
      if (!binary) {
        if (!ended && JSON.parse(String(data)).type === 'end') say()
        return
      }
      if (!state.heardBytes && opts.voice) peer.send(JSON.stringify({ event: 'speech' }))
      state.heardBytes += (data as Buffer).length
      if (!ended && opts.endAfter && state.heardBytes >= opts.endAfter) {
        ended = true
        peer.send(JSON.stringify({ event: 'end', speech: opts.voice }))
        setTimeout(say, 30)
      }
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  state.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  state.close = () => server.closeAllConnections?.() ?? server.close()
  process.env.SPEECH_URL = state.url
  open.push(state)
  return state
}
afterEach(() => {
  for (const s of open.splice(0)) s.close()
})

/** A recording that arrives the way a microphone makes it: a piece every few milliseconds. */
async function* recording(pieces: number, size = 2048, everyMs = 5, onPiece?: (n: number) => void) {
  for (let i = 0; i < pieces; i++) {
    await new Promise((r) => setTimeout(r, everyMs))
    onPiece?.(i)
    yield Buffer.alloc(size, 1)
  }
}

describe('hearing a recording while it arrives', () => {
  it('knows the words, and says so, before the recording is over', async () => {
    const service = await speech({ endAfter: 10 * 2048 })
    let arrived = 0
    let toldAt = -1
    let wordsAt = -1
    const hearing = hearLive(recording(60, 2048, 5, (n) => { arrived = n }), { sampleRate: 16000, onEnd: () => { toldAt = arrived } })
    void hearing.text.then(() => { wordsAt = arrived })
    expect(await hearing.text).toBe('what time is it')
    expect(await hearing.done).toBe(60 * 2048)
    expect(toldAt).toBeGreaterThan(5)
    expect(toldAt).toBeLessThan(40)
    expect(wordsAt).toBeLessThan(55)
    // Nothing more is passed on once the service has heard enough, and the old way is not used.
    expect(service.heardBytes).toBeLessThan(50 * 2048)
    expect(service.sttCalls).toBe(0)
  })

  it('hands over what there is when the recording ends before the speaker does', async () => {
    const service = await speech({ text: 'tell me a very long story' })
    let told = false
    const hearing = hearLive(recording(20), { sampleRate: 16000, onEnd: () => { told = true } })
    expect(await hearing.text).toBe('tell me a very long story')
    expect(told).toBe(false)
    expect(service.heardBytes).toBe(20 * 2048)
  })

  it('falls back to the whole recording with a speech service that cannot listen along', async () => {
    const service = await speech({ hear: false })
    const hearing = hearLive(recording(20), { sampleRate: 16000 })
    expect(await hearing.text).toBe(`whole recording of ${20 * 2048} bytes`)
    expect(service.sttCalls).toBe(1)
  })

  it('without a service that listens along, calls a recording over at the length it always had', async () => {
    await speech({ hear: false })
    let toldAt = -1
    let arrived = 0
    // Five seconds is 160 000 bytes; this one would go on for more than twice that.
    const hearing = hearLive(recording(200, 2048, 1, (n) => { arrived = n }), { sampleRate: 16000, onEnd: () => { toldAt = arrived } })
    await hearing.done
    expect(toldAt).toBeGreaterThanOrEqual(78)
    expect(toldAt).toBeLessThan(90)
  })

  it('falls back when the speech service goes away after saying it heard enough', async () => {
    const service = await speech({ endAfter: 5 * 2048, dropAfterEnd: true })
    const hearing = hearLive(recording(20), { sampleRate: 16000 })
    expect(await hearing.text).toBe(`whole recording of ${20 * 2048} bytes`)
    expect(service.sttCalls).toBe(1)
  })

  it('uses the old way for a microphone that is not at 16 kHz, and hears nothing in next to nothing', async () => {
    const service = await speech({ endAfter: 2048 })
    expect(await hearLive(recording(20), { sampleRate: 8000 }).text).toBe(`whole recording of ${20 * 2048} bytes`)
    expect(service.heardBytes).toBe(0)
    expect(await hearLive(recording(1, 1000), { sampleRate: 16000 }).text).toBe('')
  })

  it('knows whether anybody spoke at all, when the speech service says so', async () => {
    for (const [voice, text] of [[true, 'hello'], [false, ''], [undefined, 'hello']] as const) {
      await speech({ endAfter: 4 * 2048, voice, text })
      let atEnd: boolean | undefined | null = null
      const hearing = hearLive(recording(20), { sampleRate: 16000, onEnd: () => { atEnd = hearing.spoke() } })
      expect(hearing.spoke()).toBeUndefined()
      expect(await hearing.text).toBe(text)
      expect(atEnd).toBe(voice)
      expect(hearing.spoke()).toBe(voice)
    }
    // Ended by hand: a voice that was heard on the way is known at once.
    await speech({ voice: true })
    const hearing = hearLive(recording(20), { sampleRate: 16000 })
    await hearing.done
    expect(hearing.spoke()).toBe(true)
  })

  it('asks for the pause the owner chose for this robot', async () => {
    const { updateSection } = await import('../../server/utils/settings')
    const service = await speech({ endAfter: 4 * 2048 })
    await hearLive(recording(8), { sampleRate: 16000 }).text
    expect(new URL(service.asked, service.url).searchParams.get('quiet')).toBe('1')
    updateSection('voice', { pauseSeconds: 2.2 })
    await hearLive(recording(8), { sampleRate: 16000 }).text
    expect(new URL(service.asked, service.url).searchParams.get('quiet')).toBe('2.2')
  })
})
