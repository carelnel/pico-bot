// The weather as robots show it: on the chest (an animated icon, then the temperature) and on the
// face while resting (the Weather and Time & weather faces in shared/clock.ts). The server sends a
// small RobotWeather with every heartbeat; the portal's previews build the same thing from /api/weather.
import type { ChestAnimation } from './chest'
import { chestAnimations } from './chest'

/** The icons, which are also chest animation keys. */
export const weatherIcons = ['sun', 'night', 'partly', 'cloud', 'fog', 'rain', 'storm', 'snow'] as const
export type WeatherIcon = (typeof weatherIcons)[number]

/** Short words for the round screen (the pixel font has capitals only). */
export const weatherWords: Record<WeatherIcon, string> = {
  sun: 'SUNNY',
  night: 'CLEAR',
  partly: 'PARTLY CLOUDY',
  cloud: 'CLOUDY',
  fog: 'FOGGY',
  rain: 'RAIN',
  storm: 'STORMY',
  snow: 'SNOW',
}

/** Emoji for the portal's forecast cards. */
export const weatherEmoji: Record<WeatherIcon, string> = { sun: '☀️', night: '🌙', partly: '⛅', cloud: '☁️', fog: '🌫️', rain: '🌧️', storm: '⛈️', snow: '❄️' }

/** Open-Meteo (WMO) weather codes: what to call them, and the icon. */
const codes: Record<number, [string, WeatherIcon]> = {
  0: ['clear sky', 'sun'],
  1: ['mainly clear', 'sun'],
  2: ['partly cloudy', 'partly'],
  3: ['overcast', 'cloud'],
  45: ['fog', 'fog'],
  48: ['freezing fog', 'fog'],
  51: ['light drizzle', 'rain'],
  53: ['drizzle', 'rain'],
  55: ['heavy drizzle', 'rain'],
  56: ['freezing drizzle', 'rain'],
  57: ['heavy freezing drizzle', 'rain'],
  61: ['light rain', 'rain'],
  63: ['rain', 'rain'],
  65: ['heavy rain', 'rain'],
  66: ['freezing rain', 'rain'],
  67: ['heavy freezing rain', 'rain'],
  71: ['light snow', 'snow'],
  73: ['snow', 'snow'],
  75: ['heavy snow', 'snow'],
  77: ['snow grains', 'snow'],
  80: ['rain showers', 'rain'],
  81: ['heavy rain showers', 'rain'],
  82: ['violent rain showers', 'rain'],
  85: ['snow showers', 'snow'],
  86: ['heavy snow showers', 'snow'],
  95: ['thunderstorm', 'storm'],
  96: ['thunderstorm with hail', 'storm'],
  99: ['thunderstorm with heavy hail', 'storm'],
}

/** A weather code in words, and its icon. At night a clear sky is a moon, and a partly cloudy one just clouds. */
export function describeWeatherCode(code: number, isDay = true): { text: string; icon: WeatherIcon } {
  const [text, icon] = codes[code] ?? ['unknown weather', 'cloud']
  if (!isDay && icon === 'sun') return { text: code === 0 ? 'clear night' : 'mainly clear night', icon: 'night' }
  if (!isDay && icon === 'partly') return { text, icon: 'cloud' }
  return { text, icon }
}

/** What a robot gets: now, today's high and low, and the temperature drawn for the chest. */
export interface RobotWeather {
  icon: WeatherIcon
  temp: number
  hi: number | null
  lo: number | null
  unit: 'C' | 'F'
  /** The temperature on the 8x8 chest: 8 row bytes, leftmost LED the highest bit. Empty when it doesn't fit. */
  rows: number[]
}

/** The parts of the server's weather report this needs. */
export interface WeatherReportLike {
  units: 'metric' | 'imperial'
  current: { temperature: number; icon: string }
  days: { min: number; max: number }[]
}

export function robotWeather(report: WeatherReportLike | null | undefined): RobotWeather | null {
  if (!report) return null
  const icon = (weatherIcons as readonly string[]).includes(report.current.icon) ? (report.current.icon as WeatherIcon) : 'cloud'
  const today = report.days[0]
  const temp = report.current.temperature
  return { icon, temp, hi: today?.max ?? null, lo: today?.min ?? null, unit: report.units === 'imperial' ? 'F' : 'C', rows: tempFrame(temp)?.map(rowByte) ?? [] }
}

// --- The temperature on the chest -----------------------------------------------------------------
// 3 x 5 digits: two fit side by side with a degree dot, or a minus and one digit.

export const TINY_DIGITS: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '.##', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '.#.', '.#.', '.#.'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
}

function rowByte(row: string): number {
  return row.split('').reduce((byte, ch, i) => (ch === '#' ? byte | (0x80 >> i) : byte), 0)
}

/**
 * The temperature as an 8x8 frame: digits in rows 2 to 6 and a degree dot top right. Null when it
 * can't fit (below -9 or above 99); the chest then shows only the icon.
 */
export function tempFrame(temp: number): string[] | null {
  const t = Math.round(temp)
  if (t < -9 || t > 99) return null
  const grid = Array.from({ length: 8 }, () => '........'.split(''))
  const put = (glyph: string[], x: number) => glyph.forEach((line, r) => line.split('').forEach((ch, c) => ch === '#' && (grid[2 + r]![x + c] = '#')))
  if (t < 0) {
    grid[4]![0] = '#'
    grid[4]![1] = '#'
    put(TINY_DIGITS[String(-t)]!, 3)
  } else if (t < 10) put(TINY_DIGITS[String(t)]!, 2)
  else {
    put(TINY_DIGITS[String(t)[0]!]!, 0)
    put(TINY_DIGITS[String(t)[1]!]!, 4)
  }
  grid[0]![7] = '#'
  return grid.map((row) => row.join(''))
}

/** How long the icon plays before the temperature, and how long the temperature stays. */
export const WEATHER_ICON_MS = 4000
export const WEATHER_TEMP_MS = 2500

/**
 * The chest's "Current weather": the icon's animation for about four seconds, then the temperature.
 * The firmware's chest.py builds the same sequence from the same numbers.
 */
export function weatherChestAnimation(weather: RobotWeather | null, showTemp: boolean): ChestAnimation {
  const base = chestAnimations.find((a) => a.key === 'weather')!
  if (!weather) return base
  const icon = chestAnimations.find((a) => a.key === weather.icon) ?? chestAnimations.find((a) => a.key === 'cloud')!
  const ms = Array.isArray(icon.frameMs) ? icon.frameMs : [icon.frameMs]
  const frames: string[][] = []
  const times: number[] = []
  let total = 0
  let i = 0
  while (total < WEATHER_ICON_MS || i % icon.frames.length !== 0) {
    frames.push(icon.frames[i % icon.frames.length]!)
    const t = ms[i % ms.length]!
    times.push(t)
    total += t
    i++
  }
  const temp = showTemp ? tempFrame(weather.temp) : null
  if (temp) {
    frames.push(temp)
    times.push(WEATHER_TEMP_MS)
  }
  return { ...base, label: `${base.label} (${weatherWords[weather.icon].toLowerCase()})`, color: icon.color, frames, frameMs: times }
}

/** For previews when no place is set yet. */
export const sampleWeather: RobotWeather = { icon: 'partly', temp: 23, hi: 27, lo: 14, unit: 'C', rows: tempFrame(23)!.map(rowByte) }
