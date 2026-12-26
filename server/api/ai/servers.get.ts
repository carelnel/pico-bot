import { findAiServers } from '../../utils/aiModels'

// AI servers of your own that answer at the usual addresses.
export default defineEventHandler((event) => findAiServers(getRequestIP(event)))
