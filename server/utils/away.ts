// Checking an away address from the portal: does it lead to this server's door, will a robot accept
// its certificate, does a connection that stays open get through, and is the portal still private?
import { createHash, randomBytes, X509Certificate } from 'node:crypto'
import { request } from 'node:https'
import type { IncomingMessage } from 'node:http'
import type { TLSSocket } from 'node:tls'
import { awayAddress } from '../../shared/settings'
import { kvGet, kvSet } from './db'
import { WAKE_PATH, WAKE_UPGRADE, doorProof } from './door'
import { publicRoots, rootPem } from './roots'

export interface AwayStep {
  key: 'reach' | 'door' | 'certificate' | 'stream' | 'private'
  label: string
  /** null: not tried, because an earlier step failed. */
  ok: boolean | null
  detail: string
}
export interface AwayTest {
  url: string
  at: string
  ok: boolean
  steps: AwayStep[]
}

interface Answer {
  status: number
  headers: IncomingMessage['headers']
  body: string
  /** The certificates the other side showed, its own first. */
  chain: X509Certificate[]
  upgraded: boolean
}

function ask(url: string, path: string, options: { ca?: string[]; upgrade?: boolean } = {}): Promise<Answer> {
  return new Promise((done, fail) => {
    const u = new URL(url)
    const req = request({
      host: u.hostname, port: u.port || 443, path, method: 'GET', agent: false, timeout: 12_000,
      headers: options.upgrade ? { connection: 'Upgrade', upgrade: WAKE_UPGRADE } : { connection: 'close' },
      ...(options.ca ? { ca: options.ca } : {}),
    })
    // The certificates the connection was checked with, up to the authority at the top (which
    // comes from this server's own list when the other side didn't send it).
    const chainOf = (socket: TLSSocket) => {
      const chain: X509Certificate[] = []
      let c = socket.getPeerCertificate?.(true)
      while (c?.raw && chain.length < 6) {
        chain.push(new X509Certificate(c.raw))
        if (!c.issuerCertificate || c.issuerCertificate === c) break
        c = c.issuerCertificate
      }
      return chain
    }
    const collect = (res: IncomingMessage, upgraded: boolean, first = '') => {
      let body = first
      const chain = chainOf(res.socket as TLSSocket)
      const end = () => done({ status: res.statusCode ?? 0, headers: res.headers, body, chain, upgraded })
      if (!upgraded) {
        res.on('data', (d) => body.length < 4000 && (body += d))
        res.on('end', end)
        return
      }
      // After an upgrade the connection is ours: one line is expected, then it closes.
      const socket = res.socket
      const finish = () => {
        socket.destroy()
        end()
      }
      if (body.includes('\n')) return finish()
      socket.on('data', (d) => {
        body += d
        if (body.includes('\n') || body.length > 4000) finish()
      })
      socket.on('close', end)
      socket.on('error', end)
      setTimeout(finish, 8000).unref()
    }
    req.on('response', (res) => collect(res, false))
    req.on('upgrade', (res, _socket, head) => collect(res, true, head.toString()))
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })))
    req.on('error', fail)
    req.end()
  })
}

function why(error: unknown, host: string): string {
  const code = String((error as { code?: string }).code ?? '')
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `The name ${host} can't be found. Check the spelling; a name that Tailscale has only just made can take a few minutes to appear.`
  if (code === 'ECONNREFUSED') return 'Nothing answers at that address. Is the tunnel running (tailscale funnel status)?'
  if (code === 'ETIMEDOUT' || code === 'ECONNRESET' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'No answer. Is the tunnel running, and does this server have internet access?'
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ALTNAME/.test(code)) return `Its certificate isn't trusted (${code.toLowerCase().replace(/_/g, ' ')}). An away address needs a real certificate, like the one Tailscale Funnel gets by itself.`
  return `It could not be reached: ${(error as Error).message}`
}

const isPortal = (a: Answer) => a.status === 200 && !a.headers['x-pico-door']

/** Tries the address the way a robot would, and a few ways a stranger might. Saved for the page to show. */
export async function testAway(text: string): Promise<AwayTest> {
  const url = awayAddress(text)
  if (!url) throw createError({ statusCode: 400, statusMessage: 'An away address looks like https://name.example.ts.net' })
  const host = new URL(url).hostname
  const steps: AwayStep[] = [
    { key: 'reach', label: 'The address answers', ok: null, detail: '' },
    { key: 'door', label: 'It leads to this server\'s robot door', ok: null, detail: '' },
    { key: 'certificate', label: 'A robot will accept its certificate', ok: null, detail: '' },
    { key: 'stream', label: 'The wake word connection gets through', ok: null, detail: '' },
    { key: 'private', label: 'The portal stays private', ok: null, detail: '' },
  ]
  const step = (key: AwayStep['key']) => steps.find((s) => s.key === key)!
  const finish = (): AwayTest => {
    const test = { url, at: new Date().toISOString(), ok: steps.every((s) => s.ok), steps }
    kvSet('away-test', test)
    return test
  }
  const nonce = randomBytes(16).toString('hex')
  let first: Answer
  try {
    first = await ask(url, `/api/device/door?n=${nonce}`)
    step('reach').ok = true
    step('reach').detail = `${host} answered.`
  } catch (error) {
    step('reach').ok = false
    step('reach').detail = why(error, host)
    return finish()
  }

  let proof: unknown = null
  try {
    proof = (JSON.parse(first.body) as { proof?: unknown }).proof
  } catch { /* not this server's door */ }
  if (proof === doorProof(nonce)) {
    step('door').ok = true
    step('door').detail = 'It is this server at the other end.'
  } else {
    step('door').ok = false
    step('door').detail = first.headers['x-pico-door']
      ? 'A Pico-Bot door answers, but it belongs to another server.'
      : first.status === 403 || /Pico-Bot/.test(first.body)
        ? 'The tunnel points at the portal\'s port. Point it at the robots\' door instead (port 8098, with https+insecure:// in front).'
        : `Something else answers there (HTTP ${first.status}). Point the tunnel at this server's robot door (port 8098).`
    return finish()
  }

  // A robot knows two authorities (Let's Encrypt's). An address signed by another gets its root
  // sent along to the robots, now that this server has checked it against its own, longer list.
  try {
    await ask(url, '/api/device/door', { ca: publicRoots.map((r) => rootPem(r.der)) })
    kvSet('away-ca', null)
    step('certificate').ok = true
    step('certificate').detail = `Signed by Let's Encrypt, which every robot knows. It is valid until ${first.chain[0]?.validToDate.toISOString().slice(0, 10) ?? 'an unknown date'}, and Tailscale renews it by itself.`
  } catch {
    const root = first.chain.at(-1)
    if (root && root.subject === root.issuer && root.raw.length < 2200) {
      kvSet('away-ca', { url, der: root.raw.toString('base64'), name: root.subject.split('\n').pop() ?? '', fingerprint: createHash('sha256').update(root.raw).digest('hex') })
      step('certificate').ok = true
      step('certificate').detail = `Signed by ${(root.subject.split('\n').pop() ?? 'another authority').replace(/^CN=/, '')}, not Let's Encrypt. Robots are told to trust that authority for this address the next time they check in at home.`
    } else {
      step('certificate').ok = false
      step('certificate').detail = 'Its certificate is signed by an authority robots don\'t know, and this server could not work out which. Tailscale Funnel\'s own certificate works.'
    }
  }

  try {
    const up = await ask(url, `${WAKE_PATH}?n=${nonce}`, { upgrade: true })
    let got: unknown = null
    try {
      got = (JSON.parse(up.body.trim().split('\n')[0] ?? '') as { proof?: unknown }).proof
    } catch { /* no line came through */ }
    step('stream').ok = up.upgraded && got === doorProof(nonce)
    step('stream').detail = step('stream').ok ? 'A connection that stays open is passed through.' : `The tunnel answered HTTP ${up.status} instead of passing the connection on. Everything else works; the wake word won't while away (the talk button will).`
  } catch (error) {
    step('stream').ok = false
    step('stream').detail = why(error, host)
  }

  // What a stranger would try. Every one of these must be turned away by the door.
  const open: string[] = []
  for (const path of ['/', '/api/robots', '/api/settings', '/api/health', '/api/device/heartbeat']) {
    try {
      const a = await ask(url, path)
      if (isPortal(a) || (a.status === 200 && path !== '/')) open.push(path)
    } catch { /* closed is fine */ }
  }
  step('private').ok = open.length === 0
  step('private').detail = open.length ? `These can be opened from the internet: ${open.join(', ')}. Stop the tunnel (tailscale funnel reset) and point it at the robots' door, port 8098.` : 'The portal, its settings and everything else answer "not here" from the internet. Only paired robots get further.'
  return finish()
}

export const lastAwayTest = () => kvGet<AwayTest | null>('away-test', null)
