import { signOut } from '../../utils/auth'

export default defineEventHandler((event) => {
  signOut(event)
  return { ok: true }
})
