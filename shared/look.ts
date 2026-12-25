// A face and a chest drawing that fit what is being said, for when the AI picked the plain ones (or
// none at all). Words are a rough guide, so this only ever replaces "neutral" and the talking mouth.

interface Hint {
  when: RegExp
  expression?: string
  chest?: string
  gesture?: string
}

// First match wins, so the specific ones come before the general ones.
const hints: Hint[] = [
  { when: /\b(happy birthday|many happy returns)\b/, expression: 'excited', chest: 'cake', gesture: 'cheer' },
  { when: /\b(merry christmas|happy christmas)\b/, expression: 'excited', chest: 'tree' },
  { when: /\b(happy new year|fireworks?)\b/, expression: 'excited', chest: 'firework' },
  { when: /\b(congratulations|congrats|well done|you did it|nailed it|hooray|woo+hoo+|yay+|brilliant news|amazing news)\b/, expression: 'excited', chest: 'firework', gesture: 'cheer' },
  { when: /\b(thunder|lightning|storms?)\b/, expression: 'scared', chest: 'storm' },
  { when: /\b(snow(ing|y|s)?|blizzard|frost)\b/, expression: 'surprised', chest: 'snow' },
  { when: /\b(rain(ing|y|s)?|drizzle|showers|umbrella|pouring)\b/, expression: 'shy', chest: 'rain' },
  { when: /\b(fog(gy)?|mist(y)?)\b/, expression: 'confused', chest: 'fog' },
  { when: /\b(sunny|sunshine|clear skies|blue sky|heatwave)\b/, expression: 'happy', chest: 'sun' },
  { when: /\b(cloudy|overcast|grey sky|gray sky)\b/, expression: 'bored', chest: 'cloud' },
  { when: /\b(the moon|moonlight|stars? (are|is) out|night sky|stargaz\w+)\b/, expression: 'love', chest: 'night' },
  { when: /\b(rocket|spaceship|astronauts?|outer space|launch(ed|es)?|planets?|galaxy|mars|jupiter|saturn)\b/, expression: 'excited', chest: 'rocket' },
  { when: /\b(i love you|love you too|you'?re the best|means a lot|so kind|that'?s sweet|aw+|bless)\b/, expression: 'love', chest: 'love' },
  { when: /\b(ha(ha)+|he(he)+|that'?s funny|good one|made me laugh|giggl\w+|joke)\b/, expression: 'wink', chest: 'happy', gesture: 'flap' },
  { when: /\b(sing(ing)?|songs?|music|melody|tune|la la|dance|dancing)\b/, expression: 'happy', chest: 'music' },
  { when: /\b(coffee|tea|a cuppa|a break|biscuits?)\b/, expression: 'happy', chest: 'cup' },
  { when: /\b(glass of water|drink some water|hydrat\w+|thirsty)\b/, expression: 'happy', chest: 'drop' },
  { when: /\b(cake|party|celebrat\w+)\b/, expression: 'excited', chest: 'cake' },
  { when: /\b(present|gift)s?\b/, expression: 'excited', chest: 'gift' },
  { when: /\b(flowers?|garden|spring is|bloom\w*)\b/, expression: 'happy', chest: 'flower' },
  { when: /\b(ghosts?|spooky|haunted|creepy)\b/, expression: 'scared', chest: 'ghost' },
  { when: /\b(scary|frighten\w+|terrif\w+|eek|yikes|vacuum)\b/, expression: 'scared' },
  { when: /\b(oh no|that'?s (sad|awful|rough|a shame|terrible)|i'?m sorry (to hear|about)|poor (you|thing)|sorry to hear|my condolences|that sucks|oof)\b/, expression: 'sad', chest: 'sad', gesture: 'droop' },
  { when: /\b(sleepy|tired|yawn\w*|bed ?time|sleep well|sweet dreams|good ?night|nap)\b/, expression: 'sleepy', chest: 'sleeping' },
  { when: /\b(dizzy|my head is spinning|mind blown|whoa+|wo+w|no way|goodness|blimey|crikey|really\?)\b/, expression: 'surprised', chest: 'sparkle' },
  { when: /\b(not sure|no idea|i don'?t know|hard to say|can'?t tell|confus\w+|what do you mean|say that again|didn'?t (quite )?(catch|get))\b/, expression: 'confused' },
  { when: /\b(boring|bored|dull|yawn)\b/, expression: 'bored' },
  { when: /\b(rude|how dare|not nice|that'?s mean|grr+|hmph)\b/, expression: 'angry', chest: 'sad' },
  { when: /\b(blush\w*|embarrass\w+|shy|oh stop|flatter\w+)\b/, expression: 'shy', chest: 'love' },
  { when: /\b(did you know|fun fact|turns out|fascinating|interesting|ooh|actually,)\b/, expression: 'excited', chest: 'sparkle' },
  { when: /\b(hmm+|let me think|let'?s see|i wonder|i reckon|i think|probably|maybe)\b/, expression: 'thinking', chest: 'thinking' },
  { when: /\b(done|sorted|all set|got it|consider it done|noted)\b/, expression: 'happy', chest: 'check' },
  { when: /\b(hello|hi there|good (morning|afternoon|evening)|welcome back|nice to see you)\b/, expression: 'happy', chest: 'heartbeat', gesture: 'wave' },
  { when: /\b(bye|goodbye|see you|take care|cheerio)\b/, expression: 'sad', chest: 'heartbeat', gesture: 'wave' },
  { when: /\b(great|lovely|brilliant|wonderful|nice one|neat|excellent|fantastic|glad|love (it|that))\b/, expression: 'happy', chest: 'happy' },
]

export interface Look {
  expression: string
  chest: string
  gesture: string
}

const plainFaces = new Set(['', 'neutral'])
const plainChests = new Set(['', 'speaking', 'off', 'heartbeat'])

/**
 * The look for these words. What was already chosen is kept; only a plain face, a plain chest and
 * "no gesture" are filled in, and a question the robot asks gets a curious face when nothing else fits.
 */
export function lookFor(say: string, chosen: Partial<Look> = {}): Look {
  const out: Look = { expression: chosen.expression || 'neutral', chest: chosen.chest || 'speaking', gesture: chosen.gesture || 'none' }
  const fillFace = plainFaces.has(out.expression)
  const fillChest = plainChests.has(out.chest)
  if (!fillFace && !fillChest) return out
  const text = say.toLowerCase()
  const hit = hints.find((h) => h.when.test(text))
  if (hit) {
    if (fillFace && hit.expression) out.expression = hit.expression
    if (fillChest && hit.chest) out.chest = hit.chest
    // A gesture only comes along when the face came from the same hint, so the two agree.
    if (out.gesture === 'none' && hit.gesture && fillFace) out.gesture = hit.gesture
  } else if (fillFace && /\?\s*$/.test(say.trim())) {
    out.expression = 'thinking'
  }
  return out
}

/**
 * What the eyes do with these words, there being no head to nod or shake: a nod with a "yes", a
 * shake with a "no". Only for a plain yes or no at the very start; "no problem" is not a no.
 */
export function eyesFor(say: string): 'nod' | 'shake' | undefined {
  const t = say.trim().toLowerCase()
  if (/^no (problem|worries|trouble|doubt|sweat|way|wonder|need)\b/.test(t)) return undefined
  if (/^(yes|yeah|yep|yup|sure|of course|absolutely|certainly|definitely|indeed|correct|that'?s right|you bet|will do|okay|ok|right away|i do|i am|i can)\b/.test(t)) return 'nod'
  if (/^(no|nope|nah|not really|not yet|i'?m afraid not|sorry,? (but )?no|i can'?t|i don'?t think so|i don'?t|never)\b/.test(t)) return 'shake'
  return undefined
}

/** A line that isn't one of the last few said, so the same joke doesn't come twice in a row. */
export function pickFresh<T>(options: T[], recent: T[], random: () => number = Math.random): T {
  const fresh = options.filter((o) => !recent.includes(o))
  const from = fresh.length ? fresh : options.filter((o) => o !== recent.at(-1))
  const pool = from.length ? from : options
  return pool[Math.floor(random() * pool.length)]!
}
