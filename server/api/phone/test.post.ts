import { sendToPhones } from '../../utils/phone'

// A made-up notification, to one phone or to all of them, whatever the settings say.
export default defineEventHandler(async (event) => {
  const { to } = ((await readBody(event)) ?? {}) as { to?: string }
  const results = await sendToPhones({ kind: 'message', key: `test-${Date.now()}`, title: 'Hello from your robot', body: 'This is how a reminder reaches you when you are out.' }, typeof to === 'string' ? to : undefined)
  if (!results.length) throw createError({ statusCode: 409, statusMessage: 'There is no phone to send to yet.' })
  const wrong = results.find((r) => r !== 'ok')
  if (wrong) throw createError({ statusCode: 502, statusMessage: wrong === 'gone' ? 'That browser no longer takes notifications, so it was removed. Switch them on there again.' : `It didn't go through: ${wrong}.` })
  return { ok: true }
})
