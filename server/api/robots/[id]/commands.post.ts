import { commandSchema } from '../../../../shared/protocol'
import { getRobot, queueCommand, robotOverrides } from '../../../utils/robots'
import { setCommandAudio, speechForRobot } from '../../../utils/speech'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const robot = getRobot(id)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const command = commandSchema.safeParse(await readBody(event))
  if (!command.success) throw createError({ statusCode: 400, statusMessage: command.error.issues[0]?.message ?? 'Not a command' })
  const record = queueCommand(id, command.data, 'portal')
  if (command.data.type === 'say') {
    // The voice is made now, so the robot can start speaking the moment it picks the command up.
    const overrides = robotOverrides(id)
    try {
      setCommandAudio(record.id, await speechForRobot(command.data.text, { voice: overrides.ttsVoice, speaker: overrides.speaker }))
    } catch {
      // Without the speech service the robot still shows the words on its face.
    }
  }
  return record
})
