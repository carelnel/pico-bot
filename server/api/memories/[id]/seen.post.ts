import { gotIt } from '../../../utils/dates'

// "Got it": ticks off what the robot last brought up about this fact.
export default defineEventHandler((event) => ({ ok: gotIt(Number(getRouterParam(event, 'id'))) }))
