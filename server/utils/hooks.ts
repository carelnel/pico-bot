// Telling another system what happens: one JSON POST per event to the address on the Connections
// page. Home Assistant, Node-RED or a phone notification service can take it from there.
import type { RobotSummary } from '../../shared/protocol'
import type { HookEvent } from '../../shared/settings'
import { isVirtual } from './virtual'

const sent: { at: string; event: string; ok: boolean; status: string }[] = []
export const recentHooks = () => sent.slice(-12).reverse()

export async function fireHook(event: HookEvent | 'test', robot: Pick<RobotSummary, 'id' | 'name'> | null, data: Record<string, unknown> = {}, force = false): Promise<{ ok: boolean; status: string }> {
  const h = getSettings().hooks
  // What happens to a virtual robot is somebody trying things out in a browser: other systems are not told.
  if (!force && robot && isVirtual(robot.id)) return { ok: false, status: 'virtual robot' }
  if (!force && (!h.enabled || !h.events.includes(event))) return { ok: false, status: 'off' }
  if (!/^https?:\/\//i.test(h.url)) return { ok: false, status: 'no address' }
  let result: { ok: boolean; status: string }
  try {
    const r = await fetch(h.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'user-agent': 'pico-bot' },
      body: JSON.stringify({ event, robot: robot?.name ?? null, robotId: robot?.id ?? null, at: new Date().toISOString(), ...data }),
      signal: AbortSignal.timeout(5000),
    })
    result = { ok: r.ok, status: `HTTP ${r.status}` }
  } catch (error) {
    result = { ok: false, status: error instanceof Error ? error.message.slice(0, 80) : 'failed' }
  }
  sent.push({ at: new Date().toISOString(), event, ...result })
  if (sent.length > 40) sent.shift()
  return result
}

/** Things the robot itself reports in its heartbeat. */
export function onEventHook(robot: RobotSummary, type: string, detail?: string): void {
  if (type === 'presence') void fireHook(detail === '1' ? 'arrived' : 'left', robot)
  else if (type === 'touch' || type === 'button' || type === 'hold') void fireHook('touch', robot, { how: type })
}
