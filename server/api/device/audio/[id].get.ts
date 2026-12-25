import { Readable } from 'node:stream'
import { authenticateRobot, robotSpeaks } from '../../../utils/robots'
import { liveClipChunks, takeClip, takeLiveClip, wholeLiveClip } from '../../../utils/speech'

// A reply's voice, as raw 16-bit mono samples the robot can pour straight into its speaker.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  // 16-bit mono: two bytes a sample.
  const lasts = (bytes: number, rate: number) => robotSpeaks(robot.id, (bytes / 2 / (rate || 16000)) * 1000)
  const counted = async function* (chunks: AsyncIterable<Uint8Array>, rate: number) {
    for await (const chunk of chunks) {
      lasts(chunk.length, rate)
      yield chunk
    }
  }
  const id = getRouterParam(event, 'id') ?? ''
  const clip = takeClip(id)
  setHeader(event, 'content-type', 'application/octet-stream')
  if (clip) {
    setHeader(event, 'content-length', clip.pcm.length)
    setHeader(event, 'x-sample-rate', clip.sampleRate)
    lasts(clip.pcm.length, clip.sampleRate)
    return clip.pcm
  }
  // A reply that is still being made, sentence by sentence.
  const live = takeLiveClip(id)
  if (!live) throw createError({ statusCode: 404, statusMessage: 'That sound has expired.' })
  setHeader(event, 'x-sample-rate', live.sampleRate)
  // Robots ask the simple way (HTTP/1.0) and play until the connection closes, so the sound can be
  // sent while it is made. They want a length up front, so they are given one that is never reached.
  if (!live.done && getHeader(event, 'x-stream')) {
    // Firmware 0.12 says it plays until the connection closes. No length at all then, so this also
    // survives a tunnel in between (which would cut off an answer that ends before its stated length).
    setHeader(event, 'connection', 'close')
    setHeader(event, 'x-streaming', '1')
    return sendStream(event, Readable.from(counted(liveClipChunks(live), live.sampleRate)))
  }
  if (!live.done && event.node.req.httpVersion === '1.0') {
    setHeader(event, 'content-length', 64 * 1024 * 1024)
    setHeader(event, 'connection', 'close')
    setHeader(event, 'x-streaming', '1')
    return sendStream(event, Readable.from(counted(liveClipChunks(live), live.sampleRate)))
  }
  const pcm = await wholeLiveClip(live)
  setHeader(event, 'content-length', pcm.length)
  lasts(pcm.length, live.sampleRate)
  return pcm
})
