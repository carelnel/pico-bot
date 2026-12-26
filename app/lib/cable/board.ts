// MicroPython on the other end of the cable. It is spoken to the way Thonny and mpremote do it: the
// "raw REPL", which takes a piece of Python and answers with what it printed and what went wrong.
import type { Line } from './line'
import { CableError } from './line'

/** What is on a board, as it says so itself. */
export interface BoardInfo {
  /** 'esp32' or 'rp2'. */
  platform: string
  /** "Generic ESP32S3 module with Octal-SPIRAM with ESP32S3" */
  machine: string
  /** MicroPython's version, [1, 29, 0]. */
  version: number[]
  /** Bytes of memory free with nothing running: millions when the big memory is in use. */
  memory: number
  /** Bytes of storage free. */
  room: number
  files: string[]
  /** What the robot's own files say, when they are there. */
  robot: { name: string | null; board: string | null; firmware: string | null; id: string | null; paired: boolean } | null
}

/** Something the board said about a piece of Python it was given. */
export class PythonError extends CableError {
  constructor(public readonly traceback: string) {
    super(traceback.trim().split('\n').pop() || 'The board ran into an error.')
  }
}

const CTRL_A = '\x01'
const CTRL_B = '\x02'
const CTRL_C = '\x03'
const CTRL_D = '\x04'

const LOOK = `
import sys, os, gc, json
def _r(n):
    try:
        with open(n) as f: return f.read()
    except OSError: return None
gc.collect()
_s = os.statvfs('/')
_f = os.listdir()
_c = _r('config.py')
_v = _r('version.py')
def _q(t, k):
    for l in (t or '').split('\\n'):
        if l.startswith(k + ' = '):
            try: return json.loads(l[len(k) + 3:])
            except ValueError: return None
try: _i = json.loads(_r('robot.json') or '{}')
except ValueError: _i = {}
print('@@' + json.dumps({'platform': sys.platform, 'machine': getattr(sys.implementation, '_machine', ''), 'version': list(sys.implementation.version[:3]), 'memory': gc.mem_free(), 'room': _s[0] * _s[3], 'files': _f, 'robot': None if _c is None and 'picobot.py' not in _f else {'name': _q(_c, 'ROBOT_NAME'), 'board': _q(_c, 'BOARD'), 'firmware': _q(_v, 'VERSION') or _q(_c, 'FIRMWARE_VERSION'), 'id': _i.get('id'), 'paired': bool(_i.get('paired'))}}))
`

/** Files are sent under this ending and only take their own names once every one has arrived whole. */
const COMING = '.usb'
/** What a robot remembers, apart from its program and config.py. */
export const memoryFiles = ['robot.json', 'settings.json', 'settings.bad.json', 'notes.json']

export class Board {
  private raw = false

  constructor(readonly line: Line) {}

  /** Stops whatever is running, up to the point where MicroPython waits for a command. False: nobody there speaks MicroPython. */
  async stop(ms = 6000): Promise<boolean> {
    this.raw = false
    const end = Date.now() + ms
    while (Date.now() < end) {
      this.line.empty()
      // Ctrl+C twice stops a program; Ctrl+B brings the ordinary prompt back, wherever it was.
      await this.line.write(`\r${CTRL_C}${CTRL_C}`)
      await new Promise((r) => setTimeout(r, 150))
      await this.line.write(`\r${CTRL_B}`)
      try {
        await this.line.until('>>> ', 1000)
        // The prompts of the empty lines that were just sent.
        await new Promise((r) => setTimeout(r, 150))
        this.line.empty()
        return true
      } catch (error) {
        if ((error as CableError).kind !== 'silent') throw error
      }
    }
    return false
  }

  /** An empty board: whatever ran is forgotten and its memory is free again. The board's own program does not start. */
  async fresh(): Promise<void> {
    await this.enter()
    await this.line.write(CTRL_D)
    await this.line.until('soft reboot\r\n', 8000)
    await this.line.until('raw REPL; CTRL-B to exit\r\n>', 8000)
  }

  private async enter(): Promise<void> {
    if (this.raw) return
    this.line.empty()
    await this.line.write(`\r${CTRL_A}`)
    await this.line.until('raw REPL; CTRL-B to exit\r\n>', 3000)
    this.raw = true
  }

  /** Gives the board a piece of Python and does not wait for it: for programs that ask questions. Follow with finish(). */
  async begin(code: string): Promise<void> {
    this.line.hush(true)
    try {
      await this.give(code)
    } finally {
      this.line.hush(false)
    }
  }

  private async give(code: string): Promise<void> {
    await this.enter()
    const bytes = new TextEncoder().encode(code)
    // "Raw paste": the board says how much it can take at a time, so nothing gets lost however long the program is.
    await this.line.write(`\x05A${CTRL_A}`)
    const answer = await this.line.take(2, 3000)
    if (answer !== 'R\x01') {
      // Older than 1.14. (The rest of what it says to an unknown request is the raw REPL's own greeting.)
      throw new CableError('This MicroPython is too old for the robot. Put a newer one on.', 'board')
    }
    const size = await this.line.take(2, 3000)
    const window = size.charCodeAt(0) + (size.charCodeAt(1) << 8)
    let room = window
    for (let at = 0; at < bytes.length;) {
      while (room === 0 || this.line.waiting) {
        const sign = await this.line.take(1, 10_000)
        if (sign === '\x01') room += window
        else if (sign === CTRL_D) {
          // It has had enough (out of memory, most likely). It wants to hear that we know.
          await this.line.write(CTRL_D)
          await this.finish(5000)
          throw new CableError('The board stopped halfway through what it was given.')
        }
      }
      const piece = bytes.subarray(at, at + room)
      await this.line.write(piece)
      at += piece.length
      room -= piece.length
    }
    await this.line.write(CTRL_D)
    await this.line.until(CTRL_D, 10_000)
  }

  /** What the program from begin() printed, once it has ended. Throws what went wrong in it. */
  async finish(ms: number): Promise<string> {
    const out = await this.line.until(CTRL_D, ms)
    const err = await this.line.until(CTRL_D, 5000)
    await this.line.until('>', 5000)
    if (err.length > 1) throw new PythonError(err.slice(0, -1))
    return out.slice(0, -1)
  }

  async run(code: string, ms = 10_000): Promise<string> {
    await this.begin(code)
    return this.finish(ms)
  }

  async look(): Promise<BoardInfo> {
    const out = await this.run(LOOK, 15_000)
    const at = out.indexOf('@@')
    if (at < 0) throw new CableError('The board answered something unexpected.')
    // Bytes to letters: a name can hold any.
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(out.slice(at + 2), (c) => c.charCodeAt(0)))) as BoardInfo
  }

  /**
   * Puts files on the board. They arrive under other names, are checked against their SHA-256, and
   * take their places together at the end: a cable pulled out halfway leaves a robot as it was.
   */
  async put(files: { name: string; content: string }[], opts: { forget?: boolean; progress?: (done: number, total: number, name: string) => void } = {}): Promise<void> {
    const all = files.map((f) => ({ name: f.name, bytes: new TextEncoder().encode(f.content) }))
    for (const f of all) if (!/^[a-z0-9_]+\.py$/.test(f.name)) throw new CableError(`${f.name} is not a file for a robot.`)
    const total = all.reduce((n, f) => n + f.bytes.length, 0)
    await this.run([
      'import os, hashlib, gc',
      'from binascii import a2b_base64 as _b, hexlify as _x',
      'def _rm(n):',
      '    try: os.remove(n)',
      '    except OSError: pass',
      `for _n in os.listdir():`,
      `    if _n.endswith('${COMING}'): _rm(_n)`,
      '_s = os.statvfs("/")',
      `if _s[0] * _s[3] < ${total + 40_000}: raise OSError('no room for the files')`,
      'def _w(d):',
      '    d = _b(d); _h.update(d); _f.write(d)',
    ].join('\n'))
    let done = 0
    for (const f of all) {
      await this.run(`gc.collect(); _h = hashlib.sha256(); _f = open('${f.name}${COMING}', 'wb')`)
      for (let at = 0; at < f.bytes.length; at += 1536) {
        const piece = f.bytes.subarray(at, at + 1536)
        await this.run(`_w('${base64(piece)}')`, 15_000)
        done += piece.length
        opts.progress?.(done, total, f.name)
      }
      const sum = (await this.run('_f.close(); print(_x(_h.digest()).decode())')).trim()
      const size = (await this.run(`print(os.stat('${f.name}${COMING}')[6])`)).trim()
      if (sum !== hex(await sha256(f.bytes)) || size !== String(f.bytes.length)) throw new CableError(`${f.name} arrived damaged. Try another USB cable.`)
    }
    // An update over Wi-Fi that was still on trial must not be undone on top of these files, and
    // crashes from before don't count against them.
    await this.run([
      `for _n in ('update.json', 'boot_fails'${opts.forget ? memoryFiles.map((n) => `, '${n}'`).join('') : ''}): _rm(_n)`,
      `for _n in (${all.map((f) => `'${f.name}'`).join(', ')},):`,
      `    os.rename(_n + '${COMING}', _n)`,
      'for _n in os.listdir():',
      `    if _n.endswith('.py.old') or _n.endswith('.py.new'): _rm(_n)`,
      `if hasattr(os, 'sync'): os.sync()`,
    ].join('\n'), 30_000)
  }

  /** Starts the board's own program, as switching it on does, but without letting go of the cable. */
  async restart(): Promise<void> {
    if (this.raw) await this.line.write(`\r${CTRL_B}`)
    this.raw = false
    await this.line.until('>>> ', 2000).catch(() => {})
    this.line.empty()
    await this.line.write(CTRL_D)
  }

  /** Tells an ESP32-S3 to wait to be flashed. Its port goes away and the chip's own one appears. */
  async toFlashMode(): Promise<void> {
    await this.begin('import machine; machine.bootloader()')
  }
}

function base64(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
/** (The browser's own only exists on a secure page, and so does the cable.) */
const sha256 = async (bytes: Uint8Array) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
