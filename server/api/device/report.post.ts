import { deviceReportSchema } from '../../../shared/protocol'
import { setFoundParts } from '../../utils/connected'
import { hideSecrets, report, setRobotFile, setRobotFiles, setRobotNetworks, setUpdate, updateOf } from '../../utils/diagnostics'
import { authenticateRobot } from '../../utils/robots'

// What a robot sends outside its heartbeat: a crash it wrote down before restarting, the list of
// its files, one file's text, the Wi-Fi networks around it, the parts it found, or how far an update has got.
export default defineEventHandler(async (event) => {
  const robot = authenticateRobot(event)
  const body = deviceReportSchema.safeParse((await readBody(event)) ?? {})
  if (!body.success) throw createError({ statusCode: 400, statusMessage: `That report isn't valid: ${body.error.issues[0]?.message}` })
  const r = body.data
  const at = new Date().toISOString()
  if (r.kind === 'crash') {
    const lines = r.text.trim().split('\n')
    // The last line of a traceback is the error itself.
    const last = lines.filter((l) => l.trim() && !l.startsWith('---')).pop() ?? 'unknown error'
    report('crash', `${robot.name} crashed: ${last.trim()}`.slice(0, 160), hideSecrets(r.text), robot.id)
  } else if (r.kind === 'files') {
    setRobotFiles(robot.id, { at, free: r.free ?? null, total: r.total ?? null, files: r.files.map(([name, size]) => ({ name, size })).sort((a, b) => a.name.localeCompare(b.name)) })
  } else if (r.kind === 'file') {
    setRobotFile(robot.id, { at, name: r.name, size: r.size, text: hideSecrets(r.text), cut: Boolean(r.cut) })
  } else if (r.kind === 'networks') {
    setRobotNetworks(robot.id, { at, nets: r.nets.map(([ssid, rssi, locked, points, known]) => ({ ssid, rssi, locked: Boolean(locked), points, known: Boolean(known) })) })
  } else if (r.kind === 'parts') {
    setFoundParts(robot.id, r.parts.map(([part, state, detail]) => ({ part, state, detail })), r.pins ?? {})
  } else {
    const u = updateOf(robot.id)
    if (u && u.state !== 'done' && u.state !== 'failed') setUpdate(robot.id, { ...u, state: 'fetching', step: r.step, total: r.total })
  }
  return { ok: true }
})
