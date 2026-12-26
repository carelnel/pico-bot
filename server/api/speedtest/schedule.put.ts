import { z } from 'zod'
import { speedSchedules } from '../../../shared/speedtest'
import { setSpeedSchedule, speedLog } from '../../utils/speedlog'
import { speedAgreed } from '../../utils/speedtest'

// How many times a day the line is tested without anybody asking.
export default defineEventHandler(async (event) => {
  const body = z.object({ perDay: z.number().refine((n) => (speedSchedules as readonly number[]).includes(n)) }).safeParse(await readBody(event))
  if (!body.success) throw createError({ statusCode: 400, statusMessage: 'At most four times a day.' })
  if (body.data.perDay && !speedAgreed()) throw createError({ statusCode: 409, statusMessage: 'Speed tests are not switched on yet.' })
  setSpeedSchedule(body.data.perDay)
  return speedLog(30)
})
