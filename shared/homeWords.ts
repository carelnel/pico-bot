// What a robot says about the things in the house: what it did, and how they are.
import { numberWords } from './commands'
import type { HomeAsk, HomeDevice, HomeQuestion } from './home'
import { colourWords, theDevice } from './home'

/** How something is right now, as Home Assistant tells it. */
export interface HomeState { state: string; attributes: Record<string, unknown> }
export type HomeStates = Map<string, HomeState>

const capital = (s: string) => s.replace(/^\p{Ll}/u, (c) => c.toUpperCase())
const list = (items: string[]) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '')
const isMany = (label: string) => / and /.test(label) || /^all /.test(label) || (/[^s]s$/.test(label) && !/'s$/.test(label))
/** "The kitchen light" for three of them is "the kitchen lights". */
const called = (label: string, n: number) => (n > 1 && /\b(?:light|lamp|bulb|plug|socket|fan|blind|curtain|lock|speaker|heater|window|door)$/.test(label) ? `${label}s` : label)
const names = (devices: HomeDevice[], most = 5) => (devices.length > most ? `${list(devices.slice(0, most - 1).map((d) => theDevice(d.name)))}, and ${numberWords(devices.length - most + 1)} more` : list(devices.map((d) => theDevice(d.name))))

/** Nothing is known of it: switched off at the wall, out of batteries, out of reach. */
export const isGone = (s: HomeState | undefined): boolean => !s || s.state === 'unavailable'

/** "The kitchen lights are on." */
export function doneWords(ask: HomeAsk, devices: HomeDevice[]): string {
  const label = called(ask.label, devices.length)
  const be = isMany(label) ? 'are' : 'is'
  const kind = devices[0]?.kind
  const how = (): string => {
    switch (ask.do) {
      case 'open': return `${be} opening`
      case 'close': return `${be} closing`
      case 'stop': return isMany(label) ? 'have stopped' : 'has stopped'
      case 'lock': return `${be} locked`
      case 'unlock': return `${be} unlocked`
      case 'level': return `${be} ${kind === 'cover' ? 'going to' : 'at'} ${numberWords(ask.value ?? 0)} percent`
      case 'temperature': return `${be} set to ${numberWords(ask.value ?? 0)} degrees`
      case 'colour': return `${be} ${colourWords(ask.colour ?? '')}`
      case 'up':
      case 'down': {
        const up = ask.do === 'up'
        if (kind === 'climate') return `${be} a degree ${up ? 'warmer' : 'cooler'}`
        return `${be} a bit ${kind === 'media' ? (up ? 'louder' : 'quieter') : kind === 'fan' ? (up ? 'faster' : 'slower') : up ? 'brighter' : 'dimmer'}`
      }
      case 'start': return `${be} on ${isMany(label) ? 'their' : 'its'} way`
      case 'dock': return `${be} going back to ${isMany(label) ? 'their docks' : 'its dock'}`
      case 'arm': return `${be} armed`
      case 'disarm': return `${be} disarmed`
      default: return `${be} ${ask.do === 'on' && kind === 'vacuum' ? 'on its way' : ask.do}`
    }
  }
  return `${capital(label)} ${how()}.`
}

/** "The kitchen counter isn't answering." */
export const goneWords = (devices: HomeDevice[]): string => (devices.length ? `${capital(names(devices, 3))} ${devices.length > 1 ? 'aren\'t' : 'isn\'t'} answering.` : '')

const opposite: Partial<Record<HomeQuestion, HomeQuestion>> = { on: 'off', off: 'on', open: 'closed', closed: 'open', locked: 'unlocked', unlocked: 'locked' }

/** How it is, in the words of the question. */
export function stateOf(d: HomeDevice, s: HomeState, ask: HomeQuestion): HomeQuestion {
  if (d.kind === 'lock' || d.type === 'lock') {
    // A lock says "locked"; a sensor in a lock says "on" when it is open.
    if (s.state === 'open' || s.state === 'opening') return 'open'
    return d.asked ? (s.state === 'on' ? 'unlocked' : 'locked') : s.state === 'locked' ? 'locked' : 'unlocked'
  }
  if (ask === 'open' || ask === 'closed') return ['open', 'opening', 'on'].includes(s.state) ? 'open' : 'closed'
  if (d.kind === 'media') return ['off', 'standby', 'unknown'].includes(s.state) ? 'off' : 'on'
  if (d.kind === 'vacuum') return ['cleaning', 'mowing', 'returning', 'on'].includes(s.state) ? 'on' : 'off'
  if (d.kind === 'climate') return s.state === 'off' || s.state === 'unknown' ? 'off' : 'on'
  if (d.kind === 'valve') return ['open', 'opening'].includes(s.state) ? 'on' : 'off'
  return s.state === 'on' ? 'on' : 'off'
}

const units: Record<string, string> = { '°C': 'degrees', '°F': 'degrees', '%': 'percent', 'W': 'watts', 'kW': 'kilowatts', 'Wh': 'watt hours', 'kWh': 'kilowatt hours', 'MWh': 'megawatt hours', 'lx': 'lux', 'ppm': 'parts per million', 'hPa': 'hectopascal', 'mbar': 'millibar', 'V': 'volts', 'A': 'amps', 'µg/m³': 'micrograms', 'L': 'litres' }

/** The number something measures. A thermostat measures the room it is in. */
export function reading(d: HomeDevice, s: HomeState): { value: number; unit: string } | null {
  const value = Number(d.kind === 'climate' ? s.attributes.current_temperature : s.state)
  if (!Number.isFinite(value) || s.state === '') return null
  return { value: Math.round(value * 10) / 10, unit: d.kind === 'climate' ? 'degrees' : units[String(s.attributes.unit_of_measurement ?? '')] ?? String(s.attributes.unit_of_measurement ?? '') }
}

/** The answer to a question about them. `say` puts a number in words. */
export function answerWords(ask: HomeAsk, devices: HomeDevice[], states: HomeStates, say: (n: number) => string | null): string {
  const q = ask.ask!
  const here = devices.filter((d) => !isGone(states.get(d.id)))
  const gone = devices.filter((d) => isGone(states.get(d.id)))
  if (!here.length) return goneWords(gone)
  const label = called(ask.label, devices.length)
  if (q === 'value') {
    const d = here[0]!
    const r = reading(d, states.get(d.id)!)
    if (!r) {
      const s = states.get(d.id)!.state
      return s === 'unknown' ? `${capital(theDevice(d.name))} hasn't told anything yet.` : `${capital(theDevice(d.name))} says ${s.replace(/_/g, ' ')}.`
    }
    const words = `${say(r.value) ?? r.value}${r.unit ? ` ${r.unit}` : ''}`
    if (theDevice(d.name) === ask.label) return `${capital(ask.label)} is ${words}.`
    return `It's ${words} ${/^(?:upstairs|downstairs|outside|inside)$/.test(ask.label) ? ask.label : `in ${ask.label}`}.`
  }
  const is = (d: HomeDevice) => stateOf(d, states.get(d.id)!, q)
  const aside = gone.length && gone.length <= 3 ? ` ${goneWords(gone)}` : ''

  if (devices.length === 1 && !ask.want) {
    const d = here[0]!
    const now = is(d)
    const s = states.get(d.id)!
    const what = capital(theDevice(d.name))
    const be = isMany(theDevice(d.name)) ? 'are' : 'is'
    // A lock can't tell whether the door it is in stands open.
    if ((q === 'open' || q === 'closed') && (now === 'locked' || now === 'unlocked')) return `I can only see the lock: ${theDevice(d.name)} ${be} ${now}.`
    const bright = now === 'on' && d.kind === 'light' && Number(s.attributes.brightness) > 0 ? Math.round(Number(s.attributes.brightness) / 2.55) : 0
    const extra = bright && bright < 100 ? `, at ${numberWords(bright)} percent` : now === 'on' && d.kind === 'climate' && Number(s.attributes.temperature) ? `, set to ${say(Number(s.attributes.temperature))} degrees` : ''
    return `${now === q ? 'Yes' : 'No'}, ${what.replace(/^The /, 'the ').replace(/^My /, 'my ')} ${be} ${now}${extra}.`
  }

  const yes = here.filter((d) => is(d) === q)
  const no = here.filter((d) => is(d) !== q)
  const other = opposite[q] ?? q
  const wanted = ask.want ?? 'all'
  const lead = (w: string) => (ask.want === 'list' ? '' : `${w}, `)
  // ("All the lights" is what was asked about; the answer is about "the lights".)
  const them = label === 'everything' ? 'everything' : label.replace(/^all (?:the )?/, 'the ')
  const verb = (n: number) => (n === 1 ? 'is' : 'are')
  if (!yes.length) return capital(`${lead('No')}${them === 'everything' ? `nothing is ${q}` : here.length === 1 ? `${names(here)} is ${other}` : `none of ${them} ${isMany(them) ? 'are' : 'is'} ${q}`}.${aside}`)
  if (!no.length) return capital(`${lead('Yes')}${them === 'everything' ? `everything is ${q}` : here.length === 1 ? `${names(here)} is ${q}` : `${here.length === 2 ? 'both of' : 'all of'} ${them} are ${q}`}.${aside}`)
  // "Is everything locked?" No, and this is what isn't.
  if (wanted === 'all' && no.length <= 5) return capital(`${lead('No')}${names(no)} ${verb(no.length)} ${other}.${aside}`)
  return capital(`${ask.want === 'any' ? 'Yes, ' : ''}${names(yes)} ${verb(yes.length)} ${q}.${aside}`)
}
