import { getRobot } from '../../../utils/robots'
import { wakeEntries } from '../../../utils/wakeLog'

// Every time a robot's wake word fired lately, newest first.
export default defineEventHandler((event) => wakeEntries(getRobot(String(getQuery(event).robot ?? '')).id))
