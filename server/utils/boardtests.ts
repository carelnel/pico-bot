// The board tests (boardtests/*.py) with the lines at their top rewritten for one board and its pins.
import { board as boardDef } from '../../shared/boards'
import { boardBlock, boardTests, withBoard } from '../../shared/help'
import { assetText } from './assetText'

export interface FilledTest { file: string; title: string; about: string; needs: string; source: string }

/** `pins` is what the Build & flash page was told, as JSON: {"lcd_cs": 18, ...}. Unknown names and non-numbers are dropped. */
export async function filledTests(boardKey: string, pinsJson?: string): Promise<FilledTest[]> {
  const b = boardDef(boardKey)
  let pins: Record<string, number> = {}
  try {
    const given: unknown = pinsJson ? JSON.parse(pinsJson) : {}
    if (given && typeof given === 'object') {
      pins = Object.fromEntries(Object.entries(given as Record<string, unknown>).filter((e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) >= -1 && (e[1] as number) <= 48))
    }
  } catch {
    // Not JSON: the board's standard pins are used.
  }
  const block = boardBlock(b, pins)
  const storage = useStorage('assets:boardtests')
  const out: FilledTest[] = []
  for (const t of boardTests) {
    const source = assetText(await storage.getItem(`${t.file}.py`))
    if (source === null) throw createError({ statusCode: 500, statusMessage: `The board test ${t.file}.py is missing from this server's build.` })
    out.push({ ...t, source: withBoard(source, block) })
  }
  return out
}
