// When the sun comes up and goes down, worked out from where you are (no internet needed).
// The usual sunrise equation; good to a minute or two away from the poles.

const rad = Math.PI / 180

export interface SunTimes {
  /** Null where the sun doesn't rise or doesn't set that day. */
  sunrise: Date | null
  sunset: Date | null
  /** Daylight in minutes (0 in polar night, 1440 under the midnight sun). */
  daylightMinutes: number
}

export function sunTimes(latitude: number, longitude: number, day = new Date()): SunTimes {
  const noonUtc = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12)
  // Days since 1 January 2000, noon, corrected for where on the globe "today" is.
  const n = Math.round(noonUtc / 86_400_000 - 10957.5 - longitude / 360)
  const solarNoon = n - longitude / 360
  const anomaly = (357.5291 + 0.98560028 * solarNoon) % 360
  const centre = 1.9148 * Math.sin(anomaly * rad) + 0.02 * Math.sin(2 * anomaly * rad) + 0.0003 * Math.sin(3 * anomaly * rad)
  const lambda = (anomaly + centre + 180 + 102.9372) % 360
  const transit = 2451545 + solarNoon + 0.0053 * Math.sin(anomaly * rad) - 0.0069 * Math.sin(2 * lambda * rad)
  const declination = Math.asin(Math.sin(lambda * rad) * Math.sin(23.4397 * rad))
  const cosHour = (Math.sin(-0.833 * rad) - Math.sin(latitude * rad) * Math.sin(declination)) / (Math.cos(latitude * rad) * Math.cos(declination))
  if (cosHour > 1) return { sunrise: null, sunset: null, daylightMinutes: 0 }
  if (cosHour < -1) return { sunrise: null, sunset: null, daylightMinutes: 1440 }
  const hour = Math.acos(cosHour) / rad
  const toDate = (julian: number) => new Date((julian - 2440587.5) * 86_400_000)
  return { sunrise: toDate(transit - hour / 360), sunset: toDate(transit + hour / 360), daylightMinutes: Math.round((hour / 180) * 1440) }
}
