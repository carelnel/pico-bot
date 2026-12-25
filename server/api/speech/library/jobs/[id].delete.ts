import { libraryJson, wanted } from '../../../../utils/voiceLibrary'

// Stops a download. What had arrived is thrown away.
export default defineEventHandler((event) => libraryJson(`/jobs/${wanted(getRouterParam(event, 'id'), /^[0-9a-f]{6,32}$/, 'a download')}`, { method: 'DELETE' }))
