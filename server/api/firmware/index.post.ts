import { firmwareRequest } from '../../../shared/boards'
import { firmwareBundle, zipBundle } from '../../utils/firmware'

// The firmware for one robot: as a zip to download, or as files to show on the page.
export default defineEventHandler(async (event) => {
  const body = (await readBody(event)) as Record<string, unknown>
  const parsed = firmwareRequest.safeParse(body)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    throw createError({ statusCode: 400, statusMessage: `${issue?.path.join('.')}: ${issue?.message}` })
  }
  const files = await firmwareBundle(parsed.data)
  if (body.format === 'files') return files
  const slug = parsed.data.robotName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'robot'
  setHeader(event, 'content-type', 'application/zip')
  setHeader(event, 'content-disposition', `attachment; filename="pico-bot-${slug}.zip"`)
  return zipBundle(files, `pico-bot-${slug}`)
})
