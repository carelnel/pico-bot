import { z } from 'zod'
import { firmware08 } from '../../utils/notify'
import { listRobots, queueCommand } from '../../utils/robots'

// One Wi-Fi network for every robot to remember. A robot that is off is not sent it: a command waits
// five minutes, and a password is not kept on the server for longer than it takes to hand it over.
export default defineEventHandler(async (event) => {
  const body = z.object({ ssid: z.string().trim().min(1).max(32), password: z.string().max(64) }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'A network needs a name of up to 32 characters, and its password.' })
  const robots = listRobots('paired').filter((r) => !r.virtual)
  if (!robots.length) throw createError({ statusCode: 400, statusMessage: 'There is no robot to give it to yet.' })
  const sent: string[] = []
  const missed: { name: string; why: 'off' | 'old' }[] = []
  for (const r of robots) {
    if (!firmware08(r)) missed.push({ name: r.name, why: 'old' })
    else if (!r.online) missed.push({ name: r.name, why: 'off' })
    else {
      queueCommand(r.id, { type: 'wifi', ...body.data }, 'portal')
      sent.push(r.name)
    }
  }
  return { sent, missed }
})
