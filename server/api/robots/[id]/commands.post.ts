import { guestCommands } from '../../../../shared/guests'
import { commandSchema } from '../../../../shared/protocol'
import { voiceFor } from '../../../utils/character'
import { guestOf } from '../../../utils/guests'
import { getRobot, queueCommand } from '../../../utils/robots'
import { settingsFor } from '../../../utils/settings'
import { setCommandAudio, speechForRobot } from '../../../utils/speech'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')!
  const robot = getRobot(id)
  if (robot.status !== 'paired') throw createError({ statusCode: 400, statusMessage: 'Pair this robot first.' })
  const command = commandSchema.safeParse(await readBody(event))
  if (!command.success) throw createError({ statusCode: 400, statusMessage: command.error.issues[0]?.message ?? 'Not a command' })
  if (guestOf(event) && !(guestCommands as readonly string[]).includes(command.data.type)) throw createError({ statusCode: 403, statusMessage: 'A guest link does not open that.' })
  // A "say" gets its voice made first, so the robot never picks it up before the sound is ready.
  let clip: Awaited<ReturnType<typeof speechForRobot>> | null = null
  if (command.data.type === 'say') {
    // Its own voice and effects. Muted, or without the speech service, the robot still shows the look.
    clip = settingsFor(id).sound.muted ? null : await speechForRobot(command.data.text, await voiceFor(id)).catch(() => null)
  }
  const record = queueCommand(id, command.data, 'portal')
  if (clip) setCommandAudio(record.id, clip)
  return record
})
