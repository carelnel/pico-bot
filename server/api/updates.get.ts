import { updateOf } from '../utils/diagnostics'
import { FIRMWARE_VERSION } from '../utils/firmware'
import { listRobots } from '../utils/robots'
import { canSelfUpdate, compareVersions, knownRelease, updateState, updateWanted } from '../utils/updates'

// Everything about being up to date, for the banners: each robot against the newest firmware, an
// update under way, and whether a newer server version is out.
export default defineEventHandler(() => {
  const version = useRuntimeConfig().public.version as string
  const release = knownRelease()
  return {
    firmware: FIRMWARE_VERSION,
    server: version,
    release: release && compareVersions(release.version, version) > 0 ? release : null,
    canSelfUpdate: canSelfUpdate(),
    auto: getSettings().system.autoUpdate,
    robots: listRobots('paired').filter((r) => !r.virtual).map((r) => ({ id: r.id, name: r.name, online: r.online, firmware: r.firmware, board: r.board, state: updateState(r), progress: updateOf(r.id), wanted: updateWanted(r.id) })),
  }
})
