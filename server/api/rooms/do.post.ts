import { z } from 'zod'
import { roomActions } from '../../../shared/rooms'
import { MusicError } from '../../utils/music'
import { doInRoom, robotsIn } from '../../utils/rooms'

const body = z.object({
  /** The room. Left out: every robot. */
  room: z.string().max(60).optional(),
  action: z.enum(roomActions),
  /** A volume or a brightness, 0 to 100. */
  value: z.number().min(0).max(100).optional(),
  /** What to play. Left out: whatever "play music" plays. */
  query: z.string().trim().max(120).optional(),
})

// One button for a whole room: mute, dim, music, sleep.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: parsed.error.issues[0]?.message ?? 'That is not something a room can do.' })
  const { room, action, value, query } = parsed.data
  const robots = robotsIn([room ? { kind: 'room', id: room, name: room } : { kind: 'everyone', id: '', name: 'everyone' }])
  if (!robots.length) throw createError({ statusCode: 404, statusMessage: room ? `There is no robot in ${room}.` : 'There is no robot yet.' })
  try {
    const done = await doInRoom(robots, action, { value, query })
    if (!done.robots.length) throw createError({ statusCode: 409, statusMessage: `Nobody is switched on there.` })
    return { robots: done.robots, title: done.title ?? null }
  } catch (error) {
    if (error instanceof MusicError) throw createError({ statusCode: 409, statusMessage: error.message })
    throw error
  }
})
