import { hasFfmpeg, musicFolder, musicStopsIn, nowPlaying, spotifyConnected, spotifyDevices, spotifyName, spotifyPlaylists, tracks, whatsPlaying } from '../../utils/music'
import { addedSongs } from '../../utils/musicFiles'
import { listRobots } from '../../utils/robots'
import { speakerStatus } from '../../utils/soloist'

// Everything the Music page shows.
export default defineEventHandler(async () => {
  const connected = spotifyConnected()
  const [devices, playlists] = connected ? await Promise.all([spotifyDevices().catch(() => []), spotifyPlaylists().catch(() => [])]) : [[], []]
  const all = tracks()
  const robots = await Promise.all(listRobots('paired').map(async (r) => ({ id: r.id, name: r.name, online: r.online, playing: (await whatsPlaying(r.id).catch(() => null)) ?? null, virtual: Boolean(r.virtual), own: nowPlaying(r.id)?.source ?? null, noise: nowPlaying(r.id)?.noise ?? null, stopsIn: musicStopsIn(r.id) })))
  return {
    spotify: { connected, name: spotifyName(), devices: devices.map((d) => ({ name: d.name, type: d.type, active: d.is_active })), playlists: playlists.map((p) => p.name) },
    speaker: speakerStatus(),
    ffmpeg: hasFfmpeg(),
    folder: musicFolder(),
    tracks: all.length,
    albums: [...new Set(all.map((t) => t.folder).filter(Boolean))].slice(0, 60),
    added: (await addedSongs()).slice(0, 100),
    sample: all.slice(0, 40).map((t) => t.title),
    robots,
  }
})
