import { speechUrl } from '../../../../utils/speech'

// Uploads one of the two files of your own Piper voice: the model (.onnx) or its settings
// (.onnx.json). The file name comes in ?name=, the bytes as the body. A model is 20 to 120 MB, so
// it is passed straight through to the speech service instead of being held in memory.
export default defineEventHandler(async (event) => {
  const name = String(getQuery(event).name ?? '')
  if (!/^[A-Za-z0-9][\w+.-]{0,79}\.onnx(\.json)?$/.test(name)) {
    throw createError({ statusCode: 400, statusMessage: 'A Piper voice is two files: one ending in .onnx and one ending in .onnx.json.' })
  }
  const stream = getRequestWebStream(event)
  if (!stream) throw createError({ statusCode: 400, statusMessage: 'The file arrived empty.' })
  let response: Response
  try {
    response = await fetch(`${speechUrl()}/tts/voices/custom/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: stream,
      headers: { 'content-type': 'application/octet-stream' },
      // Node needs this to send a body that is still arriving.
      duplex: 'half',
      signal: AbortSignal.timeout(15 * 60_000),
    } as RequestInit)
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'The speech service isn\'t answering. On the server, check it with: systemctl status pico-bot-speech' })
  }
  const body = (await response.json().catch(() => ({}))) as { detail?: string }
  if (!response.ok) throw createError({ statusCode: 400, statusMessage: typeof body.detail === 'string' ? body.detail : 'The speech service couldn\'t take that file.' })
  return body
})
