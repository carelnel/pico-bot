import { speechJson } from '../../../../utils/speech'

// Uploads a trained wake word model (.onnx). The file name comes in ?name=, the bytes as the body.
export default defineEventHandler(async (event) => {
  const name = String(getQuery(event).name ?? '')
  if (!/^[\w.-]{1,80}\.onnx$/i.test(name)) throw createError({ statusCode: 400, statusMessage: 'Upload the .onnx file of the wake word model.' })
  const data = await readRawBody(event, false)
  if (!data?.length) throw createError({ statusCode: 400, statusMessage: 'The file arrived empty.' })
  return speechJson(`/wake/models/custom/${encodeURIComponent(name)}`, { method: 'PUT', body: new Uint8Array(data), headers: { 'content-type': 'application/octet-stream' } })
})
