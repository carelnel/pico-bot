import { notifyKey, passwordSet, signedIn } from '../../utils/auth'

export default defineEventHandler((event) => {
  const set = passwordSet()
  const inside = signedIn(event)
  return { passwordSet: set, signedIn: inside, notifyKey: set && inside ? notifyKey() : null }
})
