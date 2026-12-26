import { listGuests, removeGuest } from '../../utils/guests'

export default defineEventHandler((event) => {
  removeGuest(getRouterParam(event, 'id')!)
  return listGuests()
})
