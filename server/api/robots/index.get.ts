import { guestOf, robotsForGuest } from '../../utils/guests'
import { listRobots } from '../../utils/robots'

export default defineEventHandler((event) => {
  const guest = guestOf(event)
  return guest ? robotsForGuest(guest, listRobots('paired')) : listRobots('paired')
})
