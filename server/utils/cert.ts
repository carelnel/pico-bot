// Makes the certificate for the robots' door: one key pair and one self-signed certificate, made
// here the first time the server starts and kept in the data folder. Nothing is bought, renewed or
// looked up: each robot is handed this exact certificate by its own server at home and from then on
// accepts no other. Written out by hand (a certificate is a small nested list of fields) so the
// server needs neither the openssl program nor another package.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DOOR_NAME, DOOR_PORT } from '../../shared/protocol'
import { dataDir } from './db'

export const doorPort = () => Number(process.env.DOOR_PORT) || DOOR_PORT

const size = (n: number) => (n < 0x80 ? Buffer.from([n]) : n < 0x100 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 0xff]))
const tlv = (tag: number, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from([tag]), size(body.length), body])
}
const seq = (...parts: Buffer[]) => tlv(0x30, ...parts)
const oid = (dotted: string) => {
  const [a = 0, b = 0, ...rest] = dotted.split('.').map(Number)
  const bytes = [a * 40 + b]
  for (let n of rest) {
    const chunk = [n & 0x7f]
    while ((n = Math.floor(n / 128)) > 0) chunk.unshift((n & 0x7f) | 0x80)
    bytes.push(...chunk)
  }
  return tlv(0x06, Buffer.from(bytes))
}
const int = (b: Buffer) => tlv(0x02, b[0]! & 0x80 ? Buffer.concat([Buffer.from([0]), b]) : b)
const utcTime = (d: Date) => tlv(0x17, Buffer.from(`${d.toISOString().replace(/[-:T]/g, '').slice(2, 14)}Z`))
const yes = tlv(0x01, Buffer.from([0xff]))

/** A self-signed certificate (DER) for `name`, valid from 2000 to the end of 2049. */
export function selfSigned(name: string, privateKeyPem: string): Buffer {
  const key = createPrivateKey(privateKeyPem)
  const who = seq(tlv(0x31, seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(name)))))
  const ecdsaSha256 = seq(oid('1.2.840.10045.4.3.2'))
  const extension = (id: string, critical: boolean, value: Buffer) => seq(oid(id), ...(critical ? [yes] : []), tlv(0x04, value))
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))), // version 3
    int(Buffer.concat([Buffer.from([0x01]), randomBytes(8)])),
    ecdsaSha256,
    who,
    // From 2000: a robot that has just been switched on, with no way to set its clock yet, still
    // accepts it. (What is checked is that it is this very certificate, not when it was made.)
    seq(utcTime(new Date(Date.UTC(2000, 0, 1))), utcTime(new Date(Date.UTC(2049, 11, 31, 23, 59, 59)))),
    who,
    createPublicKey(key).export({ type: 'spki', format: 'der' }),
    tlv(0xa3, seq(
      extension('2.5.29.19', true, seq(yes)), // it may vouch for itself
      extension('2.5.29.15', true, tlv(0x03, Buffer.from([0x02, 0x84]))), // signing, and signing certificates
      extension('2.5.29.17', false, seq(tlv(0x82, Buffer.from(name)))), // the name robots ask for
    )),
  )
  return seq(tbs, ecdsaSha256, tlv(0x03, Buffer.from([0]), sign('sha256', tbs, key)))
}

const pem = (der: Buffer) => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`

export interface DoorIdentity {
  key: string
  cert: string
  /** The certificate as robots get it: DER, base64. */
  der: string
  fingerprint: string
}

let identity: (DoorIdentity & { dir: string }) | undefined

/** The door's key and certificate: read from the data folder, or made now. */
export function doorIdentity(): DoorIdentity {
  if (identity?.dir === dataDir()) return identity
  const keyFile = join(dataDir(), 'door-key.pem')
  const certFile = join(dataDir(), 'door-cert.pem')
  let key = existsSync(keyFile) ? readFileSync(keyFile, 'utf8') : ''
  let cert = existsSync(certFile) ? readFileSync(certFile, 'utf8') : ''
  let good: boolean
  try {
    good = Boolean(key && cert) && new X509Certificate(cert).checkPrivateKey(createPrivateKey(key))
  } catch {
    good = false
  }
  if (!good) {
    mkdirSync(dataDir(), { recursive: true })
    key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    cert = pem(selfSigned(DOOR_NAME, key))
    writeFileSync(keyFile, key, { mode: 0o600 })
    chmodSync(keyFile, 0o600)
    writeFileSync(certFile, cert)
  }
  const raw = new X509Certificate(cert).raw
  identity = { dir: dataDir(), key, cert, der: raw.toString('base64'), fingerprint: createHash('sha256').update(raw).digest('hex') }
  return identity
}
