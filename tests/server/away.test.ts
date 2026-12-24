import { freshData } from './setup'
import { createHash, generateKeyPairSync, X509Certificate } from 'node:crypto'
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { awayAddress, awaySettings, defaultSettings } from '../../shared/settings'
import { doorIdentity, selfSigned } from '../../server/utils/cert'
import { publicRoots as roots, rootsPy } from '../../server/utils/roots'
import { robotLink } from '../../server/utils/settings'

describe('an away address', () => {
  it('is an https name and nothing more', () => {
    expect(awayAddress('robot.tail1234.ts.net')).toBe('https://robot.tail1234.ts.net')
    expect(awayAddress(' https://Robot.Tail1234.ts.net/ ')).toBe('https://robot.tail1234.ts.net')
    expect(awayAddress('https://robot.tail1234.ts.net:8443')).toBe('https://robot.tail1234.ts.net:8443')
    for (const no of ['', 'http://robot.tail1234.ts.net', 'https://192.168.1.20', 'https://[fe80::1]', 'https://localhost', 'https://me:pw@robot.ts.net', 'https://robot.ts.net/portal', 'https://robot.ts.net?x=1', 'https://robot.ts.net#x', 'ftp://robot.ts.net', 'https://']) {
      expect([no, awayAddress(no)]).toEqual([no, null])
    }
  })

  it('comes switched off, with encryption at home off and the wake word allowed', () => {
    expect(defaultSettings.away).toEqual({ enabled: false, url: '', homeTls: false, wake: true })
    expect(awaySettings.safeParse({ ...defaultSettings.away, url: 'http://plain.example.com' }).success).toBe(false)
    expect(awaySettings.safeParse({ ...defaultSettings.away, url: '' }).success).toBe(true)
  })

  it('reaches a robot only once it is switched on', () => {
    freshData()
    expect(robotLink({ enabled: false, url: 'https://robot.ts.net', homeTls: false, wake: true })).toMatchObject({ away: '', tls: false, cert: '', ca: '' })
    const on = robotLink({ enabled: true, url: 'robot.ts.net', homeTls: true, wake: false })
    expect(on).toMatchObject({ away: 'https://robot.ts.net', tls: true, wake: false, ca: '' })
    expect(on.cert).toBe(doorIdentity().der)
  })
})

describe('the door\'s certificate', () => {
  it('is a real one: signed by its own key, for the name robots ask for, good for decades', () => {
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const cert = new X509Certificate(selfSigned('pico-bot', privateKey.export({ type: 'pkcs8', format: 'pem' }) as string))
    expect(cert.verify(publicKey)).toBe(true)
    expect(cert.checkIssued(cert)).toBe(true)
    expect(cert.ca).toBe(true)
    expect(cert.checkHost('pico-bot')).toBe('pico-bot')
    expect(cert.checkHost('portal.example.com')).toBeUndefined()
    // A robot with no clock yet thinks it is the year 2000 (or 1970 plus thirty on some boards).
    expect(new Date(cert.validFrom).getUTCFullYear()).toBe(2000)
    expect(new Date(cert.validTo).getUTCFullYear()).toBe(2049)
  })

  it('is made once and kept, with a key only the server can read', () => {
    const dir = freshData()
    const first = doorIdentity()
    expect(doorIdentity().fingerprint).toBe(first.fingerprint)
    expect(new X509Certificate(first.cert).checkPrivateKey(generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey)).toBe(false)
    if (process.platform !== 'win32') expect(statSync(join(dir, 'door-key.pem')).mode & 0o077).toBe(0)
  })
})

describe('the authorities a robot trusts away from home', () => {
  // Let's Encrypt's two roots, by the fingerprints it publishes at letsencrypt.org/certificates.
  const published = {
    'ISRG Root X1': '96bcec06264976f37460779acf28c5a7cfe8a3c0aae11a8ffcee05c0bddf08c6',
    'ISRG Root X2': '69729b8e15a86efc177a57afb7171dfc64add28c2fca8cf1507e34453ccb1470',
  }
  it('are exactly Let\'s Encrypt\'s roots', () => {
    expect(roots.map((r) => r.name).sort()).toEqual(Object.keys(published))
    for (const r of roots) {
      const der = Buffer.from(r.der, 'base64')
      expect(createHash('sha256').update(der).digest('hex')).toBe(published[r.name as keyof typeof published])
      const cert = new X509Certificate(der)
      expect(cert.ca).toBe(true)
      expect(new Date(cert.validTo).getUTCFullYear()).toBeGreaterThanOrEqual(2035)
    }
  })
  it('go to the robot as a small file of its own', () => {
    const py = rootsPy()
    for (const r of roots) expect(py).toContain(`# ${r.name}\n    b'\\x30\\x82`)
    expect(py.length).toBeLessThan(9000)
  })
})
