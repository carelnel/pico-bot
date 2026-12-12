import { askAi } from '../../utils/ai'
import { authenticateRobot, markActive, robotOverrides, saveConversation, touchRobot } from '../../utils/robots'
import { pcmToWav, speechForRobot, transcribe } from '../../utils/speech'

// The robot heard someone: it sends what its microphone recorded (raw 16-bit mono samples), and gets
// back what to say (as a sound to fetch), which face to pull and which gesture to make.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  const started = Date.now()
  const pcm = (await readRawBody(event, false)) ?? Buffer.alloc(0)
  const recordRate = Number(getHeader(event, 'x-sample-rate')) || 16000
  const playRate = Number(getHeader(event, 'x-play-rate')) || 16000
  touchRobot(robot.id, { mode: 'thinking' }, undefined, true)
  markActive(robot.id)
  const overrides = robotOverrides(robot.id)
  const voice = { voice: overrides.ttsVoice, speaker: overrides.speaker }

  const { text } = pcm.length > 3200 ? await transcribe(pcmToWav(pcm, recordRate)) : { text: '' }
  const heard = text.trim()
  if (!heard) {
    const say = 'Sorry, I didn\'t catch that.'
    const audio = await speechForRobot(say, voice, playRate).catch(() => null)
    return { heard: '', say, expression: 'sad', chest: 'off', gesture: 'none', audio }
  }

  let reply
  try {
    reply = await askAi(robot.id, heard, { persona: overrides.persona })
  } catch (error) {
    const message = (error as { statusMessage?: string }).statusMessage ?? 'My brain is not answering.'
    reply = { say: message, expression: 'sad' as const, chest: 'warning' as const, gesture: 'none' as const }
  }
  const audio = await speechForRobot(reply.say, voice, playRate).catch(() => null)
  saveConversation(robot.id, heard, reply.say, reply.expression, Date.now() - started)
  return { heard, ...reply, audio }
})
