import { authenticateRobot, markActive, touchRobot } from '../../utils/robots'
import { interruptRobot, replyToRobot } from '../../utils/respond'
import { pcmToWav, transcribe } from '../../utils/speech'
import { listPersonalities } from '../../utils/personality'
import { eyesFor } from '../../../shared/look'
import { isVirtual } from '../../utils/virtual'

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
  // It was cut short to be told this ("wait, I meant..."): the reply it was giving ends where it got to.
  const cut = getHeader(event, 'x-cut')
  if (cut !== undefined) interruptRobot(robot.id, Number(cut))
  touchRobot(robot.id, { mode: 'thinking' }, undefined, true)
  markActive(robot.id)

  // A virtual robot whose page has no microphone (browsers only allow one on a secure page) sends
  // what was typed instead of a recording. From there on it is the same conversation.
  const typed = getHeader(event, 'x-typed')
  if (typed !== undefined && isVirtual(robot.id)) {
    let said = ''
    try {
      said = decodeURIComponent(typed).trim().slice(0, 500)
    } catch { /* not what the page sends: treated as nothing heard */ }
    return replyToRobot(robot.id, said, playRate, started)
  }

  // The names it is likely to hear, and the words the owner has had to correct before.
  const { ai, chat } = getSettings()
  const names = [ai.robotName, ai.ownerName, ...(await listPersonalities()).map((p) => p.name), ...chat.corrections.map((c) => c.meant)].filter(Boolean)
  const hotwords = [...new Set(names)].join(' ')
  const { text } = pcm.length > 3200 ? await transcribe(pcmToWav(pcm, recordRate), { hotwords }) : { text: '' }
  const reply = await replyToRobot(robot.id, text.trim(), playRate, started)
  // A nod of the eyes with a yes, a shake with a no (firmware that doesn't know this leaves it out).
  return { ...reply, eyes: eyesFor(reply.say) }
})

