// Runs before everything else under /api: turns away requests that another website is making
// through somebody's browser, and bodies far bigger than anything the portal or a robot sends.
//
// The portal has no password by default (it is a home-network tool), so the browser is the weak
// spot: any web page you visit can ask your browser to send a request to an address on your
// network. Browsers say where such a request comes from; one that comes from another site is refused.

import type { H3Event } from 'h3'
import { fromFunnel, viaDoor } from '../utils/door'

const MB = 1024 * 1024
/** The few places that take more than a little JSON, and how much. */
const bigBodies: [RegExp, number][] = [
  [/^\/api\/backup(\/(look|restore))?$/, 64 * MB],
  [/^\/api\/device\/converse$/, 16 * MB],
  [/^\/api\/speech\/listen$/, 32 * MB],
  [/^\/api\/wake\/test$/, 32 * MB],
  [/^\/api\/wake\/models\/custom$/, 24 * MB],
  // One song at a time, written to disk as it arrives.
  [/^\/api\/music\/files$/, 300 * MB],
  // Streamed straight through to the speech service, which stops at 400 MB itself.
  [/^\/api\/speech\/voices\/custom$/, Infinity],
]
const DEFAULT_BODY = 2 * MB

const hostOf = (value: string | undefined): string => {
  if (!value) return ''
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).host.toLowerCase()
  } catch {
    return ''
  }
}

/** Addresses the portal is known to be opened at, besides the one the request itself names. */
const ownHosts = () => [process.env.PUBLIC_URL, ...(process.env.PICO_BOT_ALLOWED_ORIGINS ?? '').split(',')].map((v) => hostOf(v?.trim())).filter(Boolean)

/**
 * Whether a browser is sending this on behalf of some other website. Scripts, Home Assistant and
 * curl send none of these headers and are let through: they are not what this guards against.
 */
function fromAnotherSite(event: H3Event): boolean {
  // Over https (and on localhost) browsers say it outright, and a page can't fake this header.
  // It is also right behind a reverse proxy that changes the Host header on the way.
  const site = (getHeader(event, 'sec-fetch-site') ?? '').toLowerCase()
  if (site) return site !== 'same-origin' && site !== 'none'
  // Over plain http on the home network they don't, so compare where it came from with where it went.
  const here = [getHeader(event, 'host'), getHeader(event, 'x-forwarded-host')].map(hostOf).filter(Boolean).concat(ownHosts())
  const origin = getHeader(event, 'origin')
  if (origin !== undefined) return origin === 'null' || !here.includes(hostOf(origin))
  // A picture or link on another page (the only way to reach /api/notify without an Origin).
  const referer = getHeader(event, 'referer')
  return Boolean(referer) && !here.includes(hostOf(referer))
}

export default defineEventHandler((event) => {
  // The portal's port is never for the internet: what Tailscale Funnel lets in belongs at the
  // robots' door. (The door plugin already turns these away; this is the second lock.)
  if (!viaDoor(event) && fromFunnel(event.node.req)) throw createError({ statusCode: 403, statusMessage: 'The portal is not open to the internet.' })
  const path = (event.path.split('?')[0] ?? '').replace(/\/+$/, '')
  if (!path.startsWith('/api/')) return
  setHeader(event, 'x-content-type-options', 'nosniff')
  const method = event.method.toUpperCase()
  const changes = !['GET', 'HEAD', 'OPTIONS'].includes(method)

  // Robots are not browsers and prove who they are with their own secret.
  // /api/notify also works as a plain link (GET), so that one is checked as well.
  if (!path.startsWith('/api/device/') && (changes || path === '/api/notify') && fromAnotherSite(event)) {
    throw createError({ statusCode: 403, statusMessage: 'That request came from another website, so it was refused.' })
  }

  if (changes) {
    const limit = bigBodies.find(([re]) => re.test(path))?.[1] ?? DEFAULT_BODY
    if (limit !== Infinity) {
      const length = getHeader(event, 'content-length')
      // A body of unknown length could be endless: everything that talks to this server says how long.
      // The one exception is a robot's recording, which ends when the speaker does: that route
      // counts what arrives and hangs up past the longest a recording can be (hearLive).
      if (length === undefined && getHeader(event, 'transfer-encoding') && path !== '/api/device/converse') throw createError({ statusCode: 411, statusMessage: 'Say how long the request is (Content-Length).' })
      if (Number(length) > limit) throw createError({ statusCode: 413, statusMessage: 'That is too big to send here.' })
    }
  }
})
