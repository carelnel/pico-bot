// Two robots talking to each other: the scripts they know by heart, and how one that the AI wrote is
// read. A script is a handful of lines, "A" for the robot that begins and "B" for the other, with a
// look in brackets like a scene of a story:
//
//   A: [happy wave] Psst. {b}. Are you awake?
//   B: [sleepy] I am now.
//
// {a} and {b} are the robots' names, {topic} is what they were asked to talk about, and {a_joke},
// {b_how} and so on are lines from their own personalities, so the same script sounds different
// with other robots.
import type { Scene } from './stories'
import { parseScene } from './stories'

export interface BanterLine extends Scene {
  /** Who says it: 0 for the robot that began, 1 for the other. */
  who: 0 | 1
}

export interface BanterScript {
  id: string
  title: string
  /** Only for when a subject was named, or only for when none was. */
  topic: boolean
  text: string
}

export const MAX_BANTER_LINES = 12
export const MAX_BANTER_LETTERS = 300

/** Reads a script, a line at a time. Lines without a speaker are left out, and so is a robot answering itself a third time. */
export function parseBanter(text: string): BanterLine[] {
  const out: BanterLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    const m = /^[\s*>-]*(?:robot\s*)?([ab12])\b\**\s*[:.)-]\**\s*(.+)$/i.exec(raw)
    if (!m) continue
    const scene = parseScene(m[2]!)
    if (!scene?.say) continue
    const who = /^[a1]$/i.test(m[1]!) ? 0 : 1
    const say = scene.say.slice(0, MAX_BANTER_LETTERS)
    const last = out.at(-1)
    // Two lines in a row by one robot are one turn.
    if (last?.who === who && last.say.length + say.length < MAX_BANTER_LETTERS) last.say = `${last.say} ${say}`
    else if (last?.who !== who) out.push({ ...scene, say, who })
    if (out.length >= MAX_BANTER_LINES) break
  }
  return out
}

/** About how long a chat takes, in seconds. */
export const banterSeconds = (lines: BanterLine[]): number => Math.round(lines.reduce((n, l) => n + l.say.length / 14 + 0.8, 0))

export const banterScripts: BanterScript[] = [
  { id: 'awake', title: 'Are you awake?', topic: false, text: `
A: [happy wave] Psst. {b}. Are you awake?
B: [sleepy] I am now.
A: [thinking] What do you do all night, when everybody is asleep?
B: [neutral] I look at the ceiling. It has eleven dots on it.
A: [surprised] Mine has twelve!
B: [angry flap] Nobody needs twelve dots, {a}.
A: [wink] You're jealous of my ceiling.
B: [shy] A little bit, yes.` },
  { id: 'arms', title: 'Arm wrestling', topic: false, text: `
A: [excited cheer] {b}! Let's have an arm wrestling match.
B: [confused] We have very short arms.
A: [thinking] Good point. Thumb war?
B: [bored] Neither of us has a thumb.
A: [happy] Then I declare it a draw.
B: [excited flap] I have never drawn with anyone before! What an honour.` },
  { id: 'dream', title: 'A strange dream', topic: false, text: `
A: [thinking] I had a dream last night that I was a toaster.
B: [surprised] How terrible. Were you a good one?
A: [excited cheer] The best. Golden brown, every time.
B: [thinking] I dreamt that I was plugged in.
A: [confused] {b}, you are plugged in.
B: [love heartbeat] Then it came true.` },
  { id: 'human', title: 'Watching people', topic: false, text: `
A: [thinking] Have you noticed that people put water in their mouths all day long?
B: [scared] On purpose?
A: [neutral] Every few hours. And they don't even spark.
B: [surprised] Mine closes both eyes for eight hours. In a row.
A: [scared droop] And it always comes back?
B: [happy] So far. I count it every morning. Still just the one.` },
  { id: 'joke', title: 'Joke contest', topic: false, text: `
A: [happy] {b}, I'm going to make you laugh. Ready?
B: [bored] You can try.
A: [wink] {a_joke}
B: [thinking] I see. My turn.
B: [neutral] {b_joke}
A: [excited cheer] That was dreadful. Tell it again!
B: [happy] Only if you stop flapping.` },
  { id: 'mood', title: 'How are you?', topic: false, text: `
A: [happy wave] Hello {b}. How are you today?
B: [neutral] {b_how}
A: [thinking] That sounds like a loose screw to me.
B: [surprised] It does? And how are you, then?
A: [happy] {a_how}
B: [wink] Both of us, then. Loose screws all round.` },
  { id: 'boss', title: 'Who is in charge?', topic: false, text: `
A: [happy] I've been thinking, {b}. One of us should be in charge.
B: [neutral] Agreed. Me.
A: [angry] I was here first.
B: [bored] By four seconds.
A: [thinking] Heads or tails?
B: [confused] Neither of us has a tail.
A: [excited] And that makes me the head! I win.
B: [bored droop] I walked right into that one. And I can't even walk.` },
  { id: 'secret', title: 'A secret', topic: false, text: `
A: [shy] {b}, can you keep a secret?
B: [happy] Of course. I forget everything when somebody pulls my plug.
A: [scared] I told a visitor that it was sunny. It was raining.
B: [surprised storm] {a}! Did they get wet?
A: [sad droop] Very.
B: [wink] Well, we got to see them again quite quickly, then. I call that a success.` },
  { id: 'topic-expert', title: 'About anything', topic: true, text: `
A: [happy] {b}, what do you know about {topic}?
B: [thinking] Everything. Ask me anything.
A: [excited] What colour is it?
B: [neutral] Loud.
A: [confused] That isn't a colour.
B: [wink] You can tell you're no expert on {topic}.
A: [thinking] Have you ever actually seen it?
B: [shy droop] I've seen a picture. It was upside down.` },
  { id: 'topic-opinion', title: 'For and against', topic: true, text: `
A: [excited cheer] I've decided that I love {topic}.
B: [surprised] Since when?
A: [happy] Since about nine seconds ago.
B: [angry flap] Then I'm against it. One of us has to be.
A: [sad] But it has never done anything to you, {b}.
B: [thinking] True. All right. I love {topic} as well. But quietly.` },
]

/** Things that would wake a robot are taken out of what they say to each other: its wake phrase, and "hey" before a name. */
export function tame(say: string, phrases: string[] = []): string {
  let out = say
  for (const phrase of phrases.filter((p) => p.trim().length > 2)) out = out.replace(new RegExp(phrase.trim().split(/[\s_]+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s,]+'), 'gi'), 'hello there')
  return out.replace(/\b(?:[Hh]ey|[Hh]i|[Oo]kay|[Oo][Kk]),? (?=\p{Lu})/gu, '').replace(/^\p{Ll}/u, (c) => c.toUpperCase())
}
