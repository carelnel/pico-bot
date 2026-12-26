import { MICROPYTHON, micropythonImage } from '../../utils/micropython'

// MicroPython for the ESP32-S3 boards, for flashing from the browser.
export default defineEventHandler(async (event) => {
  let image: Buffer
  try {
    image = await micropythonImage()
  } catch (error) {
    console.warn(`[micropython] ${(error as Error).message}`)
    throw createError({ statusCode: 502, statusMessage: 'This server could not fetch MicroPython from micropython.org. Is it connected to the internet? You can also download the file yourself and choose it here.' })
  }
  setHeader(event, 'content-type', 'application/octet-stream')
  setHeader(event, 'content-disposition', `attachment; filename="${MICROPYTHON.file}"`)
  return image
})
