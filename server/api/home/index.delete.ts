import { disconnectHome, homeOverview } from '../../utils/home'

// Forgets the address, the token and the list of devices. What each robot may use is kept, for the next time.
export default defineEventHandler(() => {
  disconnectHome()
  return homeOverview()
})
