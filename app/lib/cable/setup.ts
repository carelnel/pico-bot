// Setting up a robot's board over the cable, from whatever is on it to a robot that starts: puts
// MicroPython on when it isn't there (or is the wrong one), copies the robot's files, starts it.
// Everything a person has to do or decide on the way goes through `Hands`.
import type { BoardInfo } from './board'
import { Board } from './board'
import { flash } from './flash'
import type { CablePort } from './line'
import { CableError, isChipItself, Line } from './line'

/** The oldest MicroPython the firmware runs on. */
const OLDEST = [1, 22]

export type Question =
  /** MicroPython is there, but not one the robot can use. Replacing it wipes the board. */
  | { about: 'wipe'; why: string; info: BoardInfo }
  /** The files of a robot are on it. */
  | { about: 'robot'; info: BoardInfo }
  /** Somebody else's program is on it. */
  | { about: 'stranger'; info: BoardInfo }
export type Answer = { go: false } | { go: true; /** Forget its pairing, Wi-Fi networks and settings. */ forget?: boolean; /** Leave its config.py (pins, Wi-Fi) as it is. */ keepConfig?: boolean }

export interface Hands {
  /** Asks the person something. */
  ask(question: Question): Promise<Answer>
  /** The board's port went away and another one takes its place: finds it, or has the person choose it. `byHand`: only the person can bring it about (BOOT and RST). */
  again(which: 'chip' | 'board', byHand: boolean): Promise<CablePort>
  report(step: 'looking' | 'micropython' | 'flashing' | 'checking' | 'copying' | 'starting', percent?: number, detail?: string): void
  log?(line: string): void
}

export interface Job {
  family: 'rp2' | 'esp32s3'
  /** Everything for a new robot; or only the program, for one that keeps its config.py. */
  files: { name: string; content: string }[] | (() => Promise<{ name: string; content: string }[]>)
  onlyProgram?: boolean
  /** MicroPython for this board, fetched only when it is needed. */
  image: () => Promise<Uint8Array>
}

export class Cancelled extends Error {}

/** Why the robot can't use the MicroPython that is on a board, or null when it can. */
export function micropythonTrouble(info: BoardInfo, family: Job['family']): string | null {
  const [major = 0, minor = 0] = info.version
  if (major < OLDEST[0]! || (major === OLDEST[0] && minor < OLDEST[1]!)) return `MicroPython ${info.version.join('.')} is on it, which is too old for the robot.`
  if (family === 'esp32s3' && info.memory < 2_000_000) return 'The plain MicroPython is on it, which can\'t use the board\'s 8 MB of extra memory. The robot runs out of memory with that one.'
  return null
}

const wrongBoard = (info: BoardInfo) => new CableError(`This is another board than the one you picked: it says it is a "${info.machine || info.platform}". Pick the right board at the top of the page, or plug in the other one.`)

/** Opens the port and gets MicroPython to listen. Null when there is no MicroPython to be found. */
export async function greet(port: CablePort, ms = 6000): Promise<Board | null> {
  const line = new Line(port)
  await line.start()
  try {
    const board = new Board(line)
    if (await board.stop(ms)) return board
  } catch (error) {
    await line.stop()
    throw error
  }
  await line.stop()
  return null
}

async function lookAt(board: Board): Promise<BoardInfo> {
  await board.fresh()
  return board.look()
}

/** Does the whole job and leaves the board running, with the line still open: what it says next is worth reading. */
export async function setUp(first: CablePort, job: Job, hands: Hands): Promise<{ board: Board; info: BoardInfo }> {
  let port = first
  let board: Board | null = null
  let info: BoardInfo | null = null
  try {
    hands.report('looking')
    // Before the board is touched: without them there is nothing to put on it.
    const wanted = typeof job.files === 'function' ? await job.files() : job.files
    if (isChipItself(port) && job.family === 'rp2') throw new CableError('This is an ESP32-S3, not a Pico. Pick the right board at the top of the page.')
    if (!isChipItself(port)) board = await greet(port)
    if (board) {
      info = await lookAt(board)
      if ((info.platform === 'rp2') !== (job.family === 'rp2') || (job.family === 'esp32s3' && !/S3/i.test(info.machine))) throw wrongBoard(info)
      const why = micropythonTrouble(info, job.family)
      if (why) {
        if (job.family === 'rp2') throw new CableError(`${why} Put the newest one on: hold BOOTSEL while you plug the board in, and drag the .uf2 file onto the drive that appears.`)
        if (!(await hands.ask({ about: 'wipe', why, info })).go) throw new Cancelled()
        await board.toFlashMode().catch(() => {}) // (its port is gone before it can say so)
        await board.line.stop()
        board = info = null
        // A board with a separate USB chip keeps its port. The chip's own port is another one than MicroPython's.
        if (port.getInfo().usbVendorId === 0x303a) port = await hands.again('chip', false)
      }
    } else if (job.family === 'rp2') {
      throw new CableError('The board doesn\'t answer, so MicroPython is probably not on it yet. Hold BOOTSEL while you plug it in, and drag the .uf2 file onto the drive that appears. Then try again.', 'silent')
    }
    if (!board) {
      if (job.onlyProgram) throw new CableError('There is no robot on this board that could be updated. Use Build & flash to set it up.')
      hands.report('micropython')
      const image = await job.image()
      for (let tries = 1; ; tries++) {
        try {
          await flash(port, image, (r) => hands.report('flashing', r.stage === 'writing' ? r.percent : 0, r.stage), hands.log)
          break
        } catch (error) {
          if (!(error instanceof CableError) || !['silent', 'gone'].includes(error.kind) || tries === 3) throw error
          hands.log?.(error.message)
          port = await hands.again('chip', true)
        }
      }
      hands.report('checking')
      if (port.getInfo().usbVendorId === 0x303a) port = await hands.again('board', false)
      // It makes its file system the first time, which takes a few seconds.
      board = await greet(port, 25_000)
      if (!board) throw new CableError('MicroPython is on the board, but it doesn\'t answer yet. Press RST on the board and start again: it carries on from here.', 'silent')
      info = await lookAt(board)
      const why = micropythonTrouble(info, job.family)
      if (why) throw new CableError(`MicroPython is on the board, but only ${Math.round(info.memory / 1024)} KB of memory answers, where the robot needs the 8 MB of an N16R8 board. Is it that board?`)
    }
    let files = wanted
    let forget = false
    if (info!.robot || job.onlyProgram) {
      if (job.onlyProgram && !info!.files.includes('config.py')) throw new CableError('This board has no config.py, so there is no robot on it that could be updated. Use Build & flash to set it up.')
      const answer = job.onlyProgram ? { go: true as const, keepConfig: true } : await hands.ask({ about: 'robot', info: info! })
      if (!answer.go) throw new Cancelled()
      forget = Boolean('forget' in answer && answer.forget)
      if (answer.keepConfig) files = files.filter((f) => f.name !== 'config.py')
    } else if (info!.files.includes('main.py')) {
      if (!(await hands.ask({ about: 'stranger', info: info! })).go) throw new Cancelled()
    }
    hands.report('copying', 0)
    await board.put(files, { forget, progress: (done, total, name) => hands.report('copying', Math.round((done / total) * 100), name) })
    hands.report('starting')
    await board.restart()
    return { board, info: info! }
  } catch (error) {
    await board?.line.stop()
    throw error
  }
}
