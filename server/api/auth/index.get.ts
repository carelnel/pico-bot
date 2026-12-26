import { notifyKey, passwordSet, signedIn } from '../../utils/auth'
import { guestFrom } from '../../utils/guests'

export default defineEventHandler((event) => {
  const set = passwordSet()
  const inside = signedIn(event)
  const guest = inside ? null : guestFrom(event)
  return { passwordSet: set, signedIn: inside, notifyKey: set && inside ? notifyKey() : null, guest: guest && { name: guest.name, until: guest.until, day: guest.day } }
})
