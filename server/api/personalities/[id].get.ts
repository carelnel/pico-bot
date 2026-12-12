import { sampleReplies } from '../../utils/respond'

// One personality, with its command replies filled in with example values (for the cheat sheet).
export default defineEventHandler(async (event) => sampleReplies(getRouterParam(event, 'id')!))
