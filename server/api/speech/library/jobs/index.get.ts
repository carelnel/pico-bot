import { libraryJson } from '../../../../utils/voiceLibrary'

// Downloads that are waiting, running or just finished, and the room left on the disk.
export default defineEventHandler(() => libraryJson('/jobs', { timeoutMs: 10_000 }))
