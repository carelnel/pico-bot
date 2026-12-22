import { FIRMWARE_VERSION, programBundle, zipBundle } from '../../utils/firmware'

// The program files only (no config.py): for bringing a robot that is already set up to the newest
// version by cable, when it is too old to fetch them itself.
export default defineEventHandler(async (event) => {
  setHeader(event, 'content-type', 'application/zip')
  setHeader(event, 'content-disposition', `attachment; filename="pico-bot-program-${FIRMWARE_VERSION}.zip"`)
  return zipBundle(await programBundle(), `pico-bot-program-${FIRMWARE_VERSION}`)
})
