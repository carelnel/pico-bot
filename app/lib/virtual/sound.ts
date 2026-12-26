// The virtual robot's speaker and microphone: this computer's. The robot's sound is raw 16-bit
// samples (what the board pours into its amplifier), played here as it arrives; the microphone is
// handed over at 16 kHz, the rate the board records at.
import type { ChimeNote } from '~~/shared/startup'
import { CHIME_RATE, chime, renderNotes } from '~~/shared/startup'
import type { Playback, VirtualSound } from './engine'

const RATE = 16000

/**
 * Brings sound from the microphone's own rate (44.1 or 48 kHz) down to 16 kHz, piece by piece.
 * Each output sample is the average of the input it covers, which is filter enough for speech.
 */
export function downsampler(fromRate: number, toRate = RATE) {
  const step = fromRate / toRate
  let at = 0 // how far into the current output sample we are, in input samples
  let sum = 0
  let n = 0
  return (input: Float32Array): Int16Array => {
    const out = new Int16Array(Math.ceil((input.length + at) / step) + 1)
    let o = 0
    for (let i = 0; i < input.length; i++) {
      sum += input[i]!
      n++
      at++
      if (at >= step) {
        const v = Math.max(-1, Math.min(1, sum / n))
        out[o++] = v < 0 ? v * 32768 : v * 32767
        at -= step
        sum = 0
        n = 0
      }
    }
    return out.subarray(0, o)
  }
}

/** How loud a piece of sound is, 0 to 1. */
export function level(samples: Int16Array): number {
  if (!samples.length) return 0
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += (samples[i]! / 32768) ** 2
  return Math.sqrt(sum / samples.length)
}

const worklet = `class PicoMic extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (channel) this.port.postMessage(channel.slice(0))
    return true
  }
}
registerProcessor('pico-mic', PicoMic)`

export class BrowserSound implements VirtualSound {
  private ctx: AudioContext | null = null
  private permission: PermissionState | 'unknown' = 'unknown'
  private workletReady: Promise<void> | null = null

  constructor() {
    // Whether the microphone was allowed or refused before, without asking again.
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((p) => {
          this.permission = p.state
          p.onchange = () => (this.permission = p.state)
        })
        .catch(() => {})
    }
  }

  /** Browsers only start sound after a click or a key press: call this from one. */
  unlock(): AudioContext {
    this.ctx ??= new AudioContext()
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  /** True while the browser is still holding sound back (the page was reloaded and nothing was clicked yet). */
  get locked(): boolean {
    return !this.ctx || this.ctx.state !== 'running'
  }

  play(body: ReadableStream<Uint8Array>, sampleRate: number, volume: number): Playback {
    const ctx = this.unlock()
    const gain = ctx.createGain()
    gain.gain.value = Math.max(0, Math.min(1, volume / 100))
    gain.connect(ctx.destination)
    const reader = body.getReader()
    const sources = new Set<AudioBufferSourceNode>()
    let stopped = false
    let startedAt = 0 // the context's time when the first sample plays
    let nextAt = 0
    let scheduled = 0 // bytes handed to the speaker
    let finish: (cut: boolean) => void = () => {}
    const done = new Promise<boolean>((resolve) => (finish = resolve))
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

    const pump = async () => {
      let odd: number | null = null // half a sample left over from the piece before
      try {
        while (!stopped) {
          // No more than a second and a half ahead: music then arrives at the speed it is played,
          // and "how much was said" stays close to the truth when it is cut short.
          while (!stopped && nextAt - ctx.currentTime > 1.5) await wait(100)
          if (stopped) break
          const { value, done: ended } = await reader.read()
          if (ended) break
          if (!value?.length) continue
          let bytes = value
          if (odd !== null) {
            bytes = new Uint8Array(value.length + 1)
            bytes[0] = odd
            bytes.set(value, 1)
            odd = null
          }
          if (bytes.length % 2) {
            odd = bytes[bytes.length - 1]!
            bytes = bytes.subarray(0, bytes.length - 1)
          }
          if (!bytes.length) continue
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
          const buffer = ctx.createBuffer(1, bytes.length / 2, sampleRate)
          const channel = buffer.getChannelData(0)
          for (let i = 0; i < channel.length; i++) channel[i] = view.getInt16(i * 2, true) / 32768
          const source = ctx.createBufferSource()
          source.buffer = buffer
          source.connect(gain)
          const at = Math.max(ctx.currentTime + 0.03, nextAt)
          if (!startedAt) startedAt = at
          source.start(at)
          nextAt = at + buffer.duration
          scheduled += bytes.length
          sources.add(source)
          source.onended = () => sources.delete(source)
        }
        // Let what is already on its way to the speaker finish.
        while (!stopped && ctx.currentTime < nextAt) await wait(50)
      } catch {
        // the connection dropped: what was said still counts
      }
      void reader.cancel().catch(() => {})
      gain.disconnect()
      finish(stopped)
    }
    void pump()

    return {
      done,
      played: () => (startedAt ? Math.max(0, Math.min(scheduled, Math.floor((ctx.currentTime - startedAt) * sampleRate) * 2)) : 0),
      stop: () => {
        if (stopped) return
        stopped = true
        for (const s of sources) {
          try {
            s.stop()
          } catch { /* already over */ }
        }
        void reader.cancel().catch(() => {})
      },
    }
  }

  beeps(notes: [number, number][], volume: number): void {
    if (volume <= 0) return
    const ctx = this.unlock()
    let at = ctx.currentTime + 0.02
    for (const [hz, ms] of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      osc.frequency.value = hz
      // The board's beeps are plain square waves; a little softer here, with the clicks taken off.
      const peak = 0.12 * (volume / 100)
      gain.gain.setValueAtTime(0, at)
      gain.gain.linearRampToValueAtTime(peak, at + 0.005)
      gain.gain.setValueAtTime(peak, at + ms / 1000 - 0.01)
      gain.gain.linearRampToValueAtTime(0, at + ms / 1000)
      osc.connect(gain).connect(ctx.destination)
      osc.start(at)
      osc.stop(at + ms / 1000 + 0.01)
      at += ms / 1000 + 0.04
    }
  }

  chime(key: string, volume: number): void {
    this.notes(chime(key)?.notes ?? [], volume)
  }

  notes(notes: ChimeNote[], volume: number): void {
    const samples = renderNotes(notes, volume)
    if (!samples) return
    const ctx = this.unlock()
    const buffer = ctx.createBuffer(1, samples.length, CHIME_RATE)
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start()
  }

  mic(): 'ok' | 'insecure' | 'denied' | 'none' {
    if (typeof window === 'undefined') return 'none'
    // On a page that isn't secure the browser doesn't even offer the microphone.
    if (!window.isSecureContext) return 'insecure'
    if (!navigator.mediaDevices?.getUserMedia) return 'none'
    return this.permission === 'denied' ? 'denied' : 'ok'
  }

  /** Opens the microphone and calls back with 16 kHz samples. The returned function lets go of it. */
  async listen(onChunk: (samples: Int16Array) => void): Promise<() => void> {
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      this.permission = 'granted'
    } catch (error) {
      const name = (error as DOMException).name
      if (name === 'NotAllowedError' || name === 'SecurityError') this.permission = 'denied'
      throw new Error(name === 'NotAllowedError' ? 'The browser was not allowed to use the microphone.' : name === 'NotFoundError' ? 'No microphone was found on this computer.' : `The microphone could not be opened (${name}).`, { cause: error })
    }
    const ctx = this.unlock()
    const down = downsampler(ctx.sampleRate)
    const source = ctx.createMediaStreamSource(stream)
    let node: AudioNode
    if (ctx.audioWorklet) {
      this.workletReady ??= ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([worklet], { type: 'text/javascript' })))
      await this.workletReady
      const tap = new AudioWorkletNode(ctx, 'pico-mic')
      tap.port.onmessage = (m) => onChunk(down(m.data as Float32Array))
      node = tap
    } else {
      // Older browsers.
      const tap = ctx.createScriptProcessor(4096, 1, 1)
      tap.onaudioprocess = (e) => onChunk(down(e.inputBuffer.getChannelData(0)))
      node = tap
    }
    // Through a silent gain to the output: some browsers only run a node that leads somewhere.
    const mute = ctx.createGain()
    mute.gain.value = 0
    source.connect(node)
    node.connect(mute).connect(ctx.destination)
    return () => {
      source.disconnect()
      node.disconnect()
      mute.disconnect()
      for (const track of stream.getTracks()) track.stop()
    }
  }

  async record(seconds: number, keepGoing: () => boolean, onLevel: (level: number) => void, onPiece?: (samples: Int16Array) => void, onOpen?: () => number): Promise<Int16Array> {
    const total = Math.round(seconds * RATE)
    const out = new Int16Array(total)
    let got = 0
    let skip = RATE * 0.1 // the first moment is often a click
    let opened = false
    let end: () => void = () => {}
    const finished = new Promise<void>((resolve) => (end = resolve))
    const close = await this.listen((samples) => {
      if (!opened) {
        // It hears (opening a microphone can take a while): time for its "go ahead", which it doesn't listen to itself.
        opened = true
        skip += ((onOpen?.() ?? 0) * RATE) / 1000
      }
      if (skip > 0) {
        skip -= samples.length
        return
      }
      const take = samples.subarray(0, total - got)
      out.set(take, got)
      got += take.length
      onPiece?.(take.slice())
      onLevel(level(samples))
      if (got >= total || !keepGoing()) end()
    })
    // Should the microphone give nothing at all, this still ends.
    const giveUp = setTimeout(end, seconds * 1000 + 3000)
    const watch = setInterval(() => !keepGoing() && end(), 100)
    await finished
    clearTimeout(giveUp)
    clearInterval(watch)
    close()
    return out.subarray(0, got)
  }
}

/** Waits that keep time while the tab is in the background, where browsers slow ordinary timers down to a crawl. */
export function steadySleep(): { sleep: (ms: number) => Promise<void>; stop: () => void } {
  let waiting: { at: number; done: () => void }[] = []
  let worker: Worker | null = null
  const check = () => {
    const now = Date.now()
    const due = waiting.filter((w) => w.at <= now)
    if (!due.length) return
    waiting = waiting.filter((w) => w.at > now)
    for (const w of due) w.done()
  }
  try {
    worker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 100)'], { type: 'text/javascript' })))
    worker.onmessage = check
  } catch {
    worker = null
  }
  const fallback = worker ? null : setInterval(check, 100)
  return {
    sleep: (ms) => new Promise((done) => {
      const at = Date.now() + ms
      waiting.push({ at, done })
      // In the foreground an ordinary timer is more exact; whichever comes first.
      setTimeout(check, ms + 1)
    }),
    stop: () => {
      worker?.terminate()
      if (fallback) clearInterval(fallback)
      for (const w of waiting.splice(0)) w.done()
    },
  }
}
