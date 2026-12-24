// Twenty questions, both ways round, without needing the AI.
//
// The robot knows a hundred-odd everyday things and a few dozen facts about each ("alive", "has
// wheels", "you can eat it"). With those it can:
//   - guess what you are thinking of, by asking the question that splits what is left most evenly
//     (and it puts up with a wrong answer or two, and with "sometimes");
//   - think of something itself and answer your yes/no questions about it.
// A thing it could not guess is remembered with the answers you gave, so it knows it next time.

export interface Trait {
  key: string
  /** How the robot asks. */
  ask: string
  /** The fact as a statement, for hints and answers: "it's alive" / "it isn't alive". */
  yes: string
  no: string
  /** Words in a person's question that ask about this. */
  hear?: RegExp
  /** Words that ask the opposite ("is it dead?"). */
  not?: RegExp
}

export const traits: Trait[] = [
  { key: 'alive', ask: 'Is it alive?', yes: 'it\'s alive', no: 'it isn\'t alive', hear: /\b(alive|living|breathes?)\b/, not: /\b(dead|an object|non living)\b/ },
  { key: 'animal', ask: 'Is it an animal?', yes: 'it\'s an animal', no: 'it isn\'t an animal', hear: /\b(animal|creature)\b/ },
  { key: 'plant', ask: 'Is it a plant?', yes: 'it\'s a plant', no: 'it isn\'t a plant', hear: /\bplant\b/ },
  { key: 'bird', ask: 'Is it a bird?', yes: 'it\'s a bird', no: 'it isn\'t a bird', hear: /\b(bird|feathers?|beak)\b/ },
  { key: 'bug', ask: 'Is it an insect or a bug?', yes: 'it\'s a bug', no: 'it isn\'t a bug', hear: /\b(insect|bug|creepy crawly)\b/ },
  { key: 'place', ask: 'Is it a place?', yes: 'it\'s a place', no: 'it isn\'t a place', hear: /\b(place|location|somewhere|go there|visit)\b/ },
  { key: 'eat', ask: 'Can you eat it?', yes: 'you can eat it', no: 'you can\'t eat it', hear: /\b(eat|food|edible|tasty|taste|snack|meal)\b/ },
  { key: 'drink', ask: 'Can you drink it?', yes: 'you can drink it', no: 'you can\'t drink it', hear: /\b(drink|beverage)\b/ },
  { key: 'made', ask: 'Was it made by people?', yes: 'people make it', no: 'people don\'t make it', hear: /\b(man ?made|made by|manufactured|artificial|built|invented|machine|bought|buy)\b/, not: /\b(natural|nature)\b/ },
  { key: 'electric', ask: 'Does it use electricity?', yes: 'it uses electricity', no: 'it doesn\'t use electricity', hear: /\b(electric\w*|batter(?:y|ies)|plug|plugged|power|charged?|electronic)\b/ },
  { key: 'indoors', ask: 'Would you usually find it indoors?', yes: 'you usually find it indoors', no: 'you don\'t usually find it indoors', hear: /\b(indoors?|inside|in (?:a|the|my|your) (?:house|home|room)|at home|household|furniture)\b/, not: /\b(outdoors?|outside)\b/ },
  { key: 'kitchen', ask: 'Would you find it in a kitchen?', yes: 'you find it in a kitchen', no: 'it doesn\'t belong in a kitchen', hear: /\bkitchen\b/ },
  { key: 'desk', ask: 'Could it be sitting on a desk?', yes: 'it could sit on a desk', no: 'you wouldn\'t find it on a desk', hear: /\b(desk|office)\b/ },
  { key: 'handheld', ask: 'Can you hold it in one hand?', yes: 'you can hold it in one hand', no: 'it is too big to hold in one hand', hear: /\b(hold it|in (?:one|my|your|a) hands?|pick it up|carry it|small|tiny|little|pocket|smaller than)\b/, not: /\bbigger than (?:a |an |my )?(?:bread ?box|loaf|shoe ?box|football|microwave|cat|shoe)\b/ },
  { key: 'big', ask: 'Is it bigger than a person?', yes: 'it\'s bigger than a person', no: 'it\'s smaller than a person', hear: /\b(?:bigger|larger|taller) than (?:a |an )?(?:person|me|you|human|man|door)\b|\b(?:big|large|heavy)\b/ },
  { key: 'huge', ask: 'Is it bigger than a car?', yes: 'it\'s bigger than a car', no: 'it\'s smaller than a car', hear: /\b(?:bigger|larger|taller) than (?:a |an |my |the )?(?:car|house|bus|elephant|room)\b|\b(?:huge|enormous|giant|gigantic|massive)\b/ },
  { key: 'fly', ask: 'Can it fly?', yes: 'it can fly', no: 'it can\'t fly', hear: /\b(fly|flies|flying)\b/ },
  { key: 'water', ask: 'Would you find it in or on water?', yes: 'you find it in or on water', no: 'it has nothing to do with water', hear: /\b(water|swims?|wet|floats?|underwater)\b/ },
  { key: 'legs4', ask: 'Does it have four legs?', yes: 'it has four legs', no: 'it doesn\'t have four legs', hear: /\b(?:four|4) legs\b|\bfour legged\b/ },
  { key: 'wheels', ask: 'Does it have wheels?', yes: 'it has wheels', no: 'it has no wheels', hear: /\bwheels?\b/ },
  { key: 'ride', ask: 'Can you ride in it or on it?', yes: 'you can ride it', no: 'you can\'t ride it', hear: /\b(ride|drive|travel in|transport|vehicle|sit in it)\b/ },
  { key: 'pet', ask: 'Do people keep it as a pet?', yes: 'people keep it as a pet', no: 'it isn\'t a pet', hear: /\bpets?\b/ },
  { key: 'farm', ask: 'Would you find it on a farm?', yes: 'you find it on a farm', no: 'it isn\'t a farm thing', hear: /\bfarm\b/ },
  { key: 'africa', ask: 'Would you see it on an African safari?', yes: 'you could see it on safari', no: 'you wouldn\'t see it on safari', hear: /\b(africa|african|safari|savanna|kruger)\b/ },
  { key: 'danger', ask: 'Could it hurt you?', yes: 'it could hurt you', no: 'it is harmless', hear: /\b(dangerous|hurt|bites?|stings?|scary|sharp|harm|kill)\b/ },
  { key: 'fur', ask: 'Is it furry?', yes: 'it\'s furry', no: 'it isn\'t furry', hear: /\b(fur|furry|hairy|fluffy|hair)\b/ },
  { key: 'soft', ask: 'Is it soft?', yes: 'it\'s soft', no: 'it isn\'t soft', hear: /\b(soft|squishy|cuddly)\b/, not: /\bhard\b/ },
  { key: 'wear', ask: 'Can you wear it?', yes: 'you can wear it', no: 'you can\'t wear it', hear: /\b(wear|clothes|clothing|put it on)\b/ },
  { key: 'music', ask: 'Does it make music?', yes: 'it makes music', no: 'it doesn\'t make music', hear: /\b(music|musical|instrument|tune|songs?)\b/ },
  { key: 'screen', ask: 'Does it have a screen?', yes: 'it has a screen', no: 'it has no screen', hear: /\b(screen|display)\b/ },
  { key: 'toy', ask: 'Do you play with it?', yes: 'you play with it', no: 'it isn\'t for playing with', hear: /\b(toy|play with|game|sport)\b/ },
  { key: 'sky', ask: 'Is it up in the sky or out in space?', yes: 'it\'s up in the sky', no: 'it isn\'t in the sky', hear: /\b(sky|space|up high|in the air)\b/ },
  { key: 'nature', ask: 'Is it part of nature without being alive, like a rock or the weather?', yes: 'it\'s part of nature, but not alive', no: 'it isn\'t a rock-or-weather sort of thing', hear: /\bweather\b/ },
  { key: 'sweet', ask: 'Is it sweet?', yes: 'it\'s sweet', no: 'it isn\'t sweet', hear: /\b(sweet|sugary|dessert|pudding)\b/ },
  { key: 'grows', ask: 'Does it grow on a plant or in the ground?', yes: 'it grows on a plant or in the ground', no: 'it doesn\'t grow on a plant', hear: /\b(grows?|fruit|vegetable|veg)\b/ },
  { key: 'hot', ask: 'Is it hot?', yes: 'it\'s hot', no: 'it isn\'t hot', hear: /\b(hot|warm|burns?)\b/ },
  { key: 'cold', ask: 'Is it cold?', yes: 'it\'s cold', no: 'it isn\'t cold', hear: /\b(cold|freezing|frozen|icy|chilly)\b/ },
  { key: 'round', ask: 'Is it round?', yes: 'it\'s round', no: 'it isn\'t round', hear: /\b(round|circle|circular|sphere)\b/ },
  { key: 'tool', ask: 'Do you use it to get a job done?', yes: 'you use it to get a job done', no: 'it isn\'t a tool', hear: /\b(tool|use it (?:to|for)|useful|work with)\b/ },
  { key: 'words', ask: 'Does it have words or writing in it?', yes: 'it has words in it', no: 'it has no words in it', hear: /\b(words?|writing|read|letters)\b/ },
  { key: 'metal', ask: 'Is it made of metal?', yes: 'it\'s made of metal', no: 'it isn\'t made of metal', hear: /\b(metal|steel|iron)\b/ },
  { key: 'light', ask: 'Does it give off light?', yes: 'it gives off light', no: 'it gives no light', hear: /\b(glows?|shines?|bright|gives? (?:off )?light|lights? up)\b/ },
]

const traitKeys = new Set(traits.map((t) => t.key))
export const traitOf = (key: string): Trait => traits.find((t) => t.key === key)!

export interface Thing {
  /** With its article, as it is said: "a cat", "the moon", "bread". */
  name: string
  /** Other names people use for it. */
  also: string[]
  /** 1: yes, 0.5: sometimes or it depends. Left out: no (for a learned thing: not known). */
  t: Record<string, number>
  /** Learned from a game it lost, so what isn't listed is unknown rather than "no". */
  learned?: boolean
}

function T(name: string, has: string, ...also: string[]): Thing {
  const t: Record<string, number> = {}
  for (const word of has.split(' ').filter(Boolean)) {
    const maybe = word.endsWith('?')
    const key = maybe ? word.slice(0, -1) : word
    if (!traitKeys.has(key)) throw new Error(`twenty questions: "${name}" has an unknown fact "${key}"`)
    t[key] = maybe ? 0.5 : 1
  }
  return { name, also, t }
}

export const things: Thing[] = [
  // Animals
  T('a cat', 'alive animal pet fur legs4 indoors soft handheld?', 'kitten', 'kitty'),
  T('a dog', 'alive animal pet fur legs4 indoors? soft? danger?', 'puppy'),
  T('a horse', 'alive animal legs4 big ride farm fur?', 'pony'),
  T('a cow', 'alive animal legs4 big farm', 'bull'),
  T('a sheep', 'alive animal legs4 farm fur soft', 'lamb'),
  T('a pig', 'alive animal legs4 farm', 'piglet'),
  T('a chicken', 'alive animal bird farm eat? fly?', 'hen', 'rooster'),
  T('a duck', 'alive animal bird fly water farm?'),
  T('an elephant', 'alive animal legs4 big huge africa danger?'),
  T('a lion', 'alive animal legs4 fur africa danger big?', 'lioness'),
  T('a giraffe', 'alive animal legs4 big huge? africa'),
  T('a zebra', 'alive animal legs4 africa big? fur?'),
  T('a monkey', 'alive animal fur africa? pet?', 'ape', 'chimpanzee', 'baboon'),
  T('a rabbit', 'alive animal pet fur legs4 handheld soft farm?', 'bunny', 'hare'),
  T('a mouse', 'alive animal fur legs4 handheld indoors? pet?', 'rat'),
  T('a fish', 'alive animal water pet? handheld? eat?', 'goldfish'),
  T('a shark', 'alive animal water danger big'),
  T('a whale', 'alive animal water huge big'),
  T('a dolphin', 'alive animal water big?'),
  T('a frog', 'alive animal water? handheld legs4', 'toad'),
  T('a snake', 'alive animal danger pet? africa?'),
  T('a spider', 'alive animal bug handheld danger? indoors?'),
  T('a bee', 'alive animal bug fly handheld danger?', 'wasp'),
  T('a butterfly', 'alive animal bug fly handheld', 'moth'),
  T('an ant', 'alive animal bug handheld'),
  T('a parrot', 'alive animal bird fly pet handheld?', 'budgie'),
  T('an owl', 'alive animal bird fly'),
  T('a penguin', 'alive animal bird water cold'),
  T('an eagle', 'alive animal bird fly danger? africa?', 'hawk'),
  T('a crocodile', 'alive animal water danger big africa legs4', 'alligator'),
  T('a tortoise', 'alive animal legs4 pet handheld? africa?', 'turtle'),
  T('a bear', 'alive animal fur legs4 big danger'),
  T('a kangaroo', 'alive animal fur big?'),
  T('a dinosaur', 'animal huge big danger alive? legs4?', 't rex', 'tyrannosaurus'),
  T('a bat', 'alive animal fly fur handheld'),
  T('an octopus', 'alive animal water eat?', 'squid'),
  // Plants
  T('a tree', 'alive plant big huge'),
  T('a flower', 'alive plant handheld', 'rose', 'daisy'),
  T('grass', 'alive plant farm?', 'lawn'),
  T('a cactus', 'alive plant danger indoors?'),
  // Food and drink
  T('an apple', 'eat grows sweet handheld round farm?'),
  T('a banana', 'eat grows sweet handheld'),
  T('an orange', 'eat grows sweet handheld round', 'naartjie'),
  T('a strawberry', 'eat grows sweet handheld soft farm?', 'berry'),
  T('a carrot', 'eat grows handheld farm?'),
  T('a potato', 'eat grows handheld round? kitchen?'),
  T('a tomato', 'eat grows handheld round kitchen?'),
  T('bread', 'eat made handheld kitchen indoors soft', 'a loaf of bread', 'toast'),
  T('cheese', 'eat made handheld kitchen indoors cold?'),
  T('an egg', 'eat handheld kitchen farm round?'),
  T('a pizza', 'eat made kitchen hot round indoors?'),
  T('ice cream', 'eat made sweet cold handheld?'),
  T('chocolate', 'eat made sweet handheld', 'a chocolate bar'),
  T('a cake', 'eat made sweet kitchen indoors soft round?'),
  T('a biscuit', 'eat made sweet handheld kitchen?', 'cookie', 'rusk'),
  T('a sandwich', 'eat made handheld soft?'),
  T('popcorn', 'eat made handheld? hot?'),
  T('water', 'drink nature cold?'),
  T('milk', 'drink farm kitchen indoors cold?'),
  T('coffee', 'drink hot made kitchen indoors desk'),
  T('tea', 'drink hot made kitchen indoors desk?'),
  T('juice', 'drink sweet made cold? kitchen?', 'orange juice'),
  // Things around the house
  T('a chair', 'made indoors legs4', 'stool'),
  T('a table', 'made indoors legs4 big?'),
  T('a bed', 'made indoors big soft legs4?'),
  T('a lamp', 'made indoors electric light desk'),
  T('a television', 'made indoors electric screen big? light?', 'tv', 'telly'),
  T('a computer', 'made indoors electric screen desk words tool?', 'laptop', 'pc'),
  T('a phone', 'made electric screen handheld music? words desk?', 'cellphone', 'smartphone', 'mobile'),
  T('a book', 'made handheld words indoors desk?'),
  T('a pencil', 'made handheld tool desk indoors', 'pen'),
  T('a clock', 'made indoors round electric? desk?'),
  T('a mirror', 'made indoors'),
  T('a key', 'made handheld metal tool', 'keys'),
  T('a spoon', 'made handheld metal kitchen indoors tool', 'fork'),
  T('a knife', 'made handheld metal kitchen danger tool indoors?'),
  T('a cup', 'made handheld kitchen indoors desk round?', 'mug', 'glass'),
  T('a fridge', 'made electric kitchen indoors big cold', 'refrigerator', 'freezer'),
  T('an oven', 'made electric kitchen indoors hot big?', 'stove'),
  T('a kettle', 'made electric kitchen indoors hot handheld? metal?'),
  T('a toothbrush', 'made handheld indoors tool electric?'),
  T('a pillow', 'made indoors soft handheld?', 'cushion'),
  T('a window', 'made indoors?'),
  T('a door', 'made big indoors?'),
  T('a camera', 'made electric handheld screen? tool?'),
  T('a guitar', 'made music handheld? indoors?'),
  T('a piano', 'made music big indoors', 'keyboard'),
  T('a drum', 'made music round'),
  T('a ball', 'made toy round handheld', 'football', 'soccer ball', 'tennis ball'),
  T('a kite', 'made toy fly sky'),
  T('a teddy bear', 'made toy soft handheld indoors fur', 'teddy'),
  T('a balloon', 'made toy round handheld fly? sky?'),
  T('a robot', 'made electric desk? indoors? metal? toy? screen?'),
  T('an umbrella', 'made handheld tool'),
  T('a candle', 'made light hot handheld indoors'),
  T('a torch', 'made electric handheld light tool', 'flashlight'),
  T('a coin', 'made handheld metal round', 'money'),
  T('a bag', 'made handheld wear?', 'backpack', 'rucksack', 'handbag'),
  // Things to wear
  T('a hat', 'made wear handheld soft?', 'cap', 'beanie'),
  T('shoes', 'made wear handheld', 'a shoe', 'boots', 'sneakers', 'takkies'),
  T('glasses', 'made wear handheld desk tool', 'spectacles', 'sunglasses'),
  T('a watch', 'made wear handheld round electric? metal? screen?'),
  T('a jacket', 'made wear soft', 'coat', 'jersey', 'jumper'),
  T('socks', 'made wear soft handheld', 'a sock'),
  // Tools
  T('a hammer', 'made tool handheld metal danger?'),
  T('scissors', 'made tool handheld metal desk danger?'),
  T('a ladder', 'made tool big metal?'),
  // Things that go
  T('a bicycle', 'made wheels ride metal toy?', 'bike'),
  T('a car', 'made wheels ride big metal electric?'),
  T('a bus', 'made wheels ride huge big metal'),
  T('a train', 'made wheels ride huge big metal electric?'),
  T('an aeroplane', 'made fly sky ride huge big wheels metal', 'airplane', 'plane', 'jet'),
  T('a helicopter', 'made fly sky ride big huge? metal'),
  T('a boat', 'made water ride big huge?', 'ship', 'yacht'),
  T('a rocket', 'made fly sky huge big hot? metal ride?', 'spaceship'),
  T('a tractor', 'made wheels ride big farm metal huge?'),
  T('a skateboard', 'made wheels ride toy handheld?'),
  // Places
  T('a house', 'place made huge big indoors?', 'home'),
  T('a school', 'place made huge big words?'),
  T('a beach', 'place nature water huge hot?', 'the seaside'),
  T('a mountain', 'place nature huge big cold?', 'hill'),
  T('a forest', 'place nature? huge big alive?', 'the woods', 'jungle'),
  T('a farm', 'place farm huge big'),
  T('a zoo', 'place made huge big'),
  T('a shop', 'place made huge big indoors? tool?', 'supermarket', 'store', 'mall'),
  T('a library', 'place made words huge big indoors?'),
  T('a swimming pool', 'place made water big huge?', 'pool'),
  // The sky and the outdoors
  T('the sun', 'sky nature hot huge big round light'),
  T('the moon', 'sky nature huge big round cold? light?'),
  T('a star', 'sky nature huge big hot light', 'stars'),
  T('a cloud', 'sky nature huge big soft? water?', 'clouds'),
  T('rain', 'sky nature water cold?'),
  T('snow', 'nature cold water soft sky?'),
  T('a rainbow', 'sky nature huge big'),
  T('fire', 'nature? hot danger light', 'a flame', 'a braai'),
  T('a river', 'nature water huge big place?', 'stream'),
  T('the sea', 'nature water huge big place? cold?', 'ocean'),
  T('a rock', 'nature handheld round?', 'stone', 'pebble'),
  T('lightning', 'sky nature danger hot light', 'thunder'),
]

// --- answers ------------------------------------------------------------------------------------------

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()

/** "Yes", "nope", "sometimes", "I don't know": 1, 0, 0.5, or null when it is none of those. */
export function parseYesNo(heard: string): 1 | 0 | 0.5 | null {
  const t = plain(heard).replace(/^(?:um+|uh+|er+|well|hmm+|oh|okay|ok|i think|i guess|i'?d say|i would say|let me think) /, '').replace(/ (?:i think|i guess|i suppose|please|actually)$/, '')
  if (/^(?:sometimes|sort of|kind of|kinda|maybe|perhaps|possibly|partly|a bit|a little|it depends|depends|not always|not usually|not really sure|i don'?t know|don'?t know|not sure|i'?m not sure|no idea|could be|it can be|some of them|some are|some do|some can|it could|either|both|half|in a way|probably|probably not|i have no idea|skip|pass|next question)\b/.test(t)) return 0.5
  if (/^(?:yes|yeah|yep|yup|ya|ja|yah|aye|yes it (?:is|does|can|has|was)|it (?:is|does|can|has|was)|you can|they do|they can|sure|of course|definitely|absolutely|certainly|correct|right|that'?s right|that'?s it|exactly|indeed|totally|usually|mostly|i think so|true|uh huh|affirmative|very|you got it|bingo)\b/.test(t)) return 1
  if (/^(?:no|nope|nah|nay|no it (?:isn'?t|doesn'?t|can'?t|hasn'?t|wasn'?t)|it (?:isn'?t|is not|doesn'?t|does not|can'?t|cannot|hasn'?t)|you can'?t|they don'?t|they can'?t|not really|not at all|never|wrong|incorrect|false|negative|i don'?t think so|definitely not|of course not|not that|uh uh)\b/.test(t)) return 0
  return null
}

const bare = (name: string) => plain(name).replace(/^(?:a|an|the|some) /, '')
const singular = (word: string) => word.replace(/(?<=[a-z]{3})s$/, '')

/** The thing somebody named ("a cat", "is it the moon", "kittens"), from the ones given. */
export function findThing(heard: string, pool: Thing[] = things): Thing | null {
  const said = bare(plain(heard).replace(/^(?:is it|it'?s|it is|it was|was it|are you thinking of|i was thinking of|i'?m thinking of|i think it'?s|i think it is|my guess is|i guess|could it be|would it be|is the answer|the answer is|how about|what about|maybe|perhaps) /, '').replace(/ (?:then|please|i think|maybe)$/, ''))
  if (!said) return null
  const same = (a: string, b: string) => a === b || singular(a) === singular(b)
  for (const thing of pool) if ([thing.name, ...thing.also].some((n) => same(bare(n), said))) return thing
  return null
}

// --- the robot guesses ----------------------------------------------------------------------------------

export interface Guesser {
  /** What has been answered so far: trait -> 1, 0 or 0.5. */
  answers: Record<string, number>
  /** Guesses that were wrong. */
  rejected: string[]
  /** Questions asked so far, guesses included. */
  asked: number
  /** What it asked last, waiting for an answer. */
  pending: { trait: string } | { guess: string } | null
}

export const newGuesser = (): Guesser => ({ answers: {}, rejected: [], asked: 0, pending: null })

/** How well a thing fits one answer. Wrong answers happen, so a mismatch counts against it without ruling it out. */
function fit(thing: Thing, trait: string, answer: number): number {
  const known = trait in thing.t ? thing.t[trait]! : thing.learned ? 0.5 : 0
  if (answer === 0.5) return known === 0.5 ? 1 : 0.7
  if (known === 0.5) return 0.55
  return known === answer ? 1 : 0.06
}

/** Every thing still in the running, with how likely it is (adding up to 1), likeliest first. */
export function standings(g: Guesser, pool: Thing[] = things): { thing: Thing; p: number }[] {
  const scored = pool
    .filter((thing) => !g.rejected.includes(thing.name))
    .map((thing) => ({ thing, p: Object.entries(g.answers).reduce((p, [trait, answer]) => p * fit(thing, trait, answer), thing.learned ? 0.8 : 1) }))
  const total = scored.reduce((n, s) => n + s.p, 0) || 1
  return scored.map((s) => ({ thing: s.thing, p: s.p / total })).sort((a, b) => b.p - a.p)
}

export const MAX_QUESTIONS = 20

/**
 * What to ask next: a fact, a guess, or nothing more to try. `random` (0..1) varies the question
 * a little between games so it doesn't always open the same way.
 */
export function nextMove(g: Guesser, pool: Thing[] = things, random: () => number = Math.random): { trait: string } | { guess: string } | { stuck: true } {
  const table = standings(g, pool)
  const top = table[0]
  if (!top || g.asked >= MAX_QUESTIONS) return { stuck: true }
  const left = MAX_QUESTIONS - g.asked
  const rivals = table.filter((s) => s.p > top.p * 0.25).length
  // Sure enough, or running out of questions: say it.
  if ((top.p >= 0.6 && g.asked >= 3) || left <= 2 || rivals === 1) return { guess: top.thing.name }
  // The question that comes closest to halving what is left.
  let best: { trait: string; split: number }[] = []
  for (const trait of traits) {
    if (trait.key in g.answers) continue
    const yes = table.reduce((n, s) => n + s.p * (trait.key in s.thing.t ? s.thing.t[trait.key]! : s.thing.learned ? 0.5 : 0), 0)
    best.push({ trait: trait.key, split: Math.min(yes, 1 - yes) })
  }
  best = best.sort((a, b) => b.split - a.split)
  if (!best.length || best[0]!.split < 0.04) return { guess: top.thing.name }
  const close = best.filter((b) => b.split >= best[0]!.split - 0.03).slice(0, 3)
  return { trait: close[Math.floor(random() * close.length)]!.trait }
}

/** A thing it lost on, as something it knows from now on: the answers given are its facts. */
export function learnThing(name: string, answers: Record<string, number>): Thing | null {
  let said = plain(name).replace(/^(?:it was|it'?s|it is|i was thinking of|the answer (?:is|was)|my thing was) /, '').trim()
  if (!said || said.split(' ').length > 4 || parseYesNo(said) !== null) return null
  if (!/^(?:a|an|the|some) /.test(said)) said = `${/^[aeiou]/.test(said) ? 'an' : 'a'} ${said}`
  return { name: said, also: [], t: { ...answers }, learned: true }
}

// --- the robot thinks of something ----------------------------------------------------------------------

export type Asked =
  | { kind: 'fact'; trait: string; answer: 1 | 0 | 0.5 }
  | { kind: 'guess'; thing: Thing; right: boolean }

/** A yes/no question about the secret thing, answered from what the robot knows. Null: it can't tell. */
export function answerQuestion(heard: string, secret: Thing, pool: Thing[] = things): Asked | null {
  const t = plain(heard)
  // A guess at the thing itself comes first: "is it the sea?" is not a question about water.
  if (/^(?:is it|it'?s|it is|are you thinking of|i think it'?s|i think it is|my guess is|i guess|could it be|would it be|is the answer|the answer is|how about|what about)\b/.test(t) || t.split(' ').length <= 3) {
    const named = findThing(t, pool)
    if (named) return { kind: 'guess', thing: named, right: named.name === secret.name }
  }
  for (const trait of traits) {
    const opposite = Boolean(trait.not?.test(t))
    if (!opposite && !trait.hear?.test(t)) continue
    const known = secret.t[trait.key] ?? 0
    const answer = known === 0.5 ? 0.5 : (known === 1) !== opposite ? 1 : 0
    return { kind: 'fact', trait: trait.key, answer }
  }
  return null
}

/** Something true about the secret that hasn't come up yet, said as a hint. */
export function hintFor(secret: Thing, known: string[], random: () => number = Math.random): { trait: string; text: string } | null {
  // The big giveaways last: start with the vaguer facts.
  const late = ['animal', 'plant', 'place', 'bird', 'bug', 'eat', 'drink']
  const open = traits.filter((t) => secret.t[t.key] === 1 && !known.includes(t.key))
  const early = open.filter((t) => !late.includes(t.key))
  const from = early.length ? early : open
  if (!from.length) {
    if (known.includes('letter')) return null
    const first = bare(secret.name)[0]
    return first ? { trait: 'letter', text: `it starts with the letter ${first.toUpperCase()}` } : null
  }
  const pick = from[Math.floor(random() * from.length)]!
  return { trait: pick.key, text: pick.yes }
}
