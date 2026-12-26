import { addSong, MAX_SONG_BYTES } from '../../../utils/musicFiles'

// One song for the music folder: ?name=song.mp3&album=Holiday, the bytes as the body.
export default defineEventHandler((event) => {
  const { name, album } = getQuery(event)
  if (Number(getHeader(event, 'content-length')) > MAX_SONG_BYTES) throw createError({ statusCode: 413, statusMessage: 'That song is bigger than 300 MB.' })
  return addSong(event.node.req, String(name ?? ''), String(album ?? ''))
})
