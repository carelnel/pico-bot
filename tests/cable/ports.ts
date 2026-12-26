// Pretend USB ports for the cable tests: one with a real MicroPython behind it (board.py), one with
// the chip's own loader, which speaks the protocol of Espressif's flasher.
import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import type { CablePort } from '../../app/lib/cable/line'

const here = dirname(fileURLToPath(import.meta.url))

/** A port as the browser shows it: the same rules about opening, closing and locked streams. */
export abstract class PretendPort implements CablePort {
  readable: ReadableStream<Uint8Array> | null = null
  writable: WritableStream<Uint8Array> | null = null
  opened = 0
  /** Unplugged: it can't be opened any more. */
  gone = false
  private control: ReadableStreamDefaultController<Uint8Array> | null = null

  constructor(protected usb: { usbVendorId?: number; usbProductId?: number }) {}
  getInfo() {
    return this.usb
  }
  async open(options: { baudRate: number }): Promise<void> {
    if (this.readable) throw new DOMException('The port is already open.', 'InvalidStateError')
    if (this.gone) throw new DOMException('Failed to open serial port.', 'NetworkError')
    this.opened++
    this.readable = new ReadableStream<Uint8Array>({ start: (c) => void (this.control = c), cancel: () => void (this.control = null) }, { highWaterMark: 1024 })
    this.writable = new WritableStream<Uint8Array>({ write: (bytes) => this.sent(bytes) })
    await this.began(options.baudRate)
  }
  async close(): Promise<void> {
    if (!this.readable) throw new DOMException('The port is already closed.', 'InvalidStateError')
    if (this.readable.locked || this.writable!.locked) throw new TypeError('Cannot cancel a locked stream')
    this.readable = this.writable = this.control = null
    await this.ended()
  }
  async setSignals(_signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void> {}
  protected answer(bytes: Uint8Array): void {
    this.control?.enqueue(bytes)
  }
  /** The board goes away by itself. */
  vanish(): void {
    if (this.gone) return
    this.gone = true
    this.control?.error(new DOMException('The device has been lost.', 'NetworkError'))
    this.control = null
    this.onVanish?.()
  }
  onVanish: (() => void) | null = null
  protected abstract sent(bytes: Uint8Array): void | Promise<void>
  protected began(_baud: number): void | Promise<void> {}
  protected ended(): void | Promise<void> {}
}

/** A board with MicroPython on it. Its files are the ones in `folder`. */
export class BoardPort extends PretendPort {
  private child: ChildProcessWithoutNullStreams | null = null
  /** What it says it is: the MicroPython behind it runs on this computer, and would say so. */
  constructor(private micropython: string, private folder: string, private as: { platform: string; machine: string } = { platform: 'esp32', machine: 'Generic ESP32S3 module with Octal-SPIRAM with ESP32S3' }, private stubs = join(here, 'stubs')) {
    super({ usbVendorId: 0x303a, usbProductId: 0x4001 })
  }
  /** Switches it on, if it isn't yet. It keeps running while the port is closed. */
  plug(): this {
    if (this.child) return this
    const child = spawn('python3', [join(here, 'board.py'), this.micropython, this.folder, this.stubs])
    this.child = child
    child.stdout.on('data', (d: Buffer) => this.answer(new Uint8Array(this.disguise(d))))
    child.stderr.on('data', (d: Buffer) => console.error(String(d)))
    child.stdin.on('error', () => {})
    child.on('close', () => this.vanish())
    return this
  }
  private disguise(d: Buffer): Buffer {
    const text = d.toString('latin1')
    return text.includes('"platform": "linux"') ? Buffer.from(text.replace('"platform": "linux"', `"platform": "${this.as.platform}"`).replace(/"machine": "[^"]*"/, `"machine": "${this.as.machine}"`), 'latin1') : d
  }
  protected override began() {
    this.plug()
  }
  protected sent(bytes: Uint8Array): Promise<void> {
    return new Promise((done) => this.child!.stdin.write(bytes, () => done()))
  }
  unplug(): void {
    this.child?.kill('SIGKILL')
  }
}

const CHIP_OK = [0, 0]
/** An ESP32-S3 waiting to be flashed, over its own USB port. What is written lands in `flash`. */
export class ChipPort extends PretendPort {
  flash = Buffer.alloc(16 * 1024 * 1024, 0xff)
  erased = 0
  /** Everything it was asked, by number, and what was written to its switches. */
  asked: number[] = []
  registers = new Map<number, number>()
  /** Damages what arrives. */
  spoil = false
  /** Goes away after so many blocks. */
  quitAfter = Infinity
  private frame: number[] | null = null
  private escaped = false
  private zipped: Buffer[] = []
  private size = 0
  private at = 0
  private chip: number
  /** `byHand`: BOOT was held, so an ordinary restart leaves it waiting. */
  constructor(options: { byHand?: boolean; chip?: number } = {}) {
    super({ usbVendorId: 0x303a, usbProductId: 0x1001 })
    this.chip = options.chip ?? 9
    this.registers.set(0x60004038, options.byHand ? 0 : 8)
  }
  /** Called when it starts what was written. */
  onRestart: ((how: 'watchdog' | 'line') => void) | null = null
  private rts = false
  override async setSignals(s: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void> {
    if (s.requestToSend !== undefined) {
      if (this.rts && !s.requestToSend && this.asked.includes(0x13)) this.onRestart?.('line')
      this.rts = s.requestToSend
    }
  }
  protected sent(bytes: Uint8Array): void {
    for (const b of bytes) {
      if (b === 0xc0) {
        if (this.frame?.length) this.request(Buffer.from(this.frame))
        this.frame = this.frame?.length ? null : []
      } else if (this.frame) {
        if (this.escaped) {
          this.frame.push(b === 0xdc ? 0xc0 : 0xdb)
          this.escaped = false
        } else if (b === 0xdb) this.escaped = true
        else this.frame.push(b)
      }
    }
  }
  private say(packet: number[] | Buffer): void {
    const out = [0xc0]
    for (const b of packet) out.push(...(b === 0xc0 ? [0xdb, 0xdc] : b === 0xdb ? [0xdb, 0xdd] : [b]))
    out.push(0xc0)
    this.answer(Uint8Array.from(out))
  }
  private reply(op: number, value: number, data: number[] = []): void {
    const body = Buffer.from([...data, ...CHIP_OK])
    const head = Buffer.alloc(8)
    head[0] = 1
    head[1] = op
    head.writeUInt16LE(body.length, 2)
    head.writeUInt32LE(value >>> 0, 4)
    this.say(Buffer.concat([head, body]))
  }
  private request(p: Buffer): void {
    if (p[0] !== 0) return
    const op = p[1]!
    const data = p.subarray(8)
    this.asked.push(op)
    if (op === 0x08) {
      for (let i = 0; i < 8; i++) this.reply(op, 0x20120707)
    } else if (op === 0x14) this.reply(op, 0, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, this.chip, 0, 0, 0, 0, 0, 0, 0])
    else if (op === 0x0a) this.reply(op, this.registers.get(data.readUInt32LE(0)) ?? 0)
    else if (op === 0x09) {
      const [where, value, mask] = [data.readUInt32LE(0), data.readUInt32LE(4), data.readUInt32LE(8)]
      this.registers.set(where, (((this.registers.get(where) ?? 0) & ~mask) | (value & mask)) >>> 0)
      // A command for the memory chip is done at once; the only one that is asked for is "who are you".
      if (where === 0x60002000 && value & (1 << 18)) {
        this.registers.set(where, 0)
        this.registers.set(0x60002058, 0x1840c8)
      }
      this.reply(op, 0)
      if (where === 0x60008098 && value >>> 31) this.onRestart?.('watchdog')
    } else if (op === 0x06) {
      this.reply(op, 0)
      this.say(Buffer.from('OHAI'))
    } else if (op === 0xd0) {
      this.flash.fill(0xff)
      this.erased++
      this.reply(op, 0)
    } else if (op === 0x10) {
      this.size = data.readUInt32LE(0)
      this.at = data.readUInt32LE(12)
      this.zipped = []
      this.reply(op, 0)
    } else if (op === 0x11) {
      this.zipped.push(Buffer.from(data.subarray(16)))
      if (this.zipped.length >= this.quitAfter) return this.vanish()
      this.reply(op, 0)
    } else if (op === 0x13) {
      const whole = inflateSync(Buffer.concat(this.zipped))
      if (this.spoil) whole[1000]! ^= 1
      whole.copy(this.flash, this.at)
      const [from, length] = [data.readUInt32LE(0), data.readUInt32LE(4)]
      this.reply(op, 0, [...createHash('md5').update(this.flash.subarray(from, from + Math.min(length, this.size))).digest()])
    } else this.reply(op, 0)
  }
}

/** Something with the shape of a MicroPython file for these boards. */
export function pretendImage(chip = 9): Uint8Array {
  const image = Buffer.alloc(300_000)
  for (let i = 0; i < image.length; i++) image[i] = (i * 7 + (i >> 8)) & 0xff
  image[0] = 0xe9
  image[12] = chip
  image[13] = 0
  image[0x8000] = 0xaa
  image[0x8001] = 0x50
  image[0x10000] = 0xe9
  image.write('Generic ESP32S3 module with Octal-SPIRAM', 0x20000)
  return new Uint8Array(image)
}
