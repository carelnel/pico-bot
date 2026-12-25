import { z } from 'zod'
import { stopShow, startShow, resumeShow } from '../../../utils/perform'
import { allStories, storyPlan, stretchPlan } from '../../../utils/play'
import { countPlay, endGame } from '../../../utils/games'
import { interruptRobot, tellRobot } from '../../../utils/respond'
import { getRobot, queueCommand } from '../../../utils/robots'
import { settingsFor } from '../../../utils/settings'

// Starts a story, a stretch or a game on this robot from the portal, or stops what it is doing.
export default defineEventHandler(async (event) => {
  const robot = getRobot(getRouterParam(event, 'id')!)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const parsed = z.object({ what: z.enum(['story', 'stretch', 'game', 'resume', 'stop']), id: z.string().max(40).optional(), text: z.string().trim().max(200).optional() }).safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'A story, a stretch, a game, or stop?' })
  const { what, id, text } = parsed.data
  if (what === 'stop') {
    // The sentence it is saying now is finished; nothing follows it.
    const was = stopShow(robot.id)
    interruptRobot(robot.id)
    endGame(robot.id)
    return { ok: true, stopped: was }
  }
  if (!robot.online) throw createError({ statusCode: 409, statusMessage: `${robot.name} is switched off or out of reach.` })
  if (settingsFor(robot.id).sound.muted) throw createError({ statusCode: 409, statusMessage: `${robot.name} is muted. Unmute it first.` })
  if (what === 'resume') {
    if (!resumeShow(robot.id)) throw createError({ statusCode: 404, statusMessage: 'There is nothing to carry on with.' })
    return { ok: true }
  }
  if (what === 'story') {
    const story = allStories().find((s) => s.id === id)
    if (!story) throw createError({ statusCode: 404, statusMessage: 'That story is gone.' })
    endGame(robot.id)
    stopShow(robot.id, false)
    startShow(robot.id, storyPlan(story, `${story.title}.`))
    countPlay('stories')
    return { ok: true, title: story.title }
  }
  if (what === 'stretch') {
    endGame(robot.id)
    stopShow(robot.id, false)
    startShow(robot.id, stretchPlan())
    countPlay('stretches')
    return { ok: true }
  }
  // A game: said to it as if you had asked out loud, and then it listens for your answer.
  if (!text) throw createError({ statusCode: 400, statusMessage: 'Which game?' })
  const reply = await tellRobot(robot.id, text)
  if (reply.listen) queueCommand(robot.id, { type: 'listen' }, 'system')
  return { ok: true, say: reply.say }
})
