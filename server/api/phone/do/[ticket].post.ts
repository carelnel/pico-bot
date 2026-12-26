import { insideKey, useTicket } from '../../../utils/phone'

// A button on a notification was tapped. The ticket says what for, and works once.
export default defineEventHandler(async (event) => {
  const url = useTicket(getRouterParam(event, 'ticket') ?? '')
  if (!url) throw createError({ statusCode: 410, statusMessage: 'That button has been used already, or is more than a day old.' })
  await $fetch(url, { method: 'POST', headers: { 'x-pico-inside': insideKey } })
  return { ok: true }
})
