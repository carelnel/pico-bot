import { heardRobots } from '../../utils/discovery'
import { listRobots } from '../../utils/robots'

// Robots waiting to be paired, and ones heard on the network that haven't reached this server yet.
export default defineEventHandler(() => {
  const pending = listRobots('pending').filter((r) => r.online)
  const known = new Set(listRobots().map((r) => r.id))
  return { pending, heard: heardRobots().filter((h) => !known.has(h.id)) }
})
