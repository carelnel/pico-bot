import { startScheduler, stopScheduler } from '../utils/scheduler'
import { flushTallies } from '../utils/stats'

// Reminders, alarms, timers, meeting alerts and the robot's quirks all run off one clock.
export default defineNitroPlugin((nitro) => {
  startScheduler()
  nitro.hooks.hook('close', () => {
    stopScheduler()
    // The last minute of counted time (online, at the desk) is written down before the server stops.
    try {
      flushTallies()
    } catch { /* the database is already closed */ }
  })
})
