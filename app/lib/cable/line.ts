// The USB cable to a board, as a page sees it: a serial port (the browser's Web Serial, Chrome and
// Edge only) with what arrives kept until somebody takes it. No Vue in here and no MicroPython
// either, so the tests can put a pretend port in its place.

/** The parts of the browser's SerialPort that are used. */
export interface CablePort {
  readonly readable: ReadableStream<Uint8Array> | null
  readonly writable: WritableStream<Uint8Array> | null
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>
  close(): Promise<void>
  getInfo(): { usbVendorId?: number; usbProductId?: number }
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>
}

/** Espressif's own USB number. 0x1001 is the chip itself (nothing of ours running yet); MicroPython calls itself 0x4001. */
export const ESPRESSIF = 0x303a
export const CHIP_USB = 0x1001
/** The chip's own USB port, not MicroPython's: a new board, or one that waits to be flashed. */
export const isChipItself = (port: CablePort) => port.getInfo().usbVendorId === ESPRESSIF && port.getInfo().usbProductId === CHIP_USB

export class CableError extends Error {
  constructor(message: string, public readonly kind: 'gone' | 'silent' | 'refused' | 'board' = 'board') {
    super(message)
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
/** Kept while nobody takes it: far more than any answer that is waited for. */
const KEEP = 200_000

export class Line {
  /** What has arrived and not been taken yet, one character for each byte. */
  private box = ''
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private reading: Promise<void> | null = null
  private words = new TextDecoder()
  private bell: (() => void)[] = []
  open = false
  /** Everything that arrives, as text, whoever else is waiting for it. */
  onText: ((text: string) => void) | null = null
  private hushed = false
  /** The board went away by itself: unplugged, or restarted (its USB port goes with it). */
  onGone: (() => void) | null = null

  constructor(readonly port: CablePort) {}

  async start(baudRate = 115200): Promise<void> {
    try {
      await this.port.open({ baudRate, bufferSize: 65536 })
    } catch (error) {
      throw new CableError(`The port could not be opened. Something else is using it, most likely Thonny: close it and try again. (${(error as Error).message})`, 'refused')
    }
    this.open = true
    // MicroPython only talks to a port that says somebody is listening. Both together, so that the
    // little circuit on boards with a separate USB chip doesn't take it for a reset.
    await this.port.setSignals({ dataTerminalReady: true, requestToSend: true }).catch(() => {})
    this.reading = this.read()
  }

  private async read(): Promise<void> {
    while (this.open && this.port.readable) {
      const reader = this.port.readable.getReader()
      this.reader = reader
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (value?.length) this.arrived(value)
        }
        if (this.open) break // it ended by itself: nothing more will come
      } catch (error) {
        // A hiccup on the line gives a fresh stream; a port that is gone doesn't.
        if (['BufferOverrunError', 'FramingError', 'BreakError', 'ParityError'].includes((error as Error).name)) continue
        break
      } finally {
        reader.releaseLock()
        this.reader = null
      }
    }
    if (this.open) {
      this.open = false
      this.ring()
      await this.port.close().catch(() => {})
      this.onGone?.()
    }
  }

  private arrived(bytes: Uint8Array): void {
    let text = ''
    for (const b of bytes) text += String.fromCharCode(b)
    this.box = (this.box + text).slice(-KEEP)
    if (!this.hushed) this.onText?.(this.words.decode(bytes, { stream: true }))
    this.ring()
  }

  private ring(): void {
    const waiting = this.bell
    this.bell = []
    for (const wake of waiting) wake()
  }

  /** Waits until something arrives (or the port goes), for `ms` at most. */
  private news(ms: number): Promise<void> {
    return new Promise((done) => {
      const timer = setTimeout(done, ms)
      this.bell.push(() => {
        clearTimeout(timer)
        done()
      })
    })
  }

  /** While the computer and the board only talk to each other, nobody needs to read it. Switched off, what is waiting is read after all. */
  hush(on: boolean): void {
    if (this.hushed && !on && this.box) this.onText?.(this.words.decode(Uint8Array.from(this.box, (c) => c.charCodeAt(0)), { stream: true }))
    this.hushed = on
  }

  /** Throws away what has arrived. */
  empty(): void {
    this.box = ''
  }

  /** What arrives up to and including `mark`, taken out of the box. */
  async until(mark: string, ms: number): Promise<string> {
    const end = Date.now() + ms
    for (;;) {
      const at = this.box.indexOf(mark)
      if (at >= 0) {
        const got = this.box.slice(0, at + mark.length)
        this.box = this.box.slice(at + mark.length)
        return got
      }
      if (!this.open) throw new CableError('The board disappeared from the cable. Plug it in again, straight into the computer.', 'gone')
      const left = end - Date.now()
      if (left <= 0) throw new CableError('The board stopped answering.', 'silent')
      await this.news(left)
    }
  }

  /** The next `n` bytes. */
  async take(n: number, ms: number): Promise<string> {
    const end = Date.now() + ms
    while (this.box.length < n) {
      if (!this.open) throw new CableError('The board disappeared from the cable. Plug it in again, straight into the computer.', 'gone')
      const left = end - Date.now()
      if (left <= 0) throw new CableError('The board stopped answering.', 'silent')
      await this.news(left)
    }
    const got = this.box.slice(0, n)
    this.box = this.box.slice(n)
    return got
  }

  /** Whether something is waiting to be taken. */
  get waiting(): number {
    return this.box.length
  }

  async write(data: string | Uint8Array): Promise<void> {
    if (!this.open || !this.port.writable) throw new CableError('The board disappeared from the cable. Plug it in again, straight into the computer.', 'gone')
    const writer = this.port.writable.getWriter()
    try {
      const sent = writer.write(typeof data === 'string' ? new TextEncoder().encode(data) : data)
      // A board that hangs takes nothing more, and a write to it would wait for ever.
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([sent, new Promise((_, no) => { timer = setTimeout(() => no(new CableError('The board takes nothing more. Press its RST button and try again.', 'silent')), 10_000) })]).finally(() => clearTimeout(timer))
    } catch (error) {
      if (error instanceof CableError) throw error
      throw new CableError('The board disappeared from the cable. Plug it in again, straight into the computer.', 'gone')
    } finally {
      writer.releaseLock()
    }
  }

  /** Lets go of the port, so that something else (the flasher, Thonny) can have it. */
  async stop(): Promise<void> {
    if (!this.open) return
    this.open = false
    this.ring()
    await this.reader?.cancel().catch(() => {})
    await this.reading?.catch(() => {})
    await sleep(0)
    await this.port.close().catch(() => {})
  }
}
