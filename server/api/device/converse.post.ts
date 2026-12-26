import { authenticateRobot, markActive, touchRobot } from '../../utils/robots'
import { interruptRobot, replyToRobot, talkIsOver } from '../../utils/respond'
import { hearLive } from '../../utils/speech'
import { askedOf, heardFed, likelyWords, waitFor } from '../../utils/hearing'
import { warmLocal } from '../../utils/localAi'
import { eyesFor } from '../../../shared/look'
import { settingsFor } from '../../utils/settings'
import { isVirtual } from '../../utils/virtual'

// The robot heard someone: it sends what its microphone recorded (raw 16-bit mono samples), and gets
// back what to say (as a sound to fetch), which face to pull and which gesture to make.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  const started = Date.now()
  // What the robot says its microphone and speaker run at, kept to rates that exist.
  const rate = (header: string) => Math.max(8000, Math.min(48000, Math.round(Number(getHeader(event, header))) || 16000))
  const recordRate = rate('x-sample-rate')
  const playRate = rate('x-play-rate')
  // It was cut short to be told this ("wait, I meant..."): the reply it was giving ends where it got to.
  const cut = getHeader(event, 'x-cut')
  if (cut !== undefined) interruptRobot(robot.id, Number(cut))
  touchRobot(robot.id, { mode: 'listening' }, undefined, true)
  markActive(robot.id)
  warmLocal(robot.id)

  // How it came to be listening: a tap, a conversation, or an answer to something it asked.
  const asked = askedOf(getHeader(event, 'x-asked'))
  const ended = talkIsOver(robot.id, asked)
  // From 0.20 on a robot has tones for "I heard you" and "I heard nothing". It says so (X-Tones), and
  // with '1' that the second one will sound: then that is the answer when nobody spoke.
  const tones = getHeader(event, 'x-tones')

  // A virtual robot whose page has no microphone (browsers only allow one on a secure page) sends
  // what was typed instead of a recording. From there on it is the same conversation.
  const typed = getHeader(event, 'x-typed')
  if (typed !== undefined && isVirtual(robot.id)) {
    let said = ''
    try {
      said = decodeURIComponent(typed).trim().slice(0, 500)
    } catch { /* not what the page sends: treated as nothing heard */ }
    return replyToRobot(robot.id, said, playRate, started, { asked, hearing: { how: 'typed' }, letGo: !said && tones === '1' })
  }

  // (For "why this answer?": a press, or it was still listening after its last answer.)
  const how = asked === 'more' || asked === 'answer' ? 'followup' as const : 'button' as const
  const { sttModel, pauseSeconds } = settingsFor(robot.id).voice
  // A virtual robot that sent its recording a piece at a time (/api/device/hear): that was it.
  const fed = getHeader(event, 'x-heard') === 'fed' && isVirtual(robot.id) ? heardFed(robot.id) : null
  if (fed) {
    const said = (await fed.text).trim()
    const reply = await replyToRobot(robot.id, said, playRate, started, { asked, hearing: { how, whisper: sttModel, pauseMs: pauseSeconds * 1000, hearMs: Date.now() - started }, letGo: tones === '1' && fed.spoke() === false })
    return { ...reply, eyes: eyesFor(reply.say) }
  }

  if (ended) {
    // The conversation was closed while it was still speaking ("goodnight", through the AI). The
    // answer, with nothing in it, ends the recording; the rest of that is not listened to.
    event.node.req.resume()
    return replyToRobot(robot.id, '', playRate, started, { asked })
  }

  const hotwords = await likelyWords(robot.id)
  // The recording is listened to while it arrives. When the speaker has stopped, a robot that asked
  // to be told (X-Early-Stop) gets an interim "102" and stops recording; either way the answer is
  // worked on from that moment, not from the end of the recording.
  const stops = getHeader(event, 'x-early-stop')
  const early = stops !== undefined
  const res = event.node.res
  // When the speaker was done: the silence was long enough, or else the recording was over.
  let quietAt = 0
  let overAt = 0
  // The "102" tells a robot with tones more: that it was a voice it heard. When nobody spoke it gets
  // none, and the (empty) answer that follows at once ends its recording.
  let told = false
  const heardYou = () => {
    if (told || !early || res.headersSent || res.writableEnded) return
    told = true
    res.writeProcessing()
  }
  const hearing = hearLive(event.node.req, {
    sampleRate: recordRate,
    hotwords,
    robotId: robot.id,
    startWithin: waitFor(robot.id, asked),
    onEnd: () => {
      quietAt = Date.now()
      if (tones === undefined || hearing.spoke() !== false) heardYou()
    },
  })
  void hearing.done.then(() => {
    overAt = Date.now()
    // (Its recording was ended by hand.)
    if (tones !== undefined && hearing.spoke()) heardYou()
  })
  const text = (await hearing.text).trim()
  if (tones !== undefined && text) heardYou()
  const heardAt = quietAt || overAt
  touchRobot(robot.id, { mode: 'thinking' }, undefined, true)
  const reply = await replyToRobot(robot.id, text, playRate, started, { asked, hearing: { how, whisper: sttModel, pauseMs: quietAt ? pauseSeconds * 1000 : undefined, hearMs: heardAt ? Date.now() - heardAt : undefined }, letGo: tones === '1' && hearing.spoke() === false })
  // The answer goes out once the robot has finished sending: it does not read before that. A robot
  // from 0.17 on ("2") ends its recording at the first sign of an answer, so should the "102" have
  // been lost on the way (something in between that doesn't pass it on), the answer itself is that sign.
  if (stops === '2') await Promise.race([hearing.done, new Promise((resolve) => setTimeout(resolve, 1500))])
  else await hearing.done
  // A nod of the eyes with a yes, a shake with a no (firmware that doesn't know this leaves it out).
  return { ...reply, eyes: eyesFor(reply.say) }
})
