import { Readable } from 'node:stream'
import { authenticateRobot } from '../../utils/robots'
import { speedLines } from '../../utils/speedtest'

// The running speed test, a line at a time, for the dial on the robot's face. It stays open until
// the test is over.
export default defineEventHandler((event) => {
  authenticateRobot(event)
  setHeader(event, 'content-type', 'text/plain')
  setHeader(event, 'connection', 'close')
  setHeader(event, 'cache-control', 'no-store')
  setHeader(event, 'x-accel-buffering', 'no')
  return sendStream(event, Readable.from(speedLines()))
})
