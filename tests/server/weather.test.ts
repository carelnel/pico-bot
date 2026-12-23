import { freshData } from './setup'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateSection } from '../../server/utils/settings'
import { getWeather, robotWeatherNow } from '../../server/utils/weather'

const forecast = {
  current: { temperature_2m: 24.4, apparent_temperature: 25, relative_humidity_2m: 40, wind_speed_10m: 9, weather_code: 1, is_day: 1 },
  daily: { time: ['2027-01-01', '2027-01-02'], weather_code: [1, 61], temperature_2m_max: [28, 22], temperature_2m_min: [15, 14], precipitation_probability_max: [10, null] },
  hourly: { time: ['2027-01-01T10:00'], precipitation_probability: [null], weather_code: [1] },
}
const place = (latitude: number) => void updateSection('weather', { enabled: true, place: 'Pretoria', latitude, longitude: 28.2 })
const settle = () => new Promise((r) => setTimeout(r, 20))

beforeEach(() => void freshData())
afterEach(() => void vi.unstubAllGlobals())

describe('the weather', () => {
  it('reads a forecast, with gaps in it filled', async () => {
    place(-25.71)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(forecast)))
    const report = (await getWeather())!
    expect(report.current.temperature).toBe(24)
    expect(report.days[1]!.rainChance).toBe(0)
    expect(report.hours[0]!.rainChance).toBe(0)
  })

  it('treats an answer that isn\'t a forecast as the service being down', async () => {
    place(-25.72)
    for (const body of ['<html>busy</html>', '{"error":true,"reason":"too many requests"}', '{}', 'null']) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status: 200 })))
      await expect(getWeather()).rejects.toMatchObject({ statusCode: 502 })
    }
  })

  it('asks a service that is down once a minute, not on every heartbeat', async () => {
    place(-25.73)
    const fetch = vi.fn(async () => new Response('down', { status: 503 }))
    vi.stubGlobal('fetch', fetch)
    for (let i = 0; i < 30; i++) {
      expect(robotWeatherNow()).toBeNull()
      await settle()
    }
    expect(fetch).toHaveBeenCalledTimes(1)
    // A new place is looked up straight away all the same.
    place(-26.2)
    robotWeatherNow()
    await settle()
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
