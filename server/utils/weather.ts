// Weather from Open-Meteo: free, no account or key needed.
import { getSettings } from './settings'

const codes: Record<number, [string, string]> = {
  0: ['clear sky', 'sun'],
  1: ['mainly clear', 'sun'],
  2: ['partly cloudy', 'cloud'],
  3: ['overcast', 'cloud'],
  45: ['fog', 'cloud'],
  48: ['freezing fog', 'cloud'],
  51: ['light drizzle', 'rain'],
  53: ['drizzle', 'rain'],
  55: ['heavy drizzle', 'rain'],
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

export function describeWeatherCode(code: number): { text: string; icon: string } {
  const [text, icon] = codes[code] ?? ['unknown weather', 'cloud']
  return { text, icon }
}

export interface WeatherReport {
  place: string
  units: 'metric' | 'imperial'
  current: { temperature: number; feelsLike: number; humidity: number; wind: number; text: string; icon: string; isDay: boolean }
  days: { date: string; min: number; max: number; rainChance: number; text: string; icon: string }[]
  fetchedAt: string
}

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
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: '4',
  })
  if (weather.units === 'imperial') {
    params.set('temperature_unit', 'fahrenheit')
    params.set('wind_speed_unit', 'mph')
  }
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.timeout(10_000) }).catch(() => null)
  if (!response?.ok) throw createError({ statusCode: 502, statusMessage: 'The weather service (open-meteo.com) didn\'t answer. Is the server online?' })
  const data = (await response.json()) as {
    current: Record<string, number>
    daily: { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: (number | null)[] }
  }
  const report: WeatherReport = {
    place: weather.place,
    units: weather.units,
    current: {
      temperature: Math.round(data.current.temperature_2m!),
      feelsLike: Math.round(data.current.apparent_temperature!),
      humidity: Math.round(data.current.relative_humidity_2m!),
      wind: Math.round(data.current.wind_speed_10m!),
      isDay: data.current.is_day === 1,
      ...describeWeatherCode(data.current.weather_code!),
    },
    days: data.daily.time.map((date, i) => ({
      date,
      min: Math.round(data.daily.temperature_2m_min[i]!),
      max: Math.round(data.daily.temperature_2m_max[i]!),
      rainChance: data.daily.precipitation_probability_max[i] ?? 0,
      ...describeWeatherCode(data.daily.weather_code[i]!),
    })),
    fetchedAt: new Date().toISOString(),
  }
  cache = { key, at: Date.now(), report }
  return report
}

/** One or two sentences the AI can use. */
export function weatherForPrompt(report: WeatherReport): string {
  const deg = report.units === 'metric' ? '°C' : '°F'
  const today = report.days[0]
  const tomorrow = report.days[1]
  return (
    `Weather in ${report.place || 'the owner\'s area'}: now ${report.current.temperature}${deg} (feels like ${report.current.feelsLike}${deg}), ${report.current.text}, humidity ${report.current.humidity}%. ` +
    (today ? `Today ${today.min}–${today.max}${deg}, ${today.text}, ${today.rainChance}% chance of rain. ` : '') +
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
