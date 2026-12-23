// Runs before everything else under /api: turns away requests that another website is making
// through somebody's browser, and bodies far bigger than anything the portal or a robot sends.
//
// The portal has no password by default (it is a home-network tool), so the browser is the weak
// spot: any web page you visit can ask your browser to send a request to an address on your
// network. Browsers say where such a request comes from; one that comes from another site is refused.

const MB = 1024 * 1024
/** The few places that take more than a little JSON, and how much. */
const bigBodies: [RegExp, number][] = [
  [/^\/api\/backup$/, 64 * MB],
  [/^\/api\/device\/converse$/, 16 * MB],
  [/^\/api\/speech\/listen$/, 32 * MB],
  [/^\/api\/wake\/test$/, 32 * MB],
  [/^\/api\/wake\/models\/custom$/, 24 * MB],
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

export default defineEventHandler((event) => {
  const path = (event.path.split('?')[0] ?? '').replace(/\/+$/, '')
  if (!path.startsWith('/api/')) return
  setHeader(event, 'x-content-type-options', 'nosniff')
  const method = event.method.toUpperCase()
  const changes = !['GET', 'HEAD', 'OPTIONS'].includes(method)

  // Robots are not browsers and prove who they are with their own secret.
  if (!path.startsWith('/api/device/')) {
    const site = (getHeader(event, 'sec-fetch-site') ?? '').toLowerCase()
    const origin = getHeader(event, 'origin')
    // /api/notify also works as a plain link (GET), so that one is checked as well.
    if (changes || path === '/api/notify') {
      const here = [getHeader(event, 'host'), getHeader(event, 'x-forwarded-host')].map(hostOf).filter(Boolean)
      const foreign = origin !== undefined && (origin === 'null' || !here.includes(hostOf(origin)))
      // Scripts, Home Assistant and curl send neither header and are let through.
      if (foreign || (origin === undefined && site === 'cross-site')) {
        throw createError({ statusCode: 403, statusMessage: 'That request came from another website, so it was refused.' })
      }
    }
  }

  if (changes) {
    const limit = bigBodies.find(([re]) => re.test(path))?.[1] ?? DEFAULT_BODY
    if (limit !== Infinity) {
      const length = getHeader(event, 'content-length')
      // A body of unknown length could be endless: everything that talks to this server says how long.
      if (length === undefined && getHeader(event, 'transfer-encoding')) throw createError({ statusCode: 411, statusMessage: 'Say how long the request is (Content-Length).' })
      if (Number(length) > limit) throw createError({ statusCode: 413, statusMessage: 'That is too big to send here.' })
    }
  }
})
