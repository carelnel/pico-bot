import { sampleReplies } from '../../utils/respond'

// One personality, with its command replies filled in with example values (for the cheat sheet), the
// way the robot it is asked for would say them.
export default defineEventHandler(async (event) => {
  const { robot } = getQuery(event)
  return sampleReplies(getRouterParam(event, 'id')!, typeof robot === 'string' && robot ? robot : null)
})
