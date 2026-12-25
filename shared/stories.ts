// Stories the robot acts out: each one is a handful of short scenes, and every scene says how the
// robot looks while it tells it (its face, what its arms do, what its chest shows).
//
// A story is written one scene to a line, with the look in square brackets at the start:
//
//   [scared storm] One windy night the bridge began to hum and sway.
//   [happy cheer sun] In the morning the bridge was still standing.
//
// The words in the brackets can be a face (happy, scared, sleepy...), an arm movement (wave, flap,
// cheer, dance, droop) and a chest drawing (rain, star, heartbeat...), in any order. A word that is
// both a face and a chest drawing ("happy") is the face first; write "chest:happy" to mean the
// drawing. The same format is used for stories people write in the portal and ones the AI makes up.

import { chestKeys } from './chest'
import type { ExpressionKey, GestureKey } from './face'
import { expressionKeys, gestureKeys } from './face'

export interface Scene {
  say: string
  face: ExpressionKey
  arms: GestureKey
  /** The chest drawing while this scene is told ('' for the usual talking lights). */
  chest: string
}

export type StoryKind = 'funny' | 'adventure' | 'bedtime'

export interface Story {
  id: string
  title: string
  kind: StoryKind
  /** Words that say what it is about, for "a story about a cat". */
  about: string
  scenes: Scene[]
  /** Written by the owner in the portal. */
  own?: boolean
}

export const storyKinds: { key: StoryKind; label: string; about: string }[] = [
  { key: 'funny', label: 'Funny', about: 'Silly ones with a twist at the end.' },
  { key: 'adventure', label: 'Adventure', about: 'Small heroes and close calls.' },
  { key: 'bedtime', label: 'Bedtime', about: 'Slow and gentle, for winding down.' },
]

export const MAX_SCENES = 14
export const MAX_SCENE_LETTERS = 320

const faceWords: Record<string, ExpressionKey> = { calm: 'neutral', normal: 'neutral', cross: 'angry', mad: 'angry', afraid: 'scared', frightened: 'scared', tired: 'sleepy', sleeping: 'sleepy', proud: 'happy', glad: 'happy', curious: 'thinking', puzzled: 'confused', amazed: 'surprised', shocked: 'surprised', cheeky: 'wink', silly: 'dizzy', unhappy: 'sad', upset: 'sad', loving: 'love', thrilled: 'excited' }
const armWords: Record<string, GestureKey> = { waves: 'wave', waving: 'wave', flaps: 'flap', cheers: 'cheer', cheering: 'cheer', dances: 'dance', dancing: 'dance', droops: 'droop', slump: 'droop', still: 'none' }
const chestWords: Record<string, string> = { heart: 'heartbeat', hearts: 'love', stars: 'star', sunny: 'sun', sunshine: 'sun', moon: 'night', raining: 'rain', thunder: 'storm', lightning: 'storm', snowing: 'snow', clouds: 'cloud', foggy: 'fog', fireworks: 'firework', present: 'gift', tick: 'check', notes: 'music', song: 'music', tea: 'cup', water: 'drop', zzz: 'sleeping', asleep: 'sleeping', clock: 'timer' }

/** One line of a story: the look in brackets, then the words. Unknown words in the brackets are ignored. */
export function parseScene(line: string): Scene | null {
  let rest = line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, '')
  const scene: Scene = { say: '', face: 'neutral', arms: 'none', chest: '' }
  let faceSet = false
  const tags = /^\[([^\]]*)\]\s*/.exec(rest)
  if (tags) {
    rest = rest.slice(tags[0].length)
    for (const raw of tags[1]!.toLowerCase().split(/[\s,;|]+/).filter(Boolean)) {
      const [kind, word] = raw.includes(':') ? (raw.split(':', 2) as [string, string]) : ['', raw]
      const face = (expressionKeys as readonly string[]).includes(word) ? (word as ExpressionKey) : faceWords[word]
      const arms = (gestureKeys as readonly string[]).includes(word) && word !== 'center' ? (word as GestureKey) : armWords[word]
      const chest = chestKeys.includes(word) && !['off', 'startup', 'wifi', 'listening', 'speaking'].includes(word) ? word : chestWords[word]
      if (kind === 'chest' || kind === 'show') {
        if (chest) scene.chest = chest
      } else if (kind === 'arms' || kind === 'arm') {
        if (arms) scene.arms = arms
      } else if (kind === 'face') {
        if (face) scene.face = face
        faceSet = Boolean(face) || faceSet
      } else if (face && !faceSet) {
        scene.face = face
        faceSet = true
      } else if (arms && scene.arms === 'none') scene.arms = arms
      else if (chest && !scene.chest) scene.chest = chest
    }
  }
  // Brackets further on are stage directions nobody should hear.
  scene.say = rest.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_SCENE_LETTERS)
  return scene.say ? scene : null
}

/** A story's scenes from its text, one scene to a line. */
export function parseScenes(text: string): Scene[] {
  return text.split(/\r?\n/).map(parseScene).filter((s): s is Scene => s !== null).slice(0, MAX_SCENES)
}

/** The same scenes written out again, for the editor. */
export function writeScenes(scenes: Scene[]): string {
  return scenes
    .map((s) => {
      const look = [s.face !== 'neutral' ? s.face : '', s.arms !== 'none' ? s.arms : '', s.chest ? ((expressionKeys as readonly string[]).includes(s.chest) ? `chest:${s.chest}` : s.chest) : ''].filter(Boolean).join(' ')
      return look ? `[${look}] ${s.say}` : s.say
    })
    .join('\n')
}

/** About how long it takes to tell, in seconds (people speak about fifteen letters a second). */
export const storySeconds = (story: Pick<Story, 'scenes'>): number => Math.round(story.scenes.reduce((n, s) => n + s.say.length / 15 + 0.6, 0))

function story(id: string, title: string, kind: StoryKind, about: string, text: string): Story {
  return { id, title, kind, about, scenes: parseScenes(text) }
}

export const stories: Story[] = [
  story('screw', 'The Brave Little Screw', 'adventure', 'screw bridge brave wind storm small hero', `
[happy] Once there was a very small screw who held a very big bridge together.
[sad droop] Nobody ever thanked him, because nobody knew he was there.
[scared storm] One windy night the bridge began to hum and sway.
[angry] The little screw held on with all his thread. He held on until his head ached.
[surprised sun] In the morning the bridge was still standing.
[excited cheer] A painter climbed up, found him, and gave him a fresh coat of red.
[love heartbeat] He has been proud and shiny ever since.`),
  story('stars', 'The Robot Who Counted Stars', 'bedtime', 'robot stars night sky counting window', `
[happy night] A small robot sat on a windowsill and decided to count every star.
[thinking star] One, two, three. She got to four hundred and twelve.
[surprised cloud] Then a cloud went by, and she lost her place.
[neutral star] So she started again. Night after night she counted, and night after night she lost her place.
[confused] One evening a child asked her what the answer was.
[thinking] The robot thought for a moment.
[love star] Enough to keep looking, she said. And they both looked up.`),
  story('kettle', 'The Kettle and the Clock', 'funny', 'kettle clock kitchen friends power', `
[bored] The kettle thought the clock was boring, and the clock thought the kettle was loud.
[angry cup] Every morning the kettle whistled and the clock ticked, and neither would say hello.
[scared chest:off] Then one day the power went out.
[sad droop] The clock stopped. The kettle stayed cold. The kitchen was terribly quiet.
[surprised sparkle] When the lights came back, the kettle whistled as loudly as it could.
[happy flap timer] And the clock ticked right along.
[love heartbeat] They have kept time together ever since.`),
  story('snail', 'The Snail Who Was Late', 'funny', 'snail garden birthday party late slow', `
[happy] A snail set off for a birthday party in spring.
[excited gift] He packed a leaf, a crumb and a very small present.
[sleepy] He crossed the garden path, which took a week.
[sleepy droop] He climbed the garden wall, which took a month.
[sad] When he arrived, the party was long over.
[surprised cake] But it was nearly time for next year's party.
[happy cheer] So he was the very first guest, and everyone agreed he had the best manners in the garden.`),
  story('lighthouse', 'The Lighthouse Cat', 'adventure', 'cat lighthouse sea ships fog night', `
[wink] A grey cat lived in a lighthouse and believed she owned the sea.
[happy night] Every night she sat beside the lamp and watched the ships go by.
[scared fog] One foggy night, the lamp went out.
[angry flap] The cat yowled so loudly from the top of the tower that the keeper woke up.
[surprised sparkle] He climbed the stairs and lit the lamp again.
[happy] A ship slid safely past the rocks.
[wink heartbeat] The cat washed a paw, and went back to owning the sea.`),
  story('dayoff', 'The Desk Robot\'s Day Off', 'funny', 'robot desk day off holiday work pigeon', `
[happy] A desk robot once took a day off.
[wink] He did not tell the time. He did not set a single timer.
[thinking cloud] He looked out of the window, watched a pigeon, and thought about clouds.
[bored droop] By lunchtime he rather missed being asked things.
[excited] By evening he had prepared three jokes and the weather forecast.
[love wave heartbeat] When his person came home and said hello, he said it back before they had even finished.`),
  story('moon', 'The Moon\'s Night Light', 'bedtime', 'moon night dark owl sleep light stars', `
[sleepy night] The moon had a secret. She was a little bit afraid of the dark.
[shy] Every evening she rose slowly and peeped over the hill, just to check.
[happy star] One by one the stars came out, and she felt a little braver.
[neutral] Down below, an owl said good evening. A fox trotted home. A window glowed, then went dark.
[love night] The moon saw that everyone slept more easily with her there.
[sleepy] So she stayed all night, shining softly, until the sky turned pink.
[sleepy sleeping] Then she tucked herself behind the hill, and went to sleep too.`),
  story('cloud', 'The Cloud Who Couldn\'t Rain', 'bedtime', 'cloud rain garden flowers weather sky', `
[happy cloud] There was once a small white cloud who had never rained. Not one drop.
[sad] The big grey clouds rumbled past and said he was only fluff.
[thinking] So he drifted off by himself, over hills and rivers, thinking it over.
[surprised flower] Far below he saw a garden, dry and droopy, with one thirsty flower in the middle.
[sad rain] The little cloud felt so sorry for it that he began to cry. Drip. Drip. Drip.
[excited flap rain] It was raining! He rained until the garden shone.
[love flower] The flower lifted its head, and the little cloud floated home, a good deal lighter.`),
  story('sock', 'The Sock Who Went Exploring', 'funny', 'sock washing machine laundry lost exploring', `
[excited] A striped sock decided he had seen enough of the sock drawer.
[wink] On washing day he slipped out of the basket and hid behind the washing machine.
[surprised] He met a coin, two buttons and a very old raisin. They had been there for years.
[happy dance] They told him stories and played hide and seek in the fluff.
[sad droop] But at night it was cold, and he missed his twin.
[scared flap] So at the next wash, he jumped up and waved as hard as a sock can wave.
[love cheer heartbeat] Someone said: there you are! And that is why odd socks sometimes come back.`),
  story('dragon', 'The Dragon With Hiccups', 'funny', 'dragon hiccups fire village knight castle', `
[happy] A young dragon lived on a hill above a village, and he was very polite.
[surprised sparkle] But one morning he woke up with the hiccups. Hic! And out came a little puff of fire.
[scared] Hic! There went a haystack. Hic! There went the baker's hat.
[thinking] The villagers tried everything. He held his breath. He drank water upside down.
[wink] Then a small girl walked up behind him and shouted: boo!
[surprised flap firework] The dragon jumped so high he scorched a cloud.
[happy cheer] And the hiccups were gone. The baker got a new hat, and the dragon toasted everyone's bread for a week.`),
  story('rocket', 'The Rocket Made of Boxes', 'adventure', 'rocket space box moon stars astronaut cardboard', `
[excited rocket] Two friends built a rocket out of three boxes, a colander and a lot of sticky tape.
[happy] They packed sandwiches, a torch and a map of the sky.
[surprised rocket] Ten, nine, eight. At zero, the boxes rattled, and the garden dropped away beneath them.
[love star] They sailed past the moon, waved at a satellite, and ate a sandwich each in zero gravity.
[scared] Then the tape began to peel, right at the nose.
[thinking flap] One held the box shut. The other steered by the torch, all the way down.
[happy cheer firework] They landed in the flower bed, just in time for supper. Nobody believed them. But there were crumbs on the moon.`),
  story('hedgehog', 'The Hedgehog\'s Winter Bed', 'bedtime', 'hedgehog winter autumn leaves sleep forest snow', `
[neutral] When the leaves turned gold, a small hedgehog began to make her winter bed.
[thinking] One leaf was too scratchy. One was too wet. One blew away while she was looking at it.
[happy] She gathered soft moss, dry grass, and the warmest leaves she could find.
[shy] She turned around three times. She tucked in her nose.
[sleepy snow] Outside, the first snowflake came down, slow as a feather.
[sleepy] The hedgehog yawned a very small yawn.
[sleepy sleeping] And she slept, warm and round, until the spring.`),
]

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const small = new Set(['a', 'an', 'the', 'about', 'with', 'and', 'of', 'who', 'that', 'story', 'stories', 'one', 'some', 'my', 'me', 'us', 'little', 'tell', 'please', 'in', 'on', 'for', 'to'])

/** The story that fits what was asked for ("about a dragon", "the snail one"), or null when none does. */
export function findStory(asked: string, from: Story[] = stories): Story | null {
  const words = plain(asked).split(' ').filter((w) => w.length > 2 && !small.has(w)).map((w) => w.replace(/(?<=[a-z]{3})s$/, ''))
  if (!words.length) return null
  let best: { story: Story; score: number } | null = null
  for (const s of from) {
    const title = plain(s.title).split(' ').map((w) => w.replace(/(?<=[a-z]{3})s$/, ''))
    const about = plain(s.about).split(' ').map((w) => w.replace(/(?<=[a-z]{3})s$/, ''))
    const score = words.reduce((n, w) => n + (title.includes(w) ? 2 : about.includes(w) ? 1 : 0), 0)
    // Most of what was asked for has to be in it: "a brave toaster" is not the story of the brave screw.
    const hits = words.filter((w) => title.includes(w) || about.includes(w)).length
    if (hits * 2 > words.length && (!best || score > best.score)) best = { story: s, score }
  }
  return best?.story ?? null
}
