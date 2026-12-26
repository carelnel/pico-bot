import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { notifyKey, passwordSet, sameText, setPassword, signedIn } from '../utils/auth'
import { dataDir } from '../utils/db'
import { guestFrom, guestMay } from '../utils/guests'
import { insideKey } from '../utils/phone'

const resetFile = () => join(dataDir(), 'reset-password')

// With a portal password set, the portal's own API asks for it. Robots (/api/device), the health
// check and the sign-in itself are left alone.
export default defineEventHandler((event) => {
  const path = event.path.split('?')[0] ?? ''
  if (path.startsWith('/api/') && existsSync(resetFile())) {
    // `pico-bot password-reset` on the server leaves this file: the way back in after a forgotten password.
    setPassword('')
    rmSync(resetFile(), { force: true })
  }
  if (!path.startsWith('/api/') || !passwordSet()) return
  if (path.startsWith('/api/device/') || path === '/api/health' || path === '/api/auth' || path.startsWith('/api/auth/')) return
  // A button on a phone's notification brings a ticket of its own, and what it does is this server calling itself.
  if (path.startsWith('/api/phone/do/') || sameText(getHeader(event, 'x-pico-inside') ?? '', insideKey)) return
  if (signedIn(event)) return
  // Somebody with a guest link: the Remote page, and nothing more.
  const guest = guestFrom(event)
  if (guest) {
    if (!guestMay(guest, event.method.toUpperCase(), path)) throw createError({ statusCode: 403, statusMessage: 'A guest link does not open that.' })
    event.context.guest = guest
    return
  }
  // Other systems and calendar apps can't sign in: they send the key from the System page instead.
  if (path === '/api/notify' || path === '/api/presence' || path === '/api/calendar/feed.ics') {
    const key = (getQuery(event).key as string | undefined) ?? getHeader(event, 'x-pico-key') ?? (getHeader(event, 'authorization') ?? '').replace(/^Bearer /i, '')
    if (key && sameText(key, notifyKey())) return
  }
  throw createError({ statusCode: 401, statusMessage: 'Sign in to the portal first.' })
})
