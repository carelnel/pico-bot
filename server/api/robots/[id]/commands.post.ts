import { commandSchema } from '../../../../shared/protocol'
import { getRobot, queueCommand, robotOverrides } from '../../../utils/robots'
import { setCommandAudio, speechForRobot } from '../../../utils/speech'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const robot = getRobot(id)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const command = commandSchema.safeParse(await readBody(event))
  if (!command.success) throw createError({ statusCode: 400, statusMessage: command.error.issues[0]?.message ?? 'Not a command' })
  // A "say" gets its voice made first, so the robot never picks it up before the sound is ready.
  let clip: Awaited<ReturnType<typeof speechForRobot>> | null = null
  if (command.data.type === 'say') {
    const overrides = robotOverrides(id)
    // Without the speech service the robot still shows the words on its face.
    clip = await speechForRobot(command.data.text, { voice: overrides.ttsVoice, speaker: overrides.speaker }).catch(() => null)
  }
  const record = queueCommand(id, command.data, 'portal')
  if (clip) setCommandAudio(record.id, clip)
  return record
})
