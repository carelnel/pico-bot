import { guestOf } from '../../utils/guests'
import { getWeather } from '../../utils/weather'

export default defineEventHandler(async (event) => {
  const report = await getWeather()
  // A guest's picture of the robot shows the sky, not where the house is.
  return report && guestOf(event) ? { ...report, place: '' } : report
})
