import { getRobot } from '../../../utils/robots'
import { clearWakes } from '../../../utils/wakeLog'

// Starts a robot's list of wake-ups afresh.
export default defineEventHandler((event) => ({ removed: clearWakes(getRobot(String(getQuery(event).robot ?? '')).id) }))
