import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { board, boards, partGuides, pinDefs, pinName } from '../shared/boards'
import { commandGroups, voiceCommands } from '../shared/commands'
import { boardBlock, boardTests, helpGroups, helpItems, robotFiles, withBoard } from '../shared/help'
import { programFiles } from '../server/utils/firmware'

// Three pages of the documentation are written from the same data the portal shows, so they can't
// go stale: docs/troubleshooting.md, docs/wiring.md and docs/things-to-say.md.
// After changing shared/help.ts, shared/boards.ts or shared/commands.ts, rewrite them with:
//   UPDATE_DOCS=1 pnpm test docs
const root = join(__dirname, '..')
const note = (from: string) => `<!-- Written from ${from} by tests/docs.test.ts. Don't edit by hand: change that file, then run UPDATE_DOCS=1 pnpm test docs -->`

function troubleshooting(): string {
  const out = [note('shared/help.ts'), '', '# When something doesn\'t work', '',
    'Start from what you see. Each entry lists what to check, most likely first. Many end in a *board test*: a small program you paste into Thonny that tries one part and says in plain words what is wrong. The portal\'s **Help** page has the same list with a search box, and hands out the tests with your board\'s pins filled in.', '',
    'On the server, `pico-bot doctor` (as root) checks the services, the port, the firewall, the disk, the speech models and the internet connection.', '',
    '## Board tests', '',
    'The files are in [`boardtests/`](../boardtests). As they are in the repository they carry the FireBeetle 2\'s standard pins; the portal\'s Help page fills in another board\'s. Once the robot\'s files are on the board, a test uses the pins in its `config.py` instead.', '',
    'To run one: plug the robot into your computer, open Thonny, press the red **Stop** button, **File → New**, paste the test, press the green **Run** button (F5), and answer in the Shell. Nothing is saved on the board.', '',
    'A finished robot also has a guided check-up of its own: in Thonny\'s Shell, press Stop, then type `import checkup` and `checkup.run()` (or `checkup.run(\'mic\')` for one part). It uses the robot\'s own program, so it needs the robot\'s files on the board; the board tests below need nothing but MicroPython and also find swapped wires.', '',
    '| # | Test | What it does | You |', '| --- | --- | --- | --- |',
    ...boardTests.map((t) => `| ${Number(t.file.slice(0, 2))} | [${t.title}](../boardtests/${t.file}.py) | ${t.about} | ${t.needs} |`), '']
  for (const g of helpGroups) {
    out.push(`## ${g}`, '')
    for (const i of helpItems.filter((x) => x.group === g)) {
      out.push(`### ${i.symptom}`, '')
      if (i.likely) out.push(`**Most likely:** ${i.likely}`, '')
      i.steps.forEach((s, n) => out.push(`${n + 1}. ${s}`))
      if (i.test) out.push('', `Board test ${Number(i.test.slice(0, 2))} settles it: [\`${i.test}.py\`](../boardtests/${i.test}.py).`)
      out.push('')
    }
  }
  return out.join('\n')
}

function wiring(): string {
  const out = [note('shared/boards.ts'), '', '# Wiring, part by part', '',
    'Which wire goes where on each board. These are the standard pins; any of them can be changed on the portal\'s **Build & flash** page, which also draws them on a picture of your board and warns when a pin is used twice.', '',
    'Wire one part, test it with its [board test](troubleshooting.md#board-tests), then wire the next.', '',
    '## Power', '',
    '| Board | 5 V for the matrix, amplifier and servos | 3V3 for the screen, microphone, touch, knob and sensor |', '| --- | --- | --- |',
    ...boards.map((b) => `| ${b.label} | ${b.power5v} | 3V3 pin |`), '',
    'Every part\'s GND goes to a GND pin of the board. Use a 5 V 2 A USB supply: a computer\'s USB socket is enough for the screen and the matrix, not for servos and a loud speaker.', '']
  for (const g of partGuides) {
    out.push(`## ${g.name}`, '', `**Power:** ${g.supply}`, '')
    out.push(`| Its pin | ${boards.map((b) => b.label).join(' | ')} |`, `| --- | ${boards.map(() => '---').join(' | ')} |`)
    for (const key of g.pins) {
      const def = pinDefs.find((p) => p.key === key)!
      out.push(`| ${def.label} | ${boards.map((b) => pinName(b, b.pins[key]!, key)).join(' | ')} |`)
    }
    out.push('', ...g.notes.map((n) => `- ${n}`), '')
  }
  out.push('## Talk button', '', 'Nothing to wire: the board\'s own button does it (BOOT on a FireBeetle 2 or ESP32-S3, BOOTSEL on a Pico). Hold it while you speak. For a bigger button, wire one from any free pin to GND and type that pin on Build & flash.', '',
    '## Notes per board', '')
  for (const b of boards) {
    out.push(`### ${b.label}`, '', ...b.notes.map((n) => `- ${n}`))
    if (b.shared) out.push(`- Pins ${b.shared.pins.map((n) => pinName(b, n)).join(', ')} are shared with ${b.shared.what}: ${b.shared.advice}`)
    out.push('')
  }
  return out.join('\n')
}

function thingsToSay(): string {
  const out = [note('shared/commands.ts'), '', '# Things to say', '',
    `The ${voiceCommands.length} commands below are answered at once, without the AI, in the words of the robot's current personality. Anything else you say goes to the AI (when Claude, OpenAI or your own AI is set up on the **Brain** page), which can also set reminders and add to lists while it chats.`, '',
    'Hold the talk button while you speak, or say the wake word first if you switched one on. The portal\'s **Things to say** page is this list with a search box and a box to try a phrase.', '']
  for (const g of commandGroups) {
    const list = voiceCommands.filter((c) => c.group === g)
    if (!list.length) continue
    out.push(`## ${g}`, '', '| Say | What happens | Needs |', '| --- | --- | --- |')
    for (const c of list) out.push(`| ${c.examples.map((e) => `"${e}"`).join('<br>')} | ${c.does.replace(/\|/g, '/')} | ${c.needs ?? ''} |`)
    out.push('')
  }
  return out.join('\n')
}

const pages: [string, () => string][] = [['docs/troubleshooting.md', troubleshooting], ['docs/wiring.md', wiring], ['docs/things-to-say.md', thingsToSay]]

describe('documentation written from data', () => {
  for (const [file, make] of pages) {
    it(`${file} is up to date (UPDATE_DOCS=1 pnpm test docs rewrites it)`, () => {
      const want = make()
      if (process.env.UPDATE_DOCS) writeFileSync(join(root, file), want)
      expect(readFileSync(join(root, file), 'utf8')).toBe(want)
    })
  }
})

describe('board tests', () => {
  const dir = join(root, 'boardtests')
  it('has a file for every test in the list, and no others', () => {
    expect(readdirSync(dir).filter((f) => f.endsWith('.py')).sort()).toEqual(boardTests.map((t) => `${t.file}.py`).sort())
  })
  it('carries the FireBeetle\'s pins as they are in the repository', () => {
    const block = boardBlock(board('firebeetle2_s3'))
    for (const t of boardTests) expect(readFileSync(join(dir, `${t.file}.py`), 'utf8'), t.file).toContain(block)
  })
  it('can be rewritten for every board, with pins of one\'s own', () => {
    const source = readFileSync(join(dir, '03_screen.py'), 'utf8')
    for (const b of boards) {
      const filled = withBoard(source, boardBlock(b, { lcd_cs: 33, nonsense: 5 }))
      expect(filled).toContain(`BOARD_NAME = '${b.label}'`)
      expect(filled).toContain("'lcd_cs': 33")
      expect(filled).not.toContain('nonsense')
      expect(filled.match(/# --- end board ---/g)).toHaveLength(1)
      expect(filled).toContain('def colours(baud):')
    }
  })
  it('knows every file a robot has', () => {
    expect([...robotFiles].sort()).toEqual([...programFiles, 'config.py'].sort())
  })
  it('share the same opening lines, so a fix in one is made in all', () => {
    const helper = (f: string) => {
      const s = readFileSync(join(dir, f), 'utf8')
      return s.slice(s.indexOf('# --- end board ---'), s.indexOf('        print(line)\n') + 20)
    }
    const first = helper('01_board.py')
    expect(first).toContain('def ask(question):')
    for (const t of boardTests) expect(helper(`${t.file}.py`), t.file).toBe(first)
  })
})

describe('help', () => {
  it('has unique ids, and only points at tests and groups that exist', () => {
    expect(new Set(helpItems.map((i) => i.id)).size).toBe(helpItems.length)
    for (const i of helpItems) {
      expect(helpGroups).toContain(i.group)
      if (i.test) expect(boardTests.map((t) => t.file)).toContain(i.test)
      expect(i.steps.length).toBeGreaterThan(0)
    }
  })
})
