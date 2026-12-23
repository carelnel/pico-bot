import { freshData, secretOf, statusOf } from './setup'
import { existsSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { FIRMWARE_VERSION } from '../../server/utils/firmware'
import { announce, getRobot, pair, touchRobot } from '../../server/utils/robots'
import { compareVersions, requestServerUpdate, serverUpdateStatus, startUpdate, updateState } from '../../server/utils/updates'

beforeEach(() => void freshData())

function robot(firmware: string, online = true) {
  pair('pb-one', announce({ id: 'pb-one', secret: secretOf(1), firmware }, undefined).code!)
  if (online) touchRobot('pb-one', { mode: 'idle', firmware }, undefined)
  else return { ...getRobot('pb-one'), online: false }
  return getRobot('pb-one')
}

describe('version numbers', () => {
  it('are compared as numbers, not as text', () => {
    expect(compareVersions('0.10.0', '0.9.2')).toBe(1)
    expect(compareVersions('0.9.2', '0.10.0')).toBe(-1)
    expect(compareVersions('v1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.0', '1.0.0')).toBe(0)
    expect(compareVersions('1.2.3-beta', '1.2.3')).toBe(0)
    expect(compareVersions('nonsense', '0.0.1')).toBe(-1)
  })

  it('decide how a robot can be brought up to date', () => {
    expect(updateState({ firmware: FIRMWARE_VERSION, online: true })).toBe('current')
    expect(updateState({ firmware: '99.0.0', online: true })).toBe('current')
    expect(updateState({ firmware: '0.8.0', online: true })).toBe('wifi')
    expect(updateState({ firmware: '0.5.2', online: true })).toBe('cable')
    expect(updateState({ firmware: null, online: true })).toBe('cable')
    expect(updateState({ firmware: 'sim', online: true })).toBe('sim')
  })
})

describe('updating a robot over Wi-Fi', () => {
  it('sends the file list once, and not again while that update is under way', () => {
    const r = robot('0.9.0')
    const command = startUpdate(r)
    expect(command.payload).toMatchObject({ type: 'update', version: FIRMWARE_VERSION })
    expect((command.payload as { files: string[] }).files).not.toContain('config.py')
    expect(statusOf(() => startUpdate(r))).toBe(409)
  })

  it('is refused for a robot that is off, too old, or not paired', () => {
    expect(statusOf(() => startUpdate(robot('0.9.0', false)))).toBe(409)
    freshData()
    expect(statusOf(() => startUpdate(robot('0.5.2')))).toBe(409)
    freshData()
    announce({ id: 'pb-two', secret: secretOf(2), firmware: '0.9.0' }, undefined)
    expect(statusOf(() => startUpdate(getRobot('pb-two')))).toBe(400)
  })
})

describe('updating this server from the portal', () => {
  it('is only offered where the installer set up the helper', () => {
    delete process.env.PICO_BOT_SELF_UPDATE
    expect(statusOf(() => requestServerUpdate())).toBe(409)
    expect(existsSync(join(process.env.DATA_DIR!, 'update-requested'))).toBe(false)
  })

  it('takes a request back when the helper never picks it up, and says what to do instead', () => {
    process.env.PICO_BOT_SELF_UPDATE = '1'
    try {
      requestServerUpdate()
      const note = join(process.env.DATA_DIR!, 'update-requested')
      expect(serverUpdateStatus().asked).toBe(true)
      // Twenty minutes later it is still lying there.
      const old = new Date(Date.now() - 20 * 60_000)
      utimesSync(note, old, old)
      const status = serverUpdateStatus()
      expect(status.asked).toBe(false)
      expect(existsSync(note)).toBe(false)
      expect(status.log).toContain('pico-bot update')
    } finally {
      delete process.env.PICO_BOT_SELF_UPDATE
    }
  })
})
