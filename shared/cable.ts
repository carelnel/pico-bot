// What a robot says over its USB cable, in plain words. A robot prints a line for each thing it does
// or can't do, and the chip itself has a few things to say before that. The Cable page and the
// set-up on Build & flash show those lines, and next to them what they mean and what to do.

export type CableStep = 'start' | 'wifi' | 'server' | 'pair' | 'home'
/** The road from power to a robot that is at home, in order. */
export const cableSteps: { key: CableStep; label: string }[] = [
  { key: 'start', label: 'Starts' },
  { key: 'wifi', label: 'Joins the Wi-Fi' },
  { key: 'server', label: 'Finds this server' },
  { key: 'pair', label: 'Is paired' },
]

export interface Finding {
  key: string
  tone: 'good' | 'info' | 'warn' | 'bad'
  title: string
  /** What to do about it. */
  advice?: string
  /** An entry of the Help page. */
  help?: string
  /** How far along the road this is: reached, or stuck there. */
  step?: CableStep
  reached?: boolean
  /** The four digits to pair it with. */
  code?: string
  /** Which robot says so. */
  robotId?: string
}

type Rule = [test: RegExp, make: (m: RegExpMatchArray) => Finding]

const part = (what: string): string =>
  ({
    'chest lights': 'Check CLK, DIN and CS against the wiring table; CLK and CS are the pair most often swapped.',
    'microphone and speaker': 'Two of the sound parts\' wires are most likely on one pin, or on a pin this board needs itself. Compare them with the wiring table.',
    'arms': 'Check the two signal pins against the wiring table.',
    'touch sensor': 'Check its wires against the wiring table: 3V3, GND and the signal pin.',
  })[what] ?? 'Check its pin against the wiring table on Build & flash.'

/** Errors of the network, by their number on an ESP32 or a Pico (and on a computer, for the tests). */
const netWords = (text: string): string => {
  const n = Number(/(?:Errno |^|\D)(-?\d{1,5})\b/.exec(text)?.[1] ?? NaN)
  if ([104, 54].includes(n) || /ECONNRESET/.test(text)) return 'Something answered and hung up at once.'
  if ([111, 61].includes(n) || /ECONNREFUSED/.test(text)) return 'There is a computer at that address, but the portal is not running on that port.'
  if ([110, 116, 119, 60].includes(n) || /ETIMEDOUT|EINPROGRESS|imeout/.test(text)) return 'Nothing answered at that address in time.'
  if ([113, 118, 65, 101].includes(n) || /EHOSTUNREACH/.test(text)) return 'There is no way to that address from this Wi-Fi (a guest network, perhaps).'
  if (n === -202 || n === -2 || /name/i.test(text)) return 'The name in the server address could not be looked up. Use its number, like 192.168.1.20.'
  return ''
}

const rules: Rule[] = [
  // --- the chip, before MicroPython ---
  [/Brownout detector was triggered/i, () => ({ key: 'brownout', tone: 'bad', title: 'The power dips and the board restarts', advice: 'Use a 5 V 2 A supply and a short, thick cable. If it began after you wired the arms or the speaker, unplug those and see whether it stops.', help: 'restarts' })],
  [/invalid header: 0x|No bootable app|partition table.*(invalid|fail)/i, () => ({ key: 'empty', tone: 'bad', title: 'There is no MicroPython on the board', advice: 'Set the board up from Build & flash: that puts it on.', step: 'start' })],
  [/waiting for download|DOWNLOAD\(/i, () => ({ key: 'download', tone: 'warn', title: 'The board is waiting to be flashed', advice: 'That happens when BOOT (or a touch button on IO0) is held while it starts. Let go of it and press RST.', step: 'start' })],
  [/(octal_psram|quad_psram|spiram).*(fail|error|not (found|connected)|wrong)/i, () => ({ key: 'psram', tone: 'bad', title: 'The board\'s big memory didn\'t start', advice: 'Most likely the wrong MicroPython is on it: the robot needs the one called SPIRAM_OCT. Something wired to IO35, IO36 or IO37 does it too.', step: 'start' })],
  [/Guru Meditation Error|panic'ed|abort\(\) was called/i, () => ({ key: 'panic', tone: 'bad', title: 'The chip itself fell over', advice: 'Usually a wire on a pin the board needs for its own memory (IO35, IO36, IO37), or weak power. Unplug the parts one by one until it stops; board test 10 on the Help page does that with you.', help: 'restarts' })],
  // --- main.py ---
  [/^pico-bot starts in/, () => ({ key: 'starting', tone: 'info', title: 'The robot\'s program is starting' })],
  [/^BOOT is held: not starting/, () => ({ key: 'held', tone: 'warn', title: 'It doesn\'t start, because BOOT is held down', advice: 'Let go of the BOOT button and restart it. If you aren\'t touching it, the touch button on IO0 is: that one must rest high (see its note in the wiring table).', step: 'start' })],
  [/^pico-bot: update undone/, () => ({ key: 'undone', tone: 'warn', title: 'It went back to the version before', advice: 'The last update couldn\'t start. Try it again, or set the board up again over this cable.' })],
  [/^pico-bot crashed (\d+) times in a row/, (m) => ({ key: 'rescue', tone: 'bad', title: `It crashed ${m[1]} times in a row and is now in rescue mode`, advice: 'The error above says why. Putting the program on again over this cable fixes damaged files; for anything else, look the error up here.', step: 'start' })],
  [/^pico-bot crashed:/, () => ({ key: 'crash', tone: 'bad', title: 'The robot\'s program crashed', advice: 'The last line of the error, below, says why.' })],
  [/^Restarting in \d+ s/, () => ({ key: 'again', tone: 'info', title: 'It restarts by itself in a few seconds' })],
  [/^Stopped \(Ctrl\+C\)/, () => ({ key: 'stopped', tone: 'info', title: 'Its program is stopped', advice: 'Press "Start the robot" to run it again.' })],
  // --- what Python says ---
  [/^ImportError: no module named '?([\w.]+)'?/, (m) => ({ key: `import-${m[1]}`, tone: 'bad', title: `A file is missing on the board: ${m[1]}.py`, advice: 'Put the robot\'s files on again: all of them, straight onto the board and not in a folder.', help: 'upload', step: 'start' })],
  [/^MemoryError/, () => ({ key: 'memory', tone: 'bad', title: 'It ran out of memory', advice: 'On an ESP32-S3 this means the plain MicroPython is on it instead of the one for its big memory. Setting the board up again from Build & flash puts the right one on.', step: 'start' })],
  [/^(SyntaxError|IndentationError)/, () => ({ key: 'syntax', tone: 'bad', title: 'One of its files is damaged', advice: 'If you changed config.py yourself, the lines above say where the mistake is. Otherwise put the robot\'s files on again.', step: 'start' })],
  [/^ValueError: .*pin/i, () => ({ key: 'pin', tone: 'bad', title: 'A pin number in config.py doesn\'t exist on this board', advice: 'Pick the right board on Build & flash, check the pins there, and set the board up again.', step: 'start' })],
  [/^OSError: (?:\[Errno )?28\b|ENOSPC/, () => ({ key: 'full', tone: 'bad', title: 'The board\'s storage is full', advice: 'Remove files that don\'t belong to the robot, or set the board up afresh.' })],
  // --- the parts ---
  [/^(?:note: )?Its (.+?) did not start (.*)$/, (m) => ({ key: `part-${m[1]}`, tone: 'bad', title: `Its ${m[1]} didn't start`, advice: `${part(m[1]!)} The robot carries on without it. It says: ${m[2]}` })],
  [/^(chest lights|microphone and speaker|arms|touch sensor|presence sensor|volume knob|\w+ touch button) not started: (.*)$/, (m) => ({ key: `part-${m[1]}`, tone: 'bad', title: `Its ${m[1]} didn't start`, advice: `${part(m[1]!)} The robot carries on without it. It says: ${m[2]}` })],
  [/^note: It keeps losing power/, () => ({ key: 'gentle', tone: 'bad', title: 'It keeps losing power just after starting', advice: 'It now starts without moving its arms. Use a 5 V 2 A supply and another cable.', help: 'restarts' })],
  // --- Wi-Fi ---
  [/^Wi-Fi: looking for (.*)$/, (m) => ({ key: 'wifi', tone: 'info', title: `Looking for the Wi-Fi ${m[1]}`, step: 'start', reached: true })],
  [/^Wi-Fi: joined (.*), address ([\d.]+)/, (m) => ({ key: 'wifi', tone: 'good', title: `On the Wi-Fi ${m[1]}`, advice: `Its address there is ${m[2]}.`, step: 'wifi', reached: true })],
  [/^Wi-Fi: could not join .*\(password\)/, () => ({ key: 'wifi', tone: 'bad', title: 'The Wi-Fi password is wrong', advice: 'Set the board up again with the right one. Or wait half a minute: the robot then opens a hotspot called Pico-Bot-Setup, where you can type it on your phone.', help: 'face-wifi', step: 'wifi' })],
  [/^Wi-Fi: could not join .*\(absent\)/, () => ({ key: 'wifi', tone: 'bad', title: 'It can\'t find that Wi-Fi', advice: 'Check the name, letter by letter. The board only hears 2.4 GHz networks, not 5 GHz ones, and it may simply be too far from the router.', help: 'face-wifi', step: 'wifi' })],
  [/^Wi-Fi: could not join/, () => ({ key: 'wifi', tone: 'bad', title: 'The Wi-Fi doesn\'t let it in', advice: 'The router gave no reason. Try it closer to the router, and see whether it allows new devices and WPA2 on 2.4 GHz.', help: 'face-wifi', step: 'wifi' })],
  [/^Wi-Fi: my own hotspot is open: (\S+)/, (m) => ({ key: 'wifi', tone: 'warn', title: `It opened a hotspot called ${m[1]}`, advice: 'Join it with your phone. A page opens where you pick your Wi-Fi and type its password.', step: 'wifi' })],
  // --- the server ---
  [/^Server: asking (.*)$/, (m) => ({ key: 'server', tone: 'info', title: `Asking the server at ${m[1]}`, step: 'wifi', reached: true })],
  [/^hello failed: (.*)$/, (m) => ({ key: 'server', tone: 'bad', title: 'It can\'t reach this server', advice: [netWords(m[1]!), 'Check the server address on Build & flash: it must be one that a phone on the same Wi-Fi can open.'].filter(Boolean).join(' '), help: 'face-nosrv', step: 'server' })],
  [/^server found at (.*)$/, (m) => ({ key: 'server', tone: 'good', title: `It found the server at ${m[1]}`, step: 'server', reached: true })],
  [/^Pairing code: (\d{4})(?: for (\S+))?/, (m) => ({ key: 'pair', tone: 'good', title: 'It reached this server and waits to be paired', code: m[1], robotId: m[2], step: 'server', reached: true })],
  [/^Server: paired/, () => ({ key: 'pair', tone: 'good', title: 'It is at home: paired with this server', step: 'pair', reached: true })],
  [/^heartbeat failed: (.*)$/, (m) => ({ key: 'heartbeat', tone: 'warn', title: 'A check-in with the server failed', advice: `${netWords(m[1]!)} It keeps trying. Now and then is normal; all the time means weak Wi-Fi or a server that is off.`.trim() })],
  [/^conversation failed: (.*)$/, (m) => ({ key: 'talk', tone: 'warn', title: 'A conversation failed halfway', advice: netWords(m[1]!) || 'Try it once more. The Diagnostics page keeps a record of these.' })],
  [/^wake word listening/, () => ({ key: 'wake', tone: 'good', title: 'It is listening for its wake word' })],
]

/** What a line means, or null for one that needs no explaining. */
export function explainLine(line: string): Finding | null {
  const text = line.trim()
  for (const [test, make] of rules) {
    const m = text.match(test)
    if (m) return make(m)
  }
  return null
}

/** Reads what comes over the cable: lines, what they add up to, and the question that is waiting for an answer. */
export class CableReader {
  lines: string[] = []
  /** The newest finding about each thing, the latest last. */
  findings: Finding[] = []
  /** The line that isn't finished yet. */
  rest = ''
  code: string | null = null
  robotId: string | null = null
  /** The steps that are behind it. */
  reached = new Set<CableStep>()
  stuck: CableStep | null = null

  feed(text: string): void {
    // MicroPython ends lines with \r\n; the raw prompt and its control signs are not for reading.
    // eslint-disable-next-line no-control-regex
    this.rest += text.replace(/[\x00-\x07\x0b-\x1a]|\x1b\[[0-9;]*[A-Za-z]/g, '')
    const parts = this.rest.split('\n')
    this.rest = parts.pop()!.slice(-2000)
    for (const line of parts) this.line(line.replace(/^OK(?=\S)/, ''))
    if (this.lines.length > 600) this.lines.splice(0, this.lines.length - 500)
  }

  private line(line: string): void {
    // The prompts of MicroPython itself, which only the computer on the other side needs.
    if (/^>?\s*(raw REPL; CTRL-B to exit)?$|^>>> $/.test(line) && line) return
    this.lines.push(line)
    const found = explainLine(line)
    if (!found) return
    if (found.key === 'starting') this.again()
    this.findings = [...this.findings.filter((f) => f.key !== found.key), found].slice(-8)
    if (found.code) {
      this.code = found.code
      this.robotId = found.robotId ?? null
    }
    if (found.key === 'pair' && found.step === 'pair') this.code = null
    if (!found.step) return
    const at = cableSteps.findIndex((s) => s.key === found.step)
    if (found.reached) {
      for (const s of cableSteps.slice(0, at + 1)) this.reached.add(s.key)
      this.stuck = null
      // What was wrong on the way here is over.
      this.findings = this.findings.filter((f) => f === found || !f.step || f.tone === 'good' || cableSteps.findIndex((s) => s.key === f.step) > at)
    } else if (found.tone !== 'info') {
      for (const s of cableSteps.slice(at)) this.reached.delete(s.key)
      this.stuck = found.step
    }
  }

  /** It starts over: nothing is reached yet, and old trouble may not be there any more. */
  again(): void {
    this.reached.clear()
    this.stuck = null
    this.code = null
    // (A crash is explained by lines from before the restart: that one stays until it gets further.)
    this.findings = this.findings.filter((f) => ['crash', 'brownout', 'panic', 'memory', 'syntax', 'rescue'].includes(f.key) || f.key.startsWith('import-'))
  }

  /** The question on the last line, when a program is waiting for an answer. */
  get question(): string | null {
    const text = this.rest.trimEnd()
    return /[:?\]]$/.test(text) && text.length > 3 && !text.startsWith('>>>') ? text : null
  }
}

/** Buttons for the questions the check-up and the board tests ask. Null: only a text box will do. */
export function answersTo(question: string): { label: string; send: string }[] | null {
  if (/\[y\/N\]$/.test(question)) return [{ label: 'Yes', send: 'y' }, { label: 'No', send: '' }]
  if (/Enter = yes, n = no, r = again:$/.test(question)) return [{ label: 'Yes, it worked', send: '' }, { label: 'No', send: 'n' }, { label: 'Once more', send: 'r' }]
  if (/Enter to go on, r to try again:$/.test(question)) return [{ label: 'Go on', send: '' }, { label: 'Try again', send: 'r' }]
  if (/l \(left\), r \(right\) or n \(none\), then Enter:$/.test(question)) return [{ label: 'Left', send: 'l' }, { label: 'Right', send: 'r' }, { label: 'Neither', send: 'n' }]
  if (/press Enter( to go on| when ready)?[^:]*:?$/i.test(question) && !/type/i.test(question)) return [{ label: 'Go on', send: '' }]
  return null
}
