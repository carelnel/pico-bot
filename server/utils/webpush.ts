// Web Push by hand: the notification is encrypted for one browser (RFC 8291) and signed with this
// server's own key (VAPID, RFC 8292), then handed to the push service of that browser's maker.
// That service passes it on without being able to read it.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

export interface PushTarget {
  endpoint: string
  keys: { p256dh: string; auth: string }
}
export interface PushKeys {
  /** Both base64url: the public point (65 bytes) and the private number (32 bytes). */
  publicKey: string
  privateKey: string
}

/** Where browsers have their notifications delivered. Nothing else is ever sent to. */
const services = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/]

export function knownPushService(endpoint: string): boolean {
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && !u.username && services.some((re) => re.test(u.hostname))
  } catch {
    return false
  }
}

export function makePushKeys(): PushKeys {
  const ec = createECDH('prime256v1')
  ec.generateKeys()
  // (The private number can come out shorter than 32 bytes; a key file wants all of them.)
  const d = ec.getPrivateKey()
  return { publicKey: ec.getPublicKey('base64url'), privateKey: Buffer.concat([Buffer.alloc(32 - d.length), d]).toString('base64url') }
}

const derive = (salt: Buffer, secret: Buffer, info: Buffer | string, length: number) => Buffer.from(hkdfSync('sha256', secret, salt, info, length))

/** The body of the request. `fixed` is for the test, which checks it against the example in the RFC. */
export function encryptPush(text: string, to: PushTarget['keys'], fixed?: { salt: Buffer; privateKey: Buffer }): Buffer {
  const theirs = Buffer.from(to.p256dh, 'base64url')
  const ec = createECDH('prime256v1')
  if (fixed) ec.setPrivateKey(fixed.privateKey)
  else ec.generateKeys()
  const ours = ec.getPublicKey()
  const salt = fixed?.salt ?? randomBytes(16)
  const secret = derive(Buffer.from(to.auth, 'base64url'), ec.computeSecret(theirs), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32)
  const cipher = createCipheriv('aes-128-gcm', derive(salt, secret, 'Content-Encoding: aes128gcm\0', 16), derive(salt, secret, 'Content-Encoding: nonce\0', 12))
  const size = Buffer.alloc(4)
  size.writeUInt32BE(4096)
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])
}

/** Proof that this comes from the server the browser subscribed to. */
export function vapidHeader(endpoint: string, keys: PushKeys, now = Date.now()): string {
  const point = Buffer.from(keys.publicKey, 'base64url')
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
  // The contact the push services ask for is the project itself, never the person who runs this server.
  const text = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'https://github.com/carelnel/pico-bot' })}`
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: keys.privateKey, x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') } })
  return `vapid t=${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${keys.publicKey}`
}

/** Hands one notification over. "gone" means the browser no longer wants them. */
export async function sendPush(to: PushTarget, message: unknown, keys: PushKeys, urgent = true): Promise<'ok' | 'gone' | string> {
  if (!knownPushService(to.endpoint)) return 'an unknown push service'
  try {
    const r = await fetch(to.endpoint, {
      method: 'POST',
      headers: { authorization: vapidHeader(to.endpoint, keys), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(4 * 3600), urgency: urgent ? 'high' : 'normal' },
      body: new Uint8Array(encryptPush(JSON.stringify(message), to.keys)),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (r.status === 404 || r.status === 410) return 'gone'
    return r.ok ? 'ok' : `the push service answered ${r.status}`
  } catch {
    return 'the push service didn\'t answer'
  }
}
