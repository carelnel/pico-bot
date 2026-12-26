// The USB cable to a board, for the pages that use it: Build & flash sets a board up through it,
// the USB cable page watches what a robot says. There is one cable, and it stays connected while
// you go from page to page. What happens on the wire is in app/lib/cable.
import type { Board } from '~/lib/cable/board'
import type { CablePort } from '~/lib/cable/line'
import { CableError, isChipItself } from '~/lib/cable/line'
import type { Answer, Hands, Job, Question } from '~/lib/cable/setup'
import { CableReader } from '~~/shared/cable'
import type { CableStep, Finding } from '~~/shared/cable'

interface SerialPortish extends CablePort { readonly connected?: boolean }
interface Serial {
  getPorts(): Promise<SerialPortish[]>
  requestPort(options?: { filters?: { usbVendorId: number }[] }): Promise<SerialPortish>
}
const serial = () => (navigator as unknown as { serial?: Serial }).serial

/** Espressif, Raspberry Pi, and the USB chips on boards that have a separate one (CH340, CP210x, FTDI). */
const makers = [0x303a, 0x2e8a, 0x1a86, 0x10c4, 0x0403].map((usbVendorId) => ({ usbVendorId }))

/** Why this browser can't, if it can't. */
export type CableTrouble = 'address' | 'browser' | null

export interface CableJob { step: Parameters<Hands['report']>[0]; percent: number | null; detail: string }
export type CableState =
  /** Nothing is connected. */
  | 'off'
  /** Connected, and what the robot says is shown. */
  | 'watching'
  /** The robot restarted and took its port with it: it is back in a moment. */
  | 'waiting'
  /** A board is being set up. */
  | 'working'
  /** A test program runs on it. */
  | 'testing'
  /** Its program is stopped. */
  | 'stopped'

const state = ref<CableState>('off')
const error = ref('')
const job = ref<CableJob | null>(null)
/** What a set-up achieved, until the next one starts. */
const done = ref<'set-up' | 'updated' | null>(null)
const question = shallowRef<Question | null>(null)
const choice = shallowRef<{ which: 'chip' | 'board'; byHand: boolean } | null>(null)
/** The test that runs, or ran last. */
const program = ref<{ title: string; ended: 'yes' | 'no' | 'failed' } | null>(null)
const heard = shallowRef<{ lines: string[]; rest: string; findings: Finding[]; code: string | null; robotId: string | null; reached: CableStep[]; stuck: CableStep | null; question: string | null }>({ lines: [], rest: '', findings: [], code: null, robotId: null, reached: [], stuck: null, question: null })

let reader = new CableReader()
let board: Board | null = null
let answerQuestion: ((a: Answer) => void) | null = null
let portChosen: ((p: CablePort | null) => void) | null = null
/** Rises when the person lets go of the cable, so that whatever still waits knows it is over. */
let turn = 0

let drawing = false
function show() {
  // A robot can print faster than a page can draw.
  if (drawing) return
  drawing = true
  setTimeout(() => {
    drawing = false
    heard.value = { lines: [...reader.lines], rest: reader.rest, findings: [...reader.findings], code: reader.code, robotId: reader.robotId, reached: [...reader.reached], stuck: reader.stuck, question: reader.question }
  }, 60)
}
function clear() {
  reader = new CableReader()
  show()
}
const note = (text: string) => {
  if (reader.rest) reader.feed('\n')
  reader.lines.push(`· ${text}`)
  show()
}
const say = (e: unknown) => (e instanceof CableError ? e.message : errorText(e))

/** A port this browser may already use, as soon as it is there. */
async function appears(fits: (p: CablePort) => boolean, still: () => boolean): Promise<CablePort | null> {
  while (still()) {
    const found = (await serial()!.getPorts()).find((p) => p.connected !== false && fits(p))
    if (found) return found
    await new Promise((r) => setTimeout(r, 400))
  }
  return null
}

/** Asks the browser for its list of devices. Null when the person closes it without choosing. */
async function pick(): Promise<CablePort | null> {
  try {
    return await serial()!.requestPort({ filters: makers })
  } catch {
    return null
  }
}

function attach(b: Board) {
  board = b
  b.line.onText = (text) => {
    reader.feed(text)
    show()
  }
  const mine = turn
  b.line.onGone = () => {
    if (mine !== turn || board !== b) return
    board = null
    if (state.value === 'testing') program.value = program.value && { ...program.value, ended: 'failed' }
    state.value = 'waiting'
    note('The board left the cable: unplugged, or restarting.')
    void comeBack(mine)
  }
}

/** A board with its own USB takes its port along when it restarts. The browser remembers the permission. */
async function comeBack(mine: number) {
  const still = () => mine === turn && state.value === 'waiting'
  const { Line } = await import('~/lib/cable/line')
  const { Board } = await import('~/lib/cable/board')
  while (still()) {
    const port = await appears((p) => !isChipItself(p), still)
    if (!port) return
    const b = new Board(new Line(port))
    attach(b)
    try {
      await b.line.start()
      if (mine !== turn) return void b.line.stop()
      state.value = 'watching'
      note('Connected again.')
      return
    } catch {
      board = null
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}

async function letGo() {
  turn++
  const b = board
  board = null
  portChosen?.(null)
  answerQuestion?.({ go: false })
  state.value = 'off'
  await b?.line.stop()
}

export function useCable() {
  /** Why it can't be used here; null once the page knows that it can. */
  const trouble = ref<CableTrouble>(null)
  const canUse = ref(false)
  onMounted(() => {
    canUse.value = Boolean(serial())
    // The pages with the cable only get it on a secure address, and other browsers don't have it at all.
    const able = /\b(Chrome|Edg)\/\d/.test(navigator.userAgent) && !/Android|Mobile/.test(navigator.userAgent)
    trouble.value = canUse.value ? null : able && !window.isSecureContext ? 'address' : 'browser'
  })

  const hands: Hands = {
    ask: (q) =>
      new Promise((resolve) => {
        question.value = q
        answerQuestion = (a) => {
          question.value = null
          answerQuestion = null
          resolve(a)
        }
      }),
    async again(which, byHand) {
      choice.value = { which, byHand }
      const mine = turn
      try {
        const port = await new Promise<CablePort | null>((resolve) => {
          portChosen = resolve
          // It may appear by itself, when this browser has been allowed to use it before. When BOOT and
          // RST have to be pressed first, only the person knows when that is done.
          if (!byHand) void appears((p) => p.getInfo().usbVendorId === 0x303a && isChipItself(p) === (which === 'chip'), () => mine === turn && portChosen === resolve).then((p) => p && resolve(p))
        })
        if (!port) {
          const { Cancelled } = await import('~/lib/cable/setup')
          throw new Cancelled()
        }
        // It has only just appeared, and may not be ready to be opened.
        await new Promise((r) => setTimeout(r, 600))
        return port
      } finally {
        choice.value = null
        portChosen = null
      }
    },
    report: (step, percent, detail) => (job.value = { step, percent: percent ?? null, detail: detail ?? '' }),
    log: (line) => {
      for (const l of line.split('\n')) if (l.trim()) reader.lines.push(l)
      show()
    },
  }

  /** The button in "choose the board": a browser only shows its list on a click. */
  async function choosePort() {
    const port = await pick()
    if (port) portChosen?.(port)
  }

  /** Connects to a robot that runs, and shows what it says from now on. */
  async function connect(): Promise<boolean> {
    error.value = ''
    const port = await pick()
    if (!port) return false
    await letGo()
    const { Line } = await import('~/lib/cable/line')
    const { Board } = await import('~/lib/cable/board')
    clear()
    if (isChipItself(port)) {
      error.value = 'This board waits to be flashed: there is no MicroPython running on it. Press RST on it. If it stays like this, set it up on Build & flash.'
      return false
    }
    const b = new Board(new Line(port))
    attach(b)
    try {
      await b.line.start()
      state.value = 'watching'
      return true
    } catch (e) {
      board = null
      error.value = say(e)
      return false
    }
  }

  /** Does something with the board, and says what went wrong in words. */
  async function withBoard(what: (b: Board) => Promise<void>): Promise<boolean> {
    const b = board
    if (!b) return false
    error.value = ''
    try {
      await what(b)
      return true
    } catch (e) {
      if (board === b) error.value = say(e)
      return false
    }
  }
  const stopFirst = async (b: Board) => {
    // (What stopping it brings along, a KeyboardInterrupt and MicroPython's greeting, says nothing about the robot.)
    b.line.hush(true)
    try {
      if (!(await b.stop())) throw new CableError('The board doesn\'t answer. Press its RST button, wait a few seconds and try again.')
    } finally {
      b.line.hush(false)
    }
  }

  /** Starts the robot's program from the beginning, so that everything it says is seen. */
  const restart = () =>
    withBoard(async (b) => {
      await stopFirst(b)
      clear()
      program.value = null
      await b.restart()
      state.value = 'watching'
    })

  /** Runs a piece of Python that may ask questions: the check-up, a board test. */
  async function run(title: string, code: string): Promise<void> {
    await withBoard(async (b) => {
      state.value = 'testing'
      program.value = { title, ended: 'no' }
      clear()
      try {
        await stopFirst(b)
        b.line.hush(true)
        await b.fresh()
        await b.begin(code)
        // As long as it takes: somebody may be wiring a part between two questions.
        await b.finish(60 * 60_000)
        program.value = { title, ended: 'yes' }
      } catch (e) {
        program.value = { title, ended: 'failed' }
        // What Python has to say is already on the screen, with an explanation.
        const { PythonError } = await import('~/lib/cable/board')
        if (!(e instanceof PythonError)) throw e
      } finally {
        if (board === b) state.value = 'stopped'
        b.line.hush(false)
        if (reader.rest) reader.feed('\n')
        show()
      }
    })
  }
  /** The answer to a question of the program that runs. */
  const answerTest = (text: string) => withBoard((b) => b.line.write(`${text}\r`))
  const stopTest = () => withBoard((b) => b.line.write('\x03'))

  /** The whole set-up: MicroPython when it is needed, the files, and a robot that starts. */
  async function setUpBoard(theJob: Job): Promise<boolean> {
    error.value = ''
    done.value = null
    program.value = null
    const port = await pick()
    if (!port) return false
    await letGo()
    clear()
    state.value = 'working'
    const { setUp, Cancelled } = await import('~/lib/cable/setup')
    try {
      const result = await setUp(port, theJob, hands)
      clear()
      attach(result.board)
      state.value = 'watching'
      done.value = theJob.onlyProgram ? 'updated' : 'set-up'
      return true
    } catch (e) {
      state.value = 'off'
      if (!(e instanceof Cancelled)) error.value = say(e)
      return false
    } finally {
      job.value = null
      question.value = null
    }
  }

  return {
    state: readonly(state), error, job: readonly(job), done, question, choice, program, heard, trouble, canUse,
    connect, letGo, restart, run, answerTest, stopTest, setUpBoard, choosePort, clear,
    answer: (a: Answer) => answerQuestion?.(a),
  }
}

/** MicroPython for the ESP32-S3 boards, from this server. */
export async function fetchMicropython(): Promise<Uint8Array> {
  return new Uint8Array(await (await $fetch<Blob>('/api/firmware/micropython', { responseType: 'blob' })).arrayBuffer())
}
