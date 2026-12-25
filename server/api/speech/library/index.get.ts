import { libraryJson } from '../../../utils/voiceLibrary'

// Piper's whole collection with what each voice's card says (licence, size, speakers), the voices
// on this server that came from elsewhere, the room left on the disk, and downloads in progress.
export default defineEventHandler(() => libraryJson('', { timeoutMs: 120_000 }))
