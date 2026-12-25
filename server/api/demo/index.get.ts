import { demoSwitchedOn } from '../../../shared/demo'
import { demoReadiness } from '../../utils/ready'

// What the Demo page shows: whether demo mode is on, and the "ready to demo?" check for every robot.
export default defineEventHandler(async () => {
  const settings = getSettings()
  return { on: demoSwitchedOn(settings.demo), until: settings.demo.until, ...(await demoReadiness(settings)) }
})
