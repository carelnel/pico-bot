import { z } from 'zod'
import { banterPartner, startBanter, stopBanter } from '../../utils/banter'
import { endGame } from '../../utils/games'
import { stopShow } from '../../utils/perform'
import { getRobot } from '../../utils/robots'
import { settingsFor } from '../../utils/settings'

const body = z.object({ robot: z.string().max(64), with: z.string().max(64).optional(), topic: z.string().trim().max(120).optional(), stop: z.boolean().optional() })

// Two robots chatting with each other, started (or stopped) from the Games & stories page.
export default defineEventHandler(async (event) => {
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Which two robots?' })
  const { topic, stop } = parsed.data
  const robot = getRobot(parsed.data.robot)
  if (stop) return { ok: true, stopped: stopBanter(robot.id) }
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: `${robot.name} is switched off or out of reach.` })
  if (settingsFor(robot.id).sound.muted) throw createError({ statusCode: 409, statusMessage: `${robot.name} is muted. Unmute it first.` })
  if (parsed.data.with === robot.id) throw createError({ statusCode: 400, statusMessage: 'It takes two different robots.' })
  // Whatever this one was doing makes way; the other one is only asked when it is free.
  endGame(robot.id)
  stopShow(robot.id, false)
  const wanted = parsed.data.with ? getRobot(parsed.data.with) : null
  const partner = banterPartner(robot.id, wanted ? [{ kind: 'robot', id: wanted.id, name: wanted.name }] : undefined)
  const name = partner.name ?? wanted?.name ?? 'The other robot'
  if (!partner.robot) throw createError({ statusCode: 409, statusMessage: partner.why === 'busy' ? `${name} is busy with something else.` : partner.why === 'muted' ? `${name} is muted or on do not disturb.` : wanted ? `${name} is switched off or out of reach.` : 'No other robot is switched on.' })
  startBanter(robot.id, partner.robot.id, { topic })
  return { ok: true, with: partner.robot.id }
})
