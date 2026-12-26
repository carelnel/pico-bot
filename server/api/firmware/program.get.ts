import { FIRMWARE_VERSION, programBundle, zipBundle } from '../../utils/firmware'

// The program files only (no config.py): for bringing a robot that is already set up to the newest
// version by cable, when it is too old to fetch them itself. A zip to download, or with
// ?format=files as text, for the pages that put them on the board through the browser.
export default defineEventHandler(async (event) => {
  if (getQuery(event).format === 'files') return { version: FIRMWARE_VERSION, files: await programBundle() }
  setHeader(event, 'content-type', 'application/zip')
  setHeader(event, 'content-disposition', `attachment; filename="pico-bot-program-${FIRMWARE_VERSION}.zip"`)
  return zipBundle(await programBundle(), `pico-bot-program-${FIRMWARE_VERSION}`)
})
