import { authenticateRobot, markActive, touchRobot } from '../../utils/robots'
import { replyToRobot } from '../../utils/respond'
import { pcmToWav, transcribe } from '../../utils/speech'

// The robot heard someone: it sends what its microphone recorded (raw 16-bit mono samples), and gets
// back what to say (as a sound to fetch), which face to pull and which gesture to make.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  const started = Date.now()
  const pcm = (await readRawBody(event, false)) ?? Buffer.alloc(0)
  // What the robot says its microphone and speaker run at, kept to rates that exist.
  const rate = (header: string) => Math.max(8000, Math.min(48000, Math.round(Number(getHeader(event, header))) || 16000))
  const recordRate = rate('x-sample-rate')
  const playRate = rate('x-play-rate')
  touchRobot(robot.id, { mode: 'thinking' }, undefined, true)
  markActive(robot.id)

  const { text } = pcm.length > 3200 ? await transcribe(pcmToWav(pcm, recordRate)) : { text: '' }
  return replyToRobot(robot.id, text.trim(), playRate, started)
})

