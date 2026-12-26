import { hideSecrets, listReports, robotFiles, samples, serverInfo } from '../../utils/diagnostics'
import { FIRMWARE_VERSION } from '../../utils/firmware'
import { commandHistory, listRobots } from '../../utils/robots'
import { publicSettings } from '../../utils/settings'
import { speechStatus } from '../../utils/speech'
import { charts } from '../../utils/stats'

// Everything somebody helping you would ask for, in one file. Keys, passwords and what was said to
// the robot are left out.
export default defineEventHandler(async (event) => {
  const speech = await speechStatus().catch((error) => ({ ok: false, detail: String(error) }))
  const settings = publicSettings() as unknown as Record<string, Record<string, unknown>>
  // Nothing personal: no calendar addresses, notes to self, places or the webhook address.
  for (const [section, keys] of Object.entries({ calendar: ['feeds'], weather: ['place', 'latitude', 'longitude'], hooks: ['url'], ai: ['ownerName', 'persona'], own: ['commands'], day: ['birthdays'], voice: ['words'] })) {
    for (const key of keys) if (settings[section] && key in settings[section]) settings[section][key] = '(left out)'
  }
  for (const own of Object.values(settings.robots ?? {}) as Record<string, Record<string, unknown>>[]) if (own.ai?.persona) own.ai.persona = '(left out)'
  setHeader(event, 'content-type', 'application/json')
  setHeader(event, 'content-disposition', `attachment; filename="pico-bot-diagnostics-${new Date().toISOString().slice(0, 10)}.json"`)
  return {
    app: 'pico-bot diagnostics',
    madeAt: new Date().toISOString(),
    version: useRuntimeConfig().public.version,
    firmware: FIRMWARE_VERSION,
    server: serverInfo(),
    speech,
    robots: listRobots().map((r) => ({
      name: r.name, board: r.board, status: r.status, online: r.online, firmware: r.firmware, firstSeen: r.firstSeen, lastSeen: r.lastSeen,
      capabilities: r.capabilities,
      state: { ...r.state, ssid: r.state.ssid ? '(left out)' : null, pick: r.state.pick ? '(left out)' : null, networks: (r.state.networks ?? []).length, ip: r.state.ip ? '(left out)' : null },
      files: robotFiles(r.id),
      health: samples(r.id, 48),
      commands: commandHistory(r.id, 60, undefined, true).map((c) => ({ type: c.type, status: c.status, error: c.error, source: c.source, at: c.createdAt })),
    })),
    reports: listReports(200).map((r) => ({ ...r, detail: r.detail ? hideSecrets(r.detail) : null })),
    counts: charts(14).days,
    settings,
  }
})
