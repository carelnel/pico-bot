// Setting up a board through the browser, without a browser: the same code against a real
// MicroPython in a terminal and against a pretend chip that speaks the flasher's protocol.
// Without a `micropython` binary (see tests/firmware/README.md) the first part is skipped.
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PythonError } from '../../app/lib/cable/board'
import { flash } from '../../app/lib/cable/flash'
import { Line } from '../../app/lib/cable/line'
import type { CablePort } from '../../app/lib/cable/line'
import { Cancelled, greet, setUp } from '../../app/lib/cable/setup'
import type { Answer, Hands, Job, Question } from '../../app/lib/cable/setup'
import { hasBigMemory, imageTrouble } from '../../shared/espimage'
import { findMicropython, programFiles } from '../firmware/bench'
import { BoardPort, ChipPort, pretendImage } from './ports'

const micropython = findMicropython()
const folder = (files: Record<string, string> = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'pico-bot-cable-'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  return dir
}
const plugged: BoardPort[] = []
const board = (dir: string, as?: { platform: string; machine: string }) => {
  const p = new BoardPort(micropython!, dir, as)
  plugged.push(p)
  return p
}
afterEach(() => {
  for (const p of plugged.splice(0)) p.unplug()
})
const LOOP = 'import time\nprint("pico-bot starts in 3 s")\nwhile True:\n    print("busy")\n    time.sleep(0.05)\n'

describe.skipIf(!micropython)('MicroPython on the other end of the cable', () => {
  it('stops a robot that is running, and looks at what is there', async () => {
    const dir = folder({ 'main.py': LOOP, 'config.py': 'ROBOT_NAME = "Zoë"\nBOARD = "firebeetle2_s3"\n', 'version.py': 'VERSION = "0.9.0"\n', 'robot.json': '{"id": "pb-1", "paired": true}' })
    const b = (await greet(board(dir)))!
    await b.fresh()
    const info = await b.look()
    expect(info.robot).toEqual({ name: 'Zoë', board: 'firebeetle2_s3', firmware: '0.9.0', id: 'pb-1', paired: true })
    expect(info.platform).toBe('esp32')
    expect(info.version).toEqual([1, 29, 0])
    expect(info.memory).toBeGreaterThan(2_000_000)
    expect(info.files.sort()).toEqual(['config.py', 'main.py', 'robot.json', 'version.py'])
    await b.line.stop()
  })

  it('passes on what went wrong in a piece of Python, and goes on after it', async () => {
    const b = (await greet(board(folder())))!
    await expect(b.run('print("a")\nraise ValueError("no such pin")')).rejects.toThrow(PythonError)
    await expect(b.run('x = = 1')).rejects.toThrow(/SyntaxError/)
    expect(await b.run('print("still here")')).toBe('still here\r\n')
    // Far more than the board takes at a time.
    expect(await b.run(`s = '''${'0123456789'.repeat(3000)}'''\nprint(len(s))`)).toBe('30000\r\n')
    await b.line.stop()
  })

  it('answers a program that asks questions', async () => {
    const b = (await greet(board(folder())))!
    let seen = ''
    b.line.onText = (t) => (seen += t)
    await b.begin('a = input("Did it light up? [y/N] ")\nprint("you said", a)')
    await expect.poll(() => seen).toContain('[y/N] ')
    await b.line.write('y\r')
    expect(await b.finish(5000)).toContain('you said y')
    await b.line.stop()
  })

  it('copies the whole robot, byte for byte, and starts it', async () => {
    const dir = folder({ 'update.json': '{}', 'boot_fails': '2 0', 'net.py.old': 'x', 'half.py.usb': 'x', 'robot.json': '{"id": "keep"}' })
    const b = (await greet(board(dir)))!
    const files = { ...(await programFiles()), 'main.py': LOOP, 'config.py': 'ROBOT_NAME = "Zoë"\n' }
    let last = 0
    await b.put(Object.entries(files).map(([name, content]) => ({ name, content })), { progress: (done, total) => (last = done / total) })
    expect(last).toBe(1)
    for (const [name, content] of Object.entries(files)) expect(readFileSync(join(dir, name), 'utf8') === content, name).toBe(true)
    // What an update over Wi-Fi left behind is gone; what the robot remembers is not.
    expect(readdirSync(dir).sort()).toEqual([...Object.keys(files), 'robot.json'].sort())
    let seen = ''
    b.line.onText = (t) => (seen += t)
    await b.restart()
    await expect.poll(() => seen, { timeout: 5000 }).toContain('busy')
    await b.line.stop()
  }, 60_000)

  it('leaves the robot as it was when the cable comes out halfway', async () => {
    const dir = folder({ 'main.py': 'print("old")\n' })
    const port = board(dir)
    const b = (await greet(port))!
    const big = 'x = 1\n'.repeat(20_000)
    await expect(b.put([{ name: 'main.py', content: big }, { name: 'net.py', content: big }], { progress: (done) => done > 60_000 && port.unplug() })).rejects.toMatchObject({ kind: 'gone' })
    expect(readFileSync(join(dir, 'main.py'), 'utf8')).toBe('print("old")\n')
  })

  it('forgets the pairing only when asked', async () => {
    const dir = folder({ 'robot.json': '{}', 'settings.json': '{}', 'notes.json': '{}' })
    const b = (await greet(board(dir)))!
    await b.put([{ name: 'main.py', content: '' }], { forget: true })
    expect(readdirSync(dir)).toEqual(['main.py'])
    await b.line.stop()
  })
})

const job = (more: Partial<Job> = {}): Job => ({ family: 'esp32s3', files: [{ name: 'main.py', content: LOOP }, { name: 'config.py', content: 'ROBOT_NAME = "New"\n' }], image: async () => pretendImage(), ...more })
function hands(answers: Partial<Record<Question['about'], Answer>>, ports: CablePort[] = []) {
  const asked: string[] = []
  const steps: string[] = []
  const h: Hands = {
    ask: async (q) => (asked.push(q.about), answers[q.about] ?? { go: false }),
    again: async (which, byHand) => (asked.push(`${which}${byHand ? ' by hand' : ''}`), ports.shift()!),
    report: (step) => steps.at(-1) !== step && steps.push(step),
  }
  return { h, asked, steps }
}

describe.skipIf(!micropython)('the whole set-up', () => {
  it('puts everything on a brand-new board', async () => {
    const chip = new ChipPort({ byHand: true })
    const dir = folder()
    const { h, asked, steps } = hands({}, [board(dir)])
    const { board: b, info } = await setUp(chip, job(), h)
    expect(steps).toEqual(['looking', 'micropython', 'flashing', 'checking', 'looking', 'copying', 'starting'].filter((s, i) => !(s === 'looking' && i === 4)))
    expect(asked).toEqual(['board'])
    expect(Buffer.compare(chip.flash.subarray(0, 300_000), Buffer.from(pretendImage()))).toBe(0)
    expect(info.robot).toBeNull()
    expect(readdirSync(dir).sort()).toEqual(['config.py', 'main.py'])
    await b.line.stop()
  }, 30_000)

  it('leaves a good MicroPython alone, and asks about the robot that is on it', async () => {
    const dir = folder({ 'main.py': 'print("old")', 'config.py': 'ROBOT_NAME = "Old"\n', 'robot.json': '{"id": "x"}' })
    const { h, asked } = hands({ robot: { go: true, keepConfig: true } })
    const { board: b } = await setUp(board(dir), job(), h)
    expect(asked).toEqual(['robot'])
    expect(readFileSync(join(dir, 'config.py'), 'utf8')).toContain('Old')
    expect(readFileSync(join(dir, 'main.py'), 'utf8')).toBe(LOOP)
    expect(readdirSync(dir)).toContain('robot.json')
    await b.line.stop()
  })

  it('touches nothing when the answer is no', async () => {
    const dir = folder({ 'main.py': 'print("somebody else")' })
    const { h, asked } = hands({})
    const port = board(dir)
    await expect(setUp(port, job(), h)).rejects.toThrow(Cancelled)
    expect(asked).toEqual(['stranger'])
    expect(readFileSync(join(dir, 'main.py'), 'utf8')).toBe('print("somebody else")')
    expect(port.readable).toBeNull()
  })

  it('replaces a MicroPython that can\'t use the big memory, after asking', async () => {
    const small = board(folder())
    const { h, asked } = hands({ wipe: { go: true } }, [new ChipPort(), board(folder())])
    // (The pretend board has 8 MB; here it says it has little.)
    const answer = (small as unknown as { disguise: (d: Buffer) => Buffer })
    const plain = answer.disguise.bind(small)
    answer.disguise = (d) => Buffer.from(plain(d).toString('latin1').replace(/"memory": \d+/, '"memory": 200000'), 'latin1')
    const { board: b } = await setUp(small, job(), h)
    expect(asked).toEqual(['wipe', 'chip', 'board'])
    expect(small.gone).toBe(true)
    await b.line.stop()
  }, 30_000)

  it('says so when it is another board', async () => {
    const pico = () => board(folder(), { platform: 'rp2', machine: 'Raspberry Pi Pico W with RP2040' })
    await expect(setUp(pico(), job(), hands({}).h)).rejects.toThrow(/Raspberry Pi Pico W/)
    await expect(setUp(new ChipPort(), job({ family: 'rp2' }), hands({}).h)).rejects.toThrow(/ESP32-S3, not a Pico/)
    const { board: b } = await setUp(pico(), job({ family: 'rp2' }), hands({}).h)
    await b.line.stop()
  })

  it('tries again by hand when the cable drops out while flashing', async () => {
    const first = new ChipPort()
    first.quitAfter = 1
    const { h, asked } = hands({}, [new ChipPort({ byHand: true }), board(folder())])
    const { board: b } = await setUp(first, job(), h)
    expect(asked).toEqual(['chip by hand', 'board'])
    await b.line.stop()
  }, 30_000)

  it('updates a robot\'s program and nothing else', async () => {
    const dir = folder({ 'main.py': 'print("old")', 'config.py': 'ROBOT_NAME = "Old"\n' })
    const files = [{ name: 'main.py', content: LOOP }]
    const { board: b } = await setUp(board(dir), job({ files, onlyProgram: true }), hands({}).h)
    expect(readFileSync(join(dir, 'main.py'), 'utf8')).toBe(LOOP)
    await b.line.stop()
    await expect(setUp(board(folder()), job({ files, onlyProgram: true }), hands({}).h)).rejects.toThrow(/no config.py/)
  })
})

describe('the flasher', () => {
  it('wipes the chip, writes the image, checks it and starts it', async () => {
    for (const byHand of [false, true]) {
      const chip = new ChipPort({ byHand })
      const seen: string[] = []
      let how = ''
      chip.onRestart = (h) => (how = h)
      await flash(chip, pretendImage(), (r) => seen.push(r.stage))
      expect(chip.erased).toBe(1)
      expect(Buffer.compare(chip.flash.subarray(0, 300_000), Buffer.from(pretendImage()))).toBe(0)
      expect([...new Set(seen)]).toEqual(['connecting', 'erasing', 'writing', 'done'])
      expect(how).toBe(byHand ? 'watchdog' : 'line')
      expect(chip.readable).toBeNull()
    }
  }, 30_000)

  it('notices damage, and another chip', async () => {
    const chip = new ChipPort()
    chip.spoil = true
    await expect(flash(chip, pretendImage(), () => {})).rejects.toThrow(/written/)
    await expect(flash(new ChipPort({ chip: 5 }), pretendImage(), () => {})).rejects.toThrow(/another chip|download mode/)
  }, 30_000)

  it('refuses files that are not the right MicroPython', () => {
    expect(imageTrouble(pretendImage())).toBeNull()
    expect(imageTrouble(pretendImage(0))).toMatch(/another chip/)
    expect(imageTrouble(new TextEncoder().encode('<html>'))).toMatch(/not a MicroPython file/)
    const app = pretendImage()
    app[0x8000] = 0
    expect(imageTrouble(app)).toMatch(/only a part/)
    expect(hasBigMemory(pretendImage())).toBe(true)
    expect(hasBigMemory(new Uint8Array(1000).fill(79))).toBe(false)
  })
})

describe('the line', () => {
  it('says so when the port is taken or goes away', async () => {
    const chip = new ChipPort()
    await chip.open({ baudRate: 1 })
    await expect(new Line(chip).start()).rejects.toMatchObject({ kind: 'refused' })
    const other = new ChipPort()
    const line = new Line(other)
    await line.start()
    let gone = false
    line.onGone = () => (gone = true)
    const waiting = line.until('never', 5000)
    other.vanish()
    await expect(waiting).rejects.toMatchObject({ kind: 'gone' })
    await expect.poll(() => gone).toBe(true)
    expect(other.readable).toBeNull()
  })
})
