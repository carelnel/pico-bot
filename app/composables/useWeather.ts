import type { RobotWeather, WeatherReportLike } from '~~/shared/weather'
import { robotWeather, sampleWeather } from '~~/shared/weather'

type Report = WeatherReportLike & { place: string }
const report = ref<Report | null>(null)
const loaded = ref(false)
let loading: Promise<void> | null = null
let timer: ReturnType<typeof setInterval> | undefined

/**
 * The current weather for the previews (the chest's "Current weather" and the weather faces), shared
 * by every page and refreshed every ten minutes. `live` is null until a place is set on Weather & calendar;
 * `shown` falls back to a made-up sunny-ish day so the previews still show something.
 */
export function useWeather() {
  function load() {
    loading ??= $fetch<Report | null>('/api/weather')
      .then((r) => (report.value = r ?? null))
      .catch(() => (report.value = null))
      .then(() => {
        loaded.value = true
        loading = null
      })
    return loading
  }
  if (import.meta.client && !loaded.value && !loading) {
    load()
    timer ??= setInterval(load, 10 * 60_000)
  }
  const live = computed<RobotWeather | null>(() => robotWeather(report.value))
  const shown = computed<RobotWeather>(() => live.value ?? sampleWeather)
  return { report, live, shown, loaded, reload: load }
}
