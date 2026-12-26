// Weather from Open-Meteo: free, no account or key needed.
import { getSettings } from './settings'
import type { RobotWeather } from '../../shared/weather'
import { describeWeatherCode, robotWeather } from '../../shared/weather'

export { describeWeatherCode }

export interface WeatherReport {
  place: string
  units: 'metric' | 'imperial'
  current: { temperature: number; feelsLike: number; humidity: number; wind: number; text: string; icon: string; isDay: boolean }
  /** `gusts` and `uv` are the day's highest, `null` when the service doesn't say. */
  days: { date: string; min: number; max: number; rainChance: number; text: string; icon: string; gusts?: number | null; uv?: number | null }[]
  /** The next hours, for "rain on the way" and for when the wind or the sun is strongest. `time` is on the clock of that place. */
  hours: { time: string; rainChance: number; icon: string; gusts?: number | null; uv?: number | null }[]
  fetchedAt: string
}

const rounded = (n: number | null | undefined): number | null => (typeof n === 'number' ? Math.round(n) : null)

let cache: { key: string; at: number; report: WeatherReport } | undefined

export async function getWeather(): Promise<WeatherReport | null> {
  const { weather } = getSettings()
  if (!weather.enabled || weather.latitude === null || weather.longitude === null) return null
  const key = `${weather.latitude},${weather.longitude},${weather.units}`
  if (cache && cache.key === key && Date.now() - cache.at < 10 * 60_000) return cache.report
  const params = new URLSearchParams({
    latitude: String(weather.latitude),
    longitude: String(weather.longitude),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_gusts_10m_max,uv_index_max',
    hourly: 'precipitation_probability,weather_code,wind_gusts_10m,uv_index',
    forecast_hours: '14',
    timezone: 'auto',
    forecast_days: '4',
  })
  if (weather.units === 'imperial') {
    params.set('temperature_unit', 'fahrenheit')
    params.set('wind_speed_unit', 'mph')
  }
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null)
  if (!response?.ok) throw createError({ statusCode: 502, statusMessage: 'The weather service (open-meteo.com) didn\'t answer. Is the server online?' })
  const data = (await response.json().catch(() => null)) as {
    current: Record<string, number>
    daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[]; wind_gusts_10m_max?: (number | null)[]; uv_index_max?: (number | null)[] }
    hourly?: { time: string[]; precipitation_probability?: (number | null)[]; weather_code?: number[]; wind_gusts_10m?: (number | null)[]; uv_index?: (number | null)[] }
  } | null
  // An answer that isn't a forecast (an error page, a changed service) is the service not answering.
  if (!data || typeof data.current?.temperature_2m !== 'number' || !Array.isArray(data.daily?.time)) throw createError({ statusCode: 502, statusMessage: 'The weather service (open-meteo.com) sent something that isn\'t a forecast.' })
  const report: WeatherReport = {
    place: weather.place,
    units: weather.units,
    current: {
      temperature: Math.round(data.current.temperature_2m!),
      feelsLike: Math.round(data.current.apparent_temperature!),
      humidity: Math.round(data.current.relative_humidity_2m!),
      wind: Math.round(data.current.wind_speed_10m!),
      isDay: data.current.is_day === 1,
      ...describeWeatherCode(data.current.weather_code!, data.current.is_day === 1),
    },
    days: data.daily.time.map((date, i) => ({
      date,
      min: Math.round(data.daily.temperature_2m_min[i]!),
      max: Math.round(data.daily.temperature_2m_max[i]!),
      rainChance: data.daily.precipitation_probability_max[i] ?? 0,
      gusts: rounded(data.daily.wind_gusts_10m_max?.[i]),
      uv: rounded(data.daily.uv_index_max?.[i]),
      ...describeWeatherCode(data.daily.weather_code[i]!),
    })),
    hours: (data.hourly?.time ?? []).map((time, i) => ({ time, rainChance: data.hourly?.precipitation_probability?.[i] ?? 0, icon: describeWeatherCode(data.hourly?.weather_code?.[i] ?? 0).icon, gusts: rounded(data.hourly?.wind_gusts_10m?.[i]), uv: rounded(data.hourly?.uv_index?.[i]) })),
    fetchedAt: new Date().toISOString(),
  }
  cache = { key, at: Date.now(), report }
  return report
}

let refreshing = false
let triedAt = 0
/** While the weather service is down it is asked once a minute, not on every robot's every heartbeat. */
const RETRY_MS = 60_000
let triedKey = ''

/**
 * The weather robots show, without waiting: the last report (as long as the place hasn't changed),
 * fetching a fresh one in the background when it's older than ten minutes. Null until there is one.
 */
export function robotWeatherNow(): RobotWeather | null {
  const { weather } = getSettings()
  if (!weather.enabled || weather.latitude === null || weather.longitude === null) return null
  const key = `${weather.latitude},${weather.longitude},${weather.units}`
  const stale = !cache || cache.key !== key || Date.now() - cache.at >= 10 * 60_000
  // A new place is fetched at once; a failed try for the same place waits a minute.
  if (stale && !refreshing && (Date.now() - triedAt >= RETRY_MS || triedKey !== key)) {
    refreshing = true
    triedAt = Date.now()
    triedKey = key
    getWeather()
      .catch(() => null)
      .finally(() => (refreshing = false))
  }
  return cache && cache.key === key && Date.now() - cache.at < 3 * 60 * 60_000 ? robotWeather(cache.report) : null
}

/** One or two sentences the AI can use. */
export function weatherForPrompt(report: WeatherReport): string {
  const deg = report.units === 'metric' ? '°C' : '°F'
  const today = report.days[0]
  const tomorrow = report.days[1]
  return (
    `Weather in ${report.place || 'the owner\'s area'}: now ${report.current.temperature}${deg} (feels like ${report.current.feelsLike}${deg}), ${report.current.text}, humidity ${report.current.humidity}%. ` +
    (today ? `Today ${today.min}–${today.max}${deg}, ${today.text}, ${today.rainChance}% chance of rain${today.gusts != null ? `, gusts up to ${today.gusts} ${report.units === 'metric' ? 'km/h' : 'mph'}` : ''}${today.uv != null ? `, UV index up to ${today.uv}` : ''}. ` : '') +
    (tomorrow ? `Tomorrow ${tomorrow.min}–${tomorrow.max}${deg}, ${tomorrow.text}, ${tomorrow.rainChance}% chance of rain.` : '')
  )
}

export async function geocode(query: string) {
  const params = new URLSearchParams({ name: query, count: '6', language: 'en', format: 'json' })
  const response = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null)
  if (!response?.ok) throw createError({ statusCode: 502, statusMessage: 'The place search (open-meteo.com) didn\'t answer.' })
  const data = (await response.json()) as { results?: { name: string; country?: string; admin1?: string; latitude: number; longitude: number }[] }
  return (data.results ?? []).map((r) => ({
    label: [r.name, r.admin1, r.country].filter(Boolean).join(', '),
    latitude: r.latitude,
    longitude: r.longitude,
  }))
}
