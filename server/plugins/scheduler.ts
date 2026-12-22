import { startScheduler, stopScheduler } from '../utils/scheduler'

// Reminders, alarms, timers, meeting alerts and the robot's quirks all run off one clock.
export default defineNitroPlugin((nitro) => {
  startScheduler()
  nitro.hooks.hook('close', () => stopScheduler())
})
