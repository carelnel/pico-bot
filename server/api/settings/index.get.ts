import { guestOf, settingsForGuest } from '../../utils/guests'
import { publicSettings } from '../../utils/settings'

export default defineEventHandler((event) => {
  const guest = guestOf(event)
  return guest ? settingsForGuest(guest, publicSettings()) : publicSettings()
})
