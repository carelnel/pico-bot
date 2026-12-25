import { listReports, resetReason, robotFiles, serverInfo, signalWords, unseenReports, updateOf } from '../../utils/diagnostics'
import { FIRMWARE_VERSION } from '../../utils/firmware'
import { recentHooks } from '../../utils/hooks'
import { listRobots } from '../../utils/robots'
import { speechStatus } from '../../utils/speech'
import { updateState } from '../../utils/updates'

// The Diagnostics page in one answer: how each robot is doing, what went wrong lately, and this server.
export default defineEventHandler(async () => {
  const speech = await speechStatus().catch(() => ({ ok: false }))
  return {
    firmware: FIRMWARE_VERSION,
    version: useRuntimeConfig().public.version as string,
    // A virtual robot has no Wi-Fi, memory or storage to watch.
    robots: listRobots('paired').filter((r) => !r.virtual).map((r) => ({
      id: r.id, name: r.name, board: r.board, online: r.online, firmware: r.firmware, ip: r.ip, lastSeen: r.lastSeen,
      state: r.state,
      signal: signalWords(r.state.rssi),
      restart: resetReason(r.state.resetCause),
      update: updateState(r),
      progress: updateOf(r.id),
      files: robotFiles(r.id),
      // Robots from before 0.10 report less: the page says so instead of showing blanks.
      reportsHealth: r.state.storageTotal !== undefined && r.state.storageTotal !== null,
    })),
    reports: listReports(120),
    unseen: unseenReports(),
    server: { ...serverInfo(), speech: speech.ok },
    hooks: recentHooks(),
  }
})
