import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { allReplyKeys, matchCommand, normalizeHeard, parseDuration, replyKeys, replyPlaceholders, spokenDate, spokenDuration, spokenTime, voiceCommands } from '../shared/commands'
import { gestureKeys } from '../shared/face'
import { defaultReplies } from '../shared/replies'
import { HOUSE_RULES_ID, fillTemplate, parsePersonality, speechify } from '../shared/personality'
import { spokenPieces } from '../shared/stream'
import { sampleVarsFor } from '../server/utils/samples'

const dir = join(__dirname, '..', 'personalities')
const files = readdirSync(dir).filter((f) => f.endsWith('.md'))
const personalities = files.filter((f) => !f.startsWith('_')).map((f) => parsePersonality(f.replace('.md', ''), readFileSync(join(dir, f), 'utf8'), true))

describe('personality files', () => {
  it('ships the house rules and six characters', () => {
    expect(files).toContain(`${HOUSE_RULES_ID}.md`)
    expect(personalities.map((p) => p.id).sort()).toEqual(['grumble', 'moss', 'nova', 'pico', 'reginald', 'sparky'])
  })

  it('each one has a prompt and a line for every built-in command', () => {
    for (const p of personalities) {
      expect(p.prompt.length, p.id).toBeGreaterThan(200)
      expect(p.prompt, p.id).not.toMatch(/## Replies/)
      for (const key of replyKeys) expect(p.replies[key]?.length ?? 0, `${p.id}: ${key}`).toBeGreaterThan(0)
    }
  })

  it('only uses placeholders the server fills in', () => {
    const known = new Set(Object.keys(replyPlaceholders))
    for (const p of [...personalities, { id: 'defaults', replies: defaultReplies }]) {
      for (const [key, lines] of Object.entries(p.replies)) {
        for (const line of lines) for (const m of line.matchAll(/\{(\w+)\}/g)) expect(known.has(m[1]!), `${p.id} ${key}: {${m[1]}}`).toBe(true)
      }
    }
  })

  it('reads the front matter', () => {
    const r = personalities.find((p) => p.id === 'reginald')!
    expect(r.name).toBe('Reginald')
    expect(r.voice).toBe('en_GB-alan-medium')
    expect(r.color).toMatch(/^#/)
    expect(personalities.find((p) => p.id === 'grumble')!.owner).toBe('boss')
  })

  it('fills templates and leaves no braces behind', () => {
    expect(fillTemplate('Hi {owner}, it is {time}.{nope}', { owner: 'Siobhan', time: 'ten past five' })).toBe('Hi Siobhan, it is ten past five.')
  })
})

describe('speaking like a person', () => {
  it('drops chatbot openers and closers', () => {
    expect(speechify('Certainly! Great question! It is sunny. Let me know if you need anything else!').text).toBe('It is sunny.')
    expect(speechify('As an AI, I don\'t have feelings. But I like rain.').text).toBe('But I like rain.')
  })

  it('says symbols as words and removes markdown and emoji', () => {
    expect(speechify('**Today**: 22°C — 40% rain 🌧️').text).toBe('Today: 22 degrees, 40 percent rain')
    expect(speechify('- one\n- two').text).toBe('One, two')
  })

  it('keeps decimals and ellipses intact', () => {
    expect(speechify('It is 3.5 degrees. Flipping... tails!').text).toBe('It is 3.5 degrees. Flipping... tails!')
  })

  it('caps the length', () => {
    expect(speechify('One. Two. Three. Four. Five. Six.').text).toBe('One. Two. Three. Four.')
  })

  it('turns stage directions into gestures', () => {
    expect(speechify('Watch this! *dance*', { gestures: gestureKeys })).toEqual({ text: 'Watch this!', gesture: 'dance' })
    expect(speechify('La la la. *dance* That\'s the song.', { gestures: gestureKeys })).toEqual({ text: 'La la la. That\'s the song.', gesture: 'dance' })
    expect(speechify('*dance*', { gestures: gestureKeys })).toEqual({ text: 'dance', gesture: 'dance', silent: true })
  })

  it.each([
    ['*sighs* Fine. It is Monday.', 'Fine. It is Monday.'],
    ['*tilts head* hmm, maybe.', 'Hmm, maybe.'],
    ['*Beep boop!* Morning.', 'Morning.'],
    ['Oh well *shrugs*', 'Oh well'],
    ['Right. *goes back to sleep* Night.', 'Right. Night.'],
  ])('leaves out an action: %s', (said, spoken) => {
    expect(speechify(said, { gestures: gestureKeys }).text).toBe(spoken)
  })

  it.each([
    // As it happened: every title was in italics, and every title was gone.
    ['Copy that, commander: *The Long Tide* arrived May fifth. *Quiet Harbour* is also at four point eight.', 'Copy that, commander: The Long Tide arrived May fifth. Quiet Harbour is also at four point eight.'],
    ['For a holiday pick, *Snowed Under* has four point six.', 'For a holiday pick, Snowed Under has four point six.'],
    ['*Dune*.', 'Dune.'],
    ['*Dune*', 'Dune'],
    ['It\'s *Dances with Wolves*', 'It\'s Dances with Wolves'],
    ['*Dances with Wolves* won seven.', 'Dances with Wolves won seven.'],
    ['Try *Who\'s There? A Story* tonight.', 'Try Who\'s There? A Story tonight.'],
    ['That is *so* good, do the *wave*.', 'That is so good, do the wave.'],
    ['I\'d go for _Dune_ or **Emma**.', 'I\'d go for Dune or Emma.'],
    ['You want [1984](https://a.example/b_(novel)).', 'You want 1984.'],
    ['It was <cite index="1-2">Marie Curie</cite>.', 'It was Marie Curie.'],
    ['It came out in 2026. It won.', 'It came out in 2026. It won.'],
    ['42. That is the answer.', '42. That is the answer.'],
    ['Port 8095. Open it.', 'Port 8095. Open it.'],
    ['It\'s #1 this week.', 'It\'s number 1 this week.'],
    ['5 * 3 * 2 is 30.', '5 times 3 times 2 is 30.'],
    ['Three to try:\n1. Dune\n2. Emma\n3. Ulysses', 'Three to try: Dune, Emma, Ulysses'],
  ])('never loses what the answer is about: %s', (said, spoken) => {
    expect(speechify(said, { gestures: gestureKeys }).text).toBe(spoken)
    // The same when it is spoken while it is still being written.
    const pieces = spokenPieces(said).map((piece) => speechify(piece, { gestures: gestureKeys, maxSentences: 6 }).text)
    expect(pieces.join(' ')).toBe(spoken)
  })
})

describe('voice commands', () => {
  const m = (s: string) => matchCommand(s, 'Pico', personalities.map((p) => p.name))

  it('every command has a reply in Pico', () => {
    const pico = personalities.find((p) => p.id === 'pico')!
    for (const c of voiceCommands) for (const r of c.replies) expect(pico.replies[r] ?? defaultReplies[r], r).toBeTruthy()
  })

  it('a character only has lines the server knows how to use', () => {
    for (const p of personalities) for (const key of Object.keys(p.replies)) expect(allReplyKeys, `${p.id}: ${key}`).toContain(key)
  })

  it('recognises everyday phrasings', () => {
    expect(m('Hey Pico, what time is it?')?.key).toBe('time')
    expect(m('What\'s the time please')?.key).toBe('time')
    expect(m('What day is it today?')?.key).toBe('date')
    expect(m('Is it going to rain today?')?.key).toBe('weather')
    expect(m('Tell me a joke.')?.key).toBe('joke')
    expect(m('Good night')?.key).toBe('sleep')
    expect(m('Never mind')?.key).toBe('stop')
    expect(m('Thank you')?.key).toBe('thanks')
    expect(m('Flip a coin')?.key).toBe('coin')
    expect(m('Captain Nova, roll the dice')?.key).toBe('dice')
  })

  it('leaves real questions to the AI', () => {
    expect(m('What time is it in Tokyo?')?.key).toBe('time_in')
    expect(m('What is the capital of Peru?')).toBeNull()
    expect(m('Why is the sky blue?')).toBeNull()
    expect(m('Tell me a joke about cats')).toBeNull()
  })

  it('understands timers', () => {
    expect(m('Set a timer for 5 minutes')).toEqual({ key: 'timer_set', seconds: 300 })
    expect(m('ten minute timer')).toEqual({ key: 'timer_set', seconds: 600 })
    expect(m('timer for an hour and a half')).toEqual({ key: 'timer_set', seconds: 5400 })
    expect(m('remind me in half an hour')).toEqual({ key: 'timer_set', seconds: 1800 })
    expect(m('set a timer for twenty five seconds')).toEqual({ key: 'timer_set', seconds: 25 })
    expect(m('cancel the timer')?.key).toBe('timer_cancel')
    expect(m('how long is left')?.key).toBe('timer_left')
    expect(parseDuration('1 hour 30 minutes')).toBe(5400)
  })

  it('switches personalities by name', () => {
    expect(m('Switch to Grumble')).toEqual({ key: 'switch', target: 'grumble' })
    expect(m('switch to Pico')).toEqual({ key: 'switch', target: 'pico' })
    expect(m('change personality to captain nova')).toEqual({ key: 'switch', target: 'captain nova' })
    expect(m('next personality')).toEqual({ key: 'switch', target: 'next' })
    expect(m('be reginald')).toEqual({ key: 'switch', target: 'reginald' })
    expect(m('be quiet')?.key).toBe('stop')
  })

  it('strips greetings and fillers', () => {
    expect(normalizeHeard('Okay Pico, can you tell me the time please?', 'Pico')).toBe('tell me the time')
  })
})

describe('numbers in words', () => {
  it('says the time like a person', () => {
    const at = (h: number, m: number) => spokenTime(new Date(2026, 11, 12, h, m))
    expect(at(15, 20)).toBe('twenty past three')
    expect(at(15, 45)).toBe('quarter to four')
    expect(at(9, 0)).toBe('nine o\'clock')
    expect(at(12, 0)).toBe('midday')
    expect(at(17, 7)).toBe('five oh seven')
    expect(at(23, 30)).toBe('half past eleven')
  })

  it('says dates and durations', () => {
    expect(spokenDate(new Date(2026, 11, 12))).toBe('Saturday the twelfth of December')
    expect(spokenDuration(300)).toBe('five minutes')
    expect(spokenDuration(5400)).toBe('an hour and a half')
    expect(spokenDuration(3900)).toBe('an hour and five minutes')
    expect(spokenDuration(90)).toBe('a minute and thirty seconds')
  })
})

// The cheat sheet's examples (Things to say, the lines on the Personality page). One placeholder
// means different things in different replies, so a reply can have its own example values.
describe('examples on the cheat sheet', () => {
  it('only has examples for replies that exist, and that those replies use', () => {
    for (const [key, vars] of Object.entries(sampleVarsFor)) {
      expect(allReplyKeys, key).toContain(key)
      const lines = [...(defaultReplies[key] ?? []), ...personalities.flatMap((p) => p.replies[key] ?? [])].join(' ')
      // Replies of one game share their examples, so not every value is used by every reply: one must be.
      expect(Object.keys(vars).some((name) => lines.includes(`{${name}}`)), `none of the lines of ${key} use its examples (${Object.keys(vars).join(', ')})`).toBe(true)
    }
  })

  it('reads the way the robot would say it', () => {
    const say = (key: string) => speechify(fillTemplate(defaultReplies[key]![0]!, sampleVarsFor[key]!)).text
    expect(say('time_in')).toBe('In Tokyo it\'s ten past nine in the evening.')
    expect(say('convert')).toBe('Five miles is about eight kilometres.')
    expect(say('moon')).toMatch(/^The moon is a waxing crescent tonight, thirty percent lit\./)
    // No example leaves its sentence with doubled punctuation or a stray gap.
    for (const [key, vars] of Object.entries(sampleVarsFor)) {
      for (const line of defaultReplies[key] ?? []) {
        // Placeholders the general examples fill (the owner's name, the time) are not this test's business.
        const text = speechify(fillTemplate(line, vars)).text.replace(/\{\w+\}/g, 'x')
        expect(text, key).not.toMatch(/\.\.|\s{2,}|\s[.,!?]/)
      }
    }
  })
})
