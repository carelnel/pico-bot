// Handy answers and little games that need no internet and no AI: unit conversions, the time in
// other cities, the moon, riddles, a quiz and a few very short stories.

// --- unit conversions ---------------------------------------------------------------------------------

interface Unit { names: string[]; kind: string; factor: number; one: string; many: string }
const U = (kind: string, factor: number, one: string, many: string, ...names: string[]): Unit => ({ kind, factor, one, many, names: [one, many, ...names] })

/** Each unit as a multiple of its kind's base (metre, gram, litre, second, km/h). Temperatures are done by hand. */
const units: Unit[] = [
  U('length', 0.001, 'millimetre', 'millimetres', 'mm', 'millimeter', 'millimeters'),
  U('length', 0.01, 'centimetre', 'centimetres', 'cm', 'centimeter', 'centimeters'),
  U('length', 1, 'metre', 'metres', 'm', 'meter', 'meters'),
  U('length', 1000, 'kilometre', 'kilometres', 'km', 'kilometer', 'kilometers', 'k', 'ks', 'kays'),
  U('length', 0.0254, 'inch', 'inches', 'in'),
  U('length', 0.3048, 'foot', 'feet', 'ft'),
  U('length', 0.9144, 'yard', 'yards', 'yd'),
  U('length', 1609.344, 'mile', 'miles', 'mi'),
  U('weight', 1, 'gram', 'grams', 'g'),
  U('weight', 1000, 'kilogram', 'kilograms', 'kg', 'kilo', 'kilos', 'kgs'),
  U('weight', 28.3495, 'ounce', 'ounces', 'oz'),
  U('weight', 453.592, 'pound', 'pounds', 'lb', 'lbs'),
  U('weight', 6350.29, 'stone', 'stone', 'stones', 'st'),
  U('weight', 1_000_000, 'tonne', 'tonnes', 'ton', 'tons'),
  U('volume', 0.001, 'millilitre', 'millilitres', 'ml', 'milliliter', 'milliliters', 'mils'),
  U('volume', 1, 'litre', 'litres', 'l', 'liter', 'liters'),
  U('volume', 0.005, 'teaspoon', 'teaspoons', 'tsp'),
  U('volume', 0.015, 'tablespoon', 'tablespoons', 'tbsp'),
  U('volume', 0.25, 'cup', 'cups'),
  U('volume', 0.568, 'pint', 'pints'),
  U('volume', 4.546, 'gallon', 'gallons'),
  U('time', 1, 'second', 'seconds', 'sec', 'secs'),
  U('time', 60, 'minute', 'minutes', 'min', 'mins'),
  U('time', 3600, 'hour', 'hours', 'hr', 'hrs'),
  U('time', 86400, 'day', 'days'),
  U('time', 604800, 'week', 'weeks'),
  U('time', 31_557_600, 'year', 'years'),
  U('speed', 1, 'kilometre an hour', 'kilometres an hour', 'kph', 'km/h', 'kmh', 'kilometers an hour', 'kilometres per hour', 'kilometers per hour'),
  U('speed', 1.609344, 'mile an hour', 'miles an hour', 'mph', 'miles per hour'),
  U('speed', 3.6, 'metre a second', 'metres a second', 'm/s', 'meters a second', 'metres per second', 'meters per second'),
  U('speed', 1.852, 'knot', 'knots'),
  U('temperature', 1, 'degree Celsius', 'degrees Celsius', 'celsius', 'centigrade', 'c', 'degrees c', 'degrees centigrade', 'degree c'),
  U('temperature', 1, 'degree Fahrenheit', 'degrees Fahrenheit', 'fahrenheit', 'f', 'degrees f', 'degree f'),
]
const unitNamed = (said: string): Unit | undefined => {
  const s = said.trim().toLowerCase().replace(/^(a |an |one )/, '')
  return units.find((u) => u.names.some((n) => n.toLowerCase() === s))
}
const unitWords = units.flatMap((u) => u.names).sort((a, b) => b.length - a.length).map((n) => n.replace(/[/.]/g, '\\$&')).join('|')

export interface Conversion { value: number; from: string; result: number; to: string }

/** "how many cups in a litre", "convert 5 miles to kilometres", "what's 72 fahrenheit in celsius", "10 kg in pounds". */
export function tryConvert(heard: string, numberOf: (s: string) => number | null): Conversion | null {
  const t = heard.toLowerCase().replace(/[?!]/g, '').replace(/\s+/g, ' ').trim()
  let amount: string | undefined, from: string | undefined, to: string | undefined
  let m = new RegExp(`^how many (${unitWords}) (?:are |is )?(?:there )?(?:in|to|make|are in|is in|is|are) (.+?) (${unitWords})$`).exec(t)
  if (m) [, to, amount, from] = m
  if (!m) {
    m = new RegExp(`^(?:convert |what'?s |what is |how much is |how many is |how far is |how heavy is |how long is |how hot is |how fast is )?(.+?) ?(${unitWords}) (?:in|to|into|as) (${unitWords})$`).exec(t)
    if (m) [, amount, from, to] = m
  }
  if (!amount || !from || !to) return null
  const a = unitNamed(from)
  const b = unitNamed(to)
  const cleaned = amount.replace(/^(a|an)$/, 'one').replace(/^minus /, '-')
  const value = /^-?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned) : cleaned.startsWith('-') ? -(numberOf(cleaned.slice(1)) ?? NaN) : (numberOf(cleaned) ?? NaN)
  if (!a || !b || a.kind !== b.kind || a === b || !Number.isFinite(value)) return null
  let result: number
  if (a.kind === 'temperature') result = a.one.includes('Celsius') ? (value * 9) / 5 + 32 : ((value - 32) * 5) / 9
  else result = (value * a.factor) / b.factor
  const round = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Math.abs(n) >= 10 ? Math.round(n * 10) / 10 : Math.round(n * 100) / 100)
  return { value, from: value === 1 ? a.one : a.many, result: round(result), to: round(result) === 1 ? b.one : b.many }
}

// --- the time somewhere else --------------------------------------------------------------------------

export const cityZones: Record<string, string> = {
  london: 'Europe/London', england: 'Europe/London', 'the uk': 'Europe/London', britain: 'Europe/London', dublin: 'Europe/Dublin', ireland: 'Europe/Dublin', lisbon: 'Europe/Lisbon', portugal: 'Europe/Lisbon',
  paris: 'Europe/Paris', france: 'Europe/Paris', berlin: 'Europe/Berlin', germany: 'Europe/Berlin', amsterdam: 'Europe/Amsterdam', 'the netherlands': 'Europe/Amsterdam', brussels: 'Europe/Brussels', madrid: 'Europe/Madrid', spain: 'Europe/Madrid',
  rome: 'Europe/Rome', italy: 'Europe/Rome', zurich: 'Europe/Zurich', switzerland: 'Europe/Zurich', vienna: 'Europe/Vienna', stockholm: 'Europe/Stockholm', sweden: 'Europe/Stockholm', oslo: 'Europe/Oslo', norway: 'Europe/Oslo',
  copenhagen: 'Europe/Copenhagen', helsinki: 'Europe/Helsinki', warsaw: 'Europe/Warsaw', prague: 'Europe/Prague', athens: 'Europe/Athens', greece: 'Europe/Athens', istanbul: 'Europe/Istanbul', turkey: 'Europe/Istanbul', moscow: 'Europe/Moscow', kyiv: 'Europe/Kyiv',
  'new york': 'America/New_York', boston: 'America/New_York', washington: 'America/New_York', miami: 'America/New_York', toronto: 'America/Toronto', chicago: 'America/Chicago', dallas: 'America/Chicago', houston: 'America/Chicago',
  denver: 'America/Denver', 'los angeles': 'America/Los_Angeles', la: 'America/Los_Angeles', 'san francisco': 'America/Los_Angeles', seattle: 'America/Los_Angeles', california: 'America/Los_Angeles', vancouver: 'America/Vancouver', hawaii: 'Pacific/Honolulu',
  'mexico city': 'America/Mexico_City', mexico: 'America/Mexico_City', 'sao paulo': 'America/Sao_Paulo', brazil: 'America/Sao_Paulo', 'buenos aires': 'America/Argentina/Buenos_Aires', argentina: 'America/Argentina/Buenos_Aires', santiago: 'America/Santiago', bogota: 'America/Bogota', lima: 'America/Lima',
  johannesburg: 'Africa/Johannesburg', joburg: 'Africa/Johannesburg', 'cape town': 'Africa/Johannesburg', pretoria: 'Africa/Johannesburg', durban: 'Africa/Johannesburg', 'south africa': 'Africa/Johannesburg', nairobi: 'Africa/Nairobi', kenya: 'Africa/Nairobi',
  lagos: 'Africa/Lagos', nigeria: 'Africa/Lagos', cairo: 'Africa/Cairo', egypt: 'Africa/Cairo', accra: 'Africa/Accra', casablanca: 'Africa/Casablanca', windhoek: 'Africa/Windhoek', harare: 'Africa/Harare',
  dubai: 'Asia/Dubai', 'abu dhabi': 'Asia/Dubai', riyadh: 'Asia/Riyadh', 'tel aviv': 'Asia/Jerusalem', israel: 'Asia/Jerusalem', tehran: 'Asia/Tehran', karachi: 'Asia/Karachi', pakistan: 'Asia/Karachi',
  mumbai: 'Asia/Kolkata', delhi: 'Asia/Kolkata', 'new delhi': 'Asia/Kolkata', bangalore: 'Asia/Kolkata', india: 'Asia/Kolkata', dhaka: 'Asia/Dhaka', bangkok: 'Asia/Bangkok', thailand: 'Asia/Bangkok', jakarta: 'Asia/Jakarta',
  singapore: 'Asia/Singapore', 'kuala lumpur': 'Asia/Kuala_Lumpur', 'hong kong': 'Asia/Hong_Kong', beijing: 'Asia/Shanghai', shanghai: 'Asia/Shanghai', china: 'Asia/Shanghai', taipei: 'Asia/Taipei', manila: 'Asia/Manila',
  seoul: 'Asia/Seoul', korea: 'Asia/Seoul', tokyo: 'Asia/Tokyo', japan: 'Asia/Tokyo', perth: 'Australia/Perth', adelaide: 'Australia/Adelaide', brisbane: 'Australia/Brisbane', sydney: 'Australia/Sydney', melbourne: 'Australia/Melbourne', australia: 'Australia/Sydney',
  auckland: 'Pacific/Auckland', wellington: 'Pacific/Auckland', 'new zealand': 'Pacific/Auckland', reykjavik: 'Atlantic/Reykjavik', iceland: 'Atlantic/Reykjavik',
}

// --- the moon -----------------------------------------------------------------------------------------

const SYNODIC = 29.530588853
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14)

export interface Moon { phase: string; lit: number; daysToFull: number; daysToNew: number }

/** The phase of the moon on a day (to within a few hours, which is plenty for a desk robot). */
export function moonOn(day = new Date()): Moon {
  const age = ((((day.getTime() - NEW_MOON) / 86_400_000) % SYNODIC) + SYNODIC) % SYNODIC
  const names = ['a new moon', 'a waxing crescent', 'at first quarter', 'waxing gibbous', 'full', 'waning gibbous', 'at last quarter', 'a waning crescent']
  const phase = names[Math.floor(((age + SYNODIC / 16) / SYNODIC) * 8) % 8]!
  const half = SYNODIC / 2
  return { phase, lit: Math.round(((1 - Math.cos((2 * Math.PI * age) / SYNODIC)) / 2) * 100), daysToFull: Math.round((age <= half ? half - age : SYNODIC - age + half) * 10) / 10, daysToNew: Math.round((SYNODIC - age) * 10) / 10 }
}

/** The moon as 8 rows for the chest: lit part on the right while waxing, on the left while waning. */
export function moonFrame(day = new Date()): number[] {
  const age = ((((day.getTime() - NEW_MOON) / 86_400_000) % SYNODIC) + SYNODIC) % SYNODIC
  const k = age / SYNODIC // 0 new, 0.5 full
  const rows: number[] = []
  for (let y = 0; y < 8; y++) {
    const dy = (y - 3.5) / 4
    const half = Math.sqrt(Math.max(0, 1 - dy * dy)) * 4
    let row = 0
    for (let x = 0; x < 8; x++) {
      const dx = x - 3.5
      if (Math.abs(dx) > half) continue
      // The terminator moves from the right edge (new) across to the left edge (full), then back.
      const edge = Math.cos(2 * Math.PI * k) * half
      const lit = k < 0.5 ? dx >= edge : dx <= -edge
      const rim = Math.abs(dx) > half - 1 || y === 0 || y === 7
      if (lit || rim) row |= 0x80 >> x
    }
    rows.push(row)
  }
  return rows
}

// --- riddles, a quiz, stories -------------------------------------------------------------------------

export const riddles: { ask: string; answer: string; accept: string[] }[] = [
  { ask: 'What has keys but can\'t open a single door?', answer: 'A piano', accept: ['piano', 'keyboard'] },
  { ask: 'What gets wetter the more it dries?', answer: 'A towel', accept: ['towel'] },
  { ask: 'I have hands but I can\'t clap. What am I?', answer: 'A clock', accept: ['clock', 'watch'] },
  { ask: 'What has a neck but no head?', answer: 'A bottle', accept: ['bottle'] },
  { ask: 'What goes up but never comes down?', answer: 'Your age', accept: ['age'] },
  { ask: 'What has one eye but can\'t see?', answer: 'A needle', accept: ['needle'] },
  { ask: 'What can you catch but not throw?', answer: 'A cold', accept: ['cold'] },
  { ask: 'What has teeth but can\'t bite?', answer: 'A comb', accept: ['comb', 'zip', 'zipper', 'saw'] },
  { ask: 'What is full of holes but still holds water?', answer: 'A sponge', accept: ['sponge'] },
  { ask: 'The more you take, the more you leave behind. What are they?', answer: 'Footsteps', accept: ['footstep', 'footsteps', 'steps'] },
  { ask: 'What has a face and two hands but no arms or legs?', answer: 'A clock', accept: ['clock', 'watch'] },
  { ask: 'What runs but never walks, and has a bed but never sleeps?', answer: 'A river', accept: ['river', 'stream'] },
  { ask: 'What can travel around the world while staying in one corner?', answer: 'A stamp', accept: ['stamp'] },
  { ask: 'What has words but never speaks?', answer: 'A book', accept: ['book'] },
  { ask: 'What gets bigger the more you take away from it?', answer: 'A hole', accept: ['hole'] },
  { ask: 'I\'m light as a feather, but nobody can hold me for long. What am I?', answer: 'Your breath', accept: ['breath'] },
  { ask: 'What has a thumb and four fingers but isn\'t alive?', answer: 'A glove', accept: ['glove', 'mitten'] },
  { ask: 'What kind of room has no doors or windows?', answer: 'A mushroom', accept: ['mushroom'] },
]

export const quiz: { ask: string; options: [string, string, string]; right: 0 | 1 | 2 }[] = [
  { ask: 'Which planet is closest to the sun?', options: ['Venus', 'Mercury', 'Mars'], right: 1 },
  { ask: 'How many legs does a spider have?', options: ['Six', 'Eight', 'Ten'], right: 1 },
  { ask: 'What is the largest ocean?', options: ['The Atlantic', 'The Indian', 'The Pacific'], right: 2 },
  { ask: 'Which animal is the tallest?', options: ['The giraffe', 'The elephant', 'The ostrich'], right: 0 },
  { ask: 'How many minutes are there in a day?', options: ['One thousand four hundred and forty', 'One thousand two hundred', 'Two thousand'], right: 0 },
  { ask: 'What do bees make?', options: ['Wax only', 'Honey', 'Silk'], right: 1 },
  { ask: 'Which metal is liquid at room temperature?', options: ['Mercury', 'Tin', 'Lead'], right: 0 },
  { ask: 'What is the capital of Australia?', options: ['Sydney', 'Melbourne', 'Canberra'], right: 2 },
  { ask: 'How many strings does a violin have?', options: ['Four', 'Five', 'Six'], right: 0 },
  { ask: 'What is the hardest natural material?', options: ['Granite', 'Diamond', 'Steel'], right: 1 },
  { ask: 'Which is the longest river in Africa?', options: ['The Congo', 'The Zambezi', 'The Nile'], right: 2 },
  { ask: 'How many sides does a hexagon have?', options: ['Five', 'Six', 'Seven'], right: 1 },
  { ask: 'What gas do plants take in from the air?', options: ['Oxygen', 'Nitrogen', 'Carbon dioxide'], right: 2 },
  { ask: 'Who painted the Mona Lisa?', options: ['Leonardo da Vinci', 'Michelangelo', 'Rembrandt'], right: 0 },
  { ask: 'What is the smallest prime number?', options: ['One', 'Two', 'Three'], right: 1 },
  { ask: 'Which bird can fly backwards?', options: ['The swallow', 'The hummingbird', 'The kingfisher'], right: 1 },
  { ask: 'How many bones does an adult human have?', options: ['Two hundred and six', 'One hundred and fifty', 'Three hundred'], right: 0 },
  { ask: 'What is the largest planet in our solar system?', options: ['Saturn', 'Neptune', 'Jupiter'], right: 2 },
  { ask: 'Which country has the most people?', options: ['India', 'The United States', 'Brazil'], right: 0 },
  { ask: 'What colour do you get when you mix blue and yellow?', options: ['Purple', 'Green', 'Orange'], right: 1 },
  { ask: 'How many players are on the field for one football team?', options: ['Nine', 'Eleven', 'Thirteen'], right: 1 },
  { ask: 'What is frozen water called?', options: ['Steam', 'Ice', 'Dew'], right: 1 },
  { ask: 'Which is the fastest land animal?', options: ['The cheetah', 'The lion', 'The springbok'], right: 0 },
  { ask: 'How many continents are there?', options: ['Five', 'Six', 'Seven'], right: 2 },
  { ask: 'What does a thermometer measure?', options: ['Pressure', 'Temperature', 'Wind'], right: 1 },
  { ask: 'Which ocean lies between Africa and Australia?', options: ['The Indian', 'The Atlantic', 'The Arctic'], right: 0 },
  { ask: 'How many zeros are in one million?', options: ['Five', 'Six', 'Seven'], right: 1 },
  { ask: 'What is a baby kangaroo called?', options: ['A cub', 'A joey', 'A kit'], right: 1 },
  { ask: 'Which instrument has eighty-eight keys?', options: ['The piano', 'The organ', 'The accordion'], right: 0 },
  { ask: 'What is the boiling point of water at sea level, in Celsius?', options: ['Ninety', 'One hundred', 'One hundred and twenty'], right: 1 },
]

export const stories: { title: string; text: string }[] = [
  { title: 'The Brave Little Screw', text: 'Once there was a very small screw who held a very big bridge together. Nobody ever thanked him, because nobody knew he was there. One windy night the bridge began to hum and sway. The little screw held on with all his thread. In the morning the bridge was still standing, and a painter gave him a fresh coat of red. He has been proud and shiny ever since.' },
  { title: 'The Robot Who Counted Stars', text: 'A small robot sat on a windowsill and decided to count every star. She got to four hundred and twelve before a cloud went by. So she started again. Night after night she counted, and night after night she lost her place. One evening a child asked what the answer was. The robot thought for a moment and said: enough to keep looking. And they both looked up.' },
  { title: 'The Kettle and the Clock', text: 'The kettle thought the clock was boring, and the clock thought the kettle was loud. Every morning the kettle whistled and the clock ticked, and neither would say hello. Then one day the power went out. The clock stopped, the kettle stayed cold, and the kitchen was terribly quiet. When the lights came back, the kettle whistled as loudly as it could, and the clock ticked right along. They have kept time together ever since.' },
  { title: 'The Snail Who Was Late', text: 'A snail set off for a birthday party in spring. He packed a leaf, a crumb and a very small present. He crossed the garden path, which took a week. He climbed the garden wall, which took a month. When he arrived, the party was long over. But it was nearly next year\'s party, so he was the very first guest, and everyone agreed he had the best manners in the garden.' },
  { title: 'The Lighthouse Cat', text: 'A grey cat lived in a lighthouse and believed she owned the sea. Every night she sat beside the lamp and watched the ships go by. One foggy night the lamp went out. The cat yowled so loudly from the top of the tower that the keeper woke, climbed the stairs and lit it again. A ship slid safely past the rocks. The cat washed a paw and went back to owning the sea.' },
  { title: 'The Desk Robot\'s Day Off', text: 'A desk robot once took a day off. He did not tell the time. He did not set a single timer. He looked out of the window, watched a pigeon, and thought about clouds. By lunchtime he rather missed being asked things. By evening he had prepared three jokes and the weather. When his person came home and said hello, he said it back before they had even finished.' },
]

/** Decorations for the time of year: what to doodle now and then, and whether today is the day itself. */
export function seasonal(now: Date): { drawings: string[]; label: string; today: boolean } | null {
  const m = now.getMonth() + 1
  const d = now.getDate()
  if (m === 12 && d === 31) return { drawings: ['firework', 'sparkle'], label: 'New Year\'s Eve', today: true }
  if (m === 1 && d === 1) return { drawings: ['firework', 'sparkle'], label: 'New Year\'s Day', today: true }
  if (m === 12 && d <= 26) return { drawings: d === 25 ? ['tree', 'gift', 'star'] : ['tree', 'star', 'tree'], label: d === 25 ? 'Christmas Day' : d === 24 ? 'Christmas Eve' : 'December', today: d === 24 || d === 25 }
  if (m === 10 && d >= 25) return { drawings: ['pumpkin', 'ghost'], label: d === 31 ? 'Halloween' : 'nearly Halloween', today: d === 31 }
  if (m === 2 && d === 14) return { drawings: ['love', 'flower'], label: 'Valentine\'s Day', today: true }
  return null
}
