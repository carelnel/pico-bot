import { spotifyDisconnect } from '../../../utils/music'

export default defineEventHandler(() => {
  spotifyDisconnect()
  return { connected: false }
})
