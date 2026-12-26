// Words the robot should say in another way than its voice would by itself: names, mostly. Only what
// is spoken changes; captions, memory and the AI keep the real spelling. The speech service does the
// work (speech/pronounce.py).
import { z } from 'zod'

/**
 * How to work out the sound of a word. "voice": the way the robot's voice reads the other spelling.
 * A language: the way that language reads the word (or the other spelling, when there is one).
 * "ipa": exact sounds in the phonetic alphabet.
 * The languages are the ones Piper's espeak-ng can read written in our letters; Zulu and Xhosa are not among them.
 */
export const readAs = [
  { value: 'voice', label: 'Spelled another way' },
  { value: 'af', label: 'The Afrikaans way' },
  { value: 'nl', label: 'The Dutch way' },
  { value: 'en-gb-x-rp', label: 'The British way' },
  { value: 'en-us', label: 'The American way' },
  { value: 'de', label: 'The German way' },
  { value: 'fr', label: 'The French way' },
  { value: 'es', label: 'The Spanish way' },
  { value: 'pt', label: 'The Portuguese way' },
  { value: 'it', label: 'The Italian way' },
  { value: 'pl', label: 'The Polish way' },
  { value: 'sv', label: 'The Swedish way' },
  { value: 'sw', label: 'The Swahili way' },
  { value: 'tn', label: 'The Setswana way' },
  { value: 'ipa', label: 'Exact sounds (IPA)' },
] as const
export type ReadAs = (typeof readAs)[number]['value']

export const spokenWordSchema = z.object({
  word: z.string().trim().min(1).max(60),
  /** Left empty with a language: the word itself is what that language reads. */
  say: z.string().trim().max(100),
  read: z.enum(readAs.map((r) => r.value) as [ReadAs, ...ReadAs[]]),
})
export type SpokenWord = z.infer<typeof spokenWordSchema>
export const spokenWordsSchema = z.array(spokenWordSchema).max(100)

/** Can this one be used: is there a word, and something to go by? */
export const wordReady = (w: SpokenWord): boolean => Boolean(w.word.trim() && (w.say.trim() || (w.read !== 'voice' && w.read !== 'ipa')))

/** The entry for a name, however its capitals were typed. */
export const wordFor = (words: SpokenWord[], name: string): SpokenWord | undefined => words.find((w) => name.trim() && w.word.trim().toLowerCase() === name.trim().toLowerCase())

/** The list without rows that are not filled in, ready to save. */
export const tidyWords = (words: SpokenWord[]): SpokenWord[] => words.filter(wordReady).map((w) => ({ word: w.word.trim(), say: w.say.trim(), read: w.read }))
