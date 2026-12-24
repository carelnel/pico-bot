import { speedState } from '../../utils/speedtest'

// How the speed test stands (the portal asks a few times a second while one runs), and earlier results.
export default defineEventHandler(() => speedState())
