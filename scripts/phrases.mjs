// Prints how well the robot understands the test phrases in tests/phrases.ts, group by group, next to
// how the fixed phrases alone do (no respelling, no splitting, no follow-ups). Run it after changing shared/commands.ts,
// shared/understand.ts or shared/hearing.ts:
//
//   node scripts/phrases.mjs          the scores
//   node scripts/phrases.mjs --wrong  and every phrase it gets wrong
//
// It runs the scoring through vitest, so the TypeScript needs no build step.
import { spawnSync } from 'node:child_process'

const wrong = process.argv.includes('--wrong')
const run = spawnSync('npx', ['vitest', 'run', 'tests/understand.test.ts', '-t', 'scorecard', '--reporter=dot'], { encoding: 'utf8', env: { ...process.env, PHRASE_SCORES: wrong ? 'wrong' : 'on' } })
const out = `${run.stdout}\n${run.stderr}`
const card = out.split('\n').filter((l) => l.startsWith('|') || l.startsWith('  ! '))
console.log(card.length ? card.join('\n') : out)
process.exit(run.status ?? 1)
