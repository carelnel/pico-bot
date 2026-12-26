// Sounds to sleep or work to (rain, the sea, a fan, white noise), and a stop timer for whatever is
// playing: "play the sea for an hour", "stop the music in thirty minutes".
import type { CommandMatch } from './commands'
import { parseDuration } from './commands'
import { parseWhen } from './when'

export const noises = [
  { key: 'rain', label: 'Rain', title: 'rain', blurb: 'Steady rain with drops close by.' },
  { key: 'sea', label: 'Sea', title: 'the sea', blurb: 'Slow waves rolling in and out.' },
  { key: 'fan', label: 'Fan', title: 'a fan', blurb: 'A low, even hum of moving air.' },
  { key: 'white', label: 'White noise', title: 'white noise', blurb: 'A plain hiss that covers other sounds.' },
] as const
export type NoiseKey = (typeof noises)[number]['key']
export const noiseKeys = noises.map((n) => n.key) as [NoiseKey, ...NoiseKey[]]

/** The longest a stop timer can be: a whole night. */
export const MAX_STOP_SECONDS = 12 * 3600

const LENGTH = '((?:(?:about |another |the next )*)(?:half an hour|an hour and a half|[\\w -]*?(?:seconds?|minutes?|mins?|hours?)(?: and (?:a half|[\\w -]+? minutes?))?))'

/** How long "half an hour" or "another twenty minutes" is, when that is all that was said. */
function lengthOf(said: string): number | null {
  const t = said.trim().replace(/^(?:about |another |the next |just )+/, '')
  if (!/^(?:half an hour|(?:an?|\d+|[a-z]+(?:[ -][a-z]+){0,2}) (?:seconds?|minutes?|mins?|hours?)(?: and (?:a half|.+ minutes?))?)$/.test(t)) return null
  const seconds = parseDuration(t)
  return seconds && seconds <= MAX_STOP_SECONDS ? seconds : null
}

/** How long until "eleven" or "half past ten", when that is a time and nothing else. */
function secondsUntil(said: string, now: Date): number | null {
  const when = parseWhen(`at ${said}`, now)
  const left = when && !when.rest && !when.repeat ? Math.round((when.at.getTime() - now.getTime()) / 1000) : 0
  return left > 0 && left <= MAX_STOP_SECONDS ? left : null
}

/** Takes "for half an hour" or "until eleven" off the end of a request to play something. */
export function takeLength(t: string, now?: Date): { rest: string; seconds?: number } {
  const until = now ? /^(.+?) (?:until|till) (.+)$/.exec(t) : null
  const left = until ? secondsUntil(until[2]!, now!) : null
  if (left) return { rest: until![1]!, seconds: left }
  const m = new RegExp(`^(.+?) for ${LENGTH}$`).exec(t)
  const seconds = m ? lengthOf(m[2]!) : null
  return seconds ? { rest: m![1]!, seconds } : { rest: t }
}

const noiseWords: [RegExp, NoiseKey][] = [
  [/^(?:rain|the rain|rainfall|falling rain|raindrops|a rain ?storm|rain ?storm|rain on (?:a|the) (?:roof|window|tent))$/, 'rain'],
  [/^(?:the )?(?:sea|ocean|sea ?side|beach|surf|waves|ocean waves|sea waves|waves (?:on|at) the (?:beach|shore))$/, 'sea'],
  [/^(?:a |the )?(?:fan|electric fan|desk fan|air ?con(?:ditioner)?)$/, 'fan'],
  [/^(?:some )?(?:white|static|background|pink|brown|plain)$/, 'white'],
]

/** Which sound "the sound of the sea", "rain sounds" or "white noise" asks for. */
export function noiseOf(said: string, plainWord = true): NoiseKey | null {
  let t = said.trim().replace(/^(?:some |me )+/, '')
  const of = /^(?:(?:the |a )?(?:sounds?|noises?) of) (.+)$/.exec(t)
  const tail = /^(.+?) (?:sounds?|noises?)$/.exec(t)
  if (!of && !tail && !plainWord) return null
  t = (of?.[1] ?? tail?.[1] ?? t).replace(/^(?:some |a bit of )/, '')
  if (tail && /^(?:sleep|sleeping|bedtime|relaxing|calming|soothing|nature)$/.test(t)) return 'rain'
  if (tail && /^(?:focus|work|working|study|concentration)$/.test(t)) return 'white'
  const hit = noiseWords.find(([re]) => re.test(t))?.[1] ?? null
  // "Play white" is not a sound, "white noise" is.
  return hit === 'white' && !tail ? null : hit
}

const WHAT = '(?:(?:the |that |this |your )?(?:music|sounds?|noise|white noise|radio|song|playlist|rain|sea|ocean|waves|fan|playing|playback|spotify)|it|that|playing(?: music)?)'

export function matchSounds(t: string, now: Date): CommandMatch | null {
  // The stop timer.
  let m = new RegExp(`^(?:stop|end|pause|kill|fade out|(?:turn|switch|shut) off|cut)(?: ${WHAT})? (in|after|at) (.+)$`).exec(t)
    ?? new RegExp(`^(?:turn|switch|shut) ${WHAT} off (in|after|at) (.+)$`).exec(t)
    ?? /^(?:(?:set|start|put on) )?(?:a |the |my )?(?:sleep|music|sound) timer (for|to|of|at) (.+)$/.exec(t)
    ?? /^(?:keep playing|keep going|play|play on|carry on)(?: (?:the music|it|that|this|music))? (for (?:another|the next)|until|till) (.+)$/.exec(t)
  if (m) {
    const said = m[2]!
    const seconds = m[1] === 'at' || m[1] === 'until' || m[1] === 'till' ? null : lengthOf(said)
    if (seconds) return { key: 'music_timer', seconds }
    if (/^(?:at|until|till|to)$/.test(m[1]!)) {
      const left = secondsUntil(said, now)
      if (left) return { key: 'music_timer', seconds: left }
    }
  }
  if (/^(?:set |start )?(?:a |the |my )?sleep timer$/.test(t)) return { key: 'music_timer', seconds: 1800 }
  if (new RegExp(`^(?:when (?:does|will|is) ${WHAT} (?:stop|end|go off|stopping)|how long (?:until|till|before) ${WHAT} (?:stops|ends|goes off)|how long (?:will|does) ${WHAT} (?:play|keep playing|go on)(?: for)?|how (?:long|much)(?: time)? is left on the (?:sleep|music) timer)$`).test(t)) return { key: 'music_timer', target: 'left' }
  if (/^(?:cancel|stop|turn off|clear|remove|delete) (?:the |my )?(?:sleep|music|sound) timer$|^(?:don'?t|do not) (?:stop|turn off) (?:the )?(?:music|sound|radio|noise|playing|rain|sea|fan)$|^(?:keep playing|play|play on)(?: it| that)? all (?:night|day)(?: long)?$/.test(t)) return { key: 'music_timer', target: 'off' }

  // "Turn off the rain", "stop the fan".
  if (/^(?:stop|end|turn off|switch off|kill|no more) (?:the |that |this )?(?:rain|sea|ocean|waves|fan|white noise|noise|sounds?)(?: sounds?| noises?)?$|^(?:turn|switch) (?:the |that )?(?:rain|sea|ocean|waves|fan|white noise|noise)(?: sounds?| noise)? off$/.test(t)) return { key: 'music_stop' }

  // The sounds.
  const { rest, seconds } = takeLength(t, now)
  if (/^(?:(?:play|put on)(?: me)? something to (?:sleep|fall asleep|relax) to|help me (?:fall asleep|sleep|get to sleep)|i can'?t (?:sleep|fall asleep))$/.test(rest)) return { key: 'noise_play', target: 'rain', seconds }
  m = /^(?:play|put on|start|start playing|let'?s (?:hear|listen to)|listen to|i want to (?:hear|listen to)|i want|give me|make|turn on|switch on)(?: me| us)? (.+?)(?: (?:on|please))?$/.exec(rest)
  const asked = m ? noiseOf(m[1]!, /^(?:play|put on|start playing|let|listen|i want to)/.test(rest)) : noiseOf(rest, false)
  return asked ? { key: 'noise_play', target: asked, seconds } : null
}
