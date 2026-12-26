import { z } from 'zod'
import { listRobots } from '../utils/robots'
import { announceTo, robotsIn } from '../utils/rooms'

const body = z.object({
  text: z.string().trim().min(1).max(300),
  /** Rooms by name and robots by id. Both left out: every robot. */
  rooms: z.array(z.string().max(60)).max(40).optional(),
  robots: z.array(z.string().max(64)).max(40).optional(),
})

// A message for a room, a robot or everyone, from the portal. Each robot says it, shows it or keeps
// it for later, the way its own sound settings have it; the answer says which.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Type what they should say (300 letters at most).' })
  const { text, rooms, robots } = parsed.data
  if (!listRobots('paired').length) throw createError({ statusCode: 404, statusMessage: 'There is no robot to say it yet.' })
  const named = [...(rooms ?? []).map((name) => ({ kind: 'room' as const, id: name, name })), ...(robots ?? []).map((id) => ({ kind: 'robot' as const, id, name: id }))]
  const to = robotsIn(named.length ? named : [{ kind: 'everyone', id: '', name: 'everyone' }])
  if (!to.length) throw createError({ statusCode: 404, statusMessage: 'There is no robot there.' })
  return { told: announceTo(to, /[.!?…]$/.test(text) ? text : `${text}.`).told }
})
