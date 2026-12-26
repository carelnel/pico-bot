import { conversations, getRobot } from '../../../utils/robots'

/** A whole number above zero from the address, or nothing. */
const whole = (value: unknown, most = Number.MAX_SAFE_INTEGER) => (typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Math.min(Number(value), most) : undefined)

export default defineEventHandler((event) => {
  const id = getRouterParam(event, 'id')!
  getRobot(id)
  const { find, limit, before } = getQuery(event)
  return conversations(id, whole(limit, 200) ?? 50, typeof find === 'string' ? find.trim().slice(0, 80) : '', whole(before))
})
