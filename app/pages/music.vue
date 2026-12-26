<script setup lang="ts">
import { Copy, FolderOpen, LoaderCircle, Music, Play, Plus, Radio, SkipForward, Square, Trash2, Unplug } from '@lucide/vue'
import type { Settings } from '~~/shared/settings'
import { clone } from '~/lib/utils'
import type { SpeakerInfo } from '~/components/SpotifySpeakerCard.vue'

interface Played { title: string; where: string; source: string }
interface MusicInfo {
  spotify: { connected: boolean; name: string | null; devices: { name: string; type: string; active: boolean }[]; playlists: string[] }
  speaker: SpeakerInfo
  ffmpeg: boolean
  folder: string
  tracks: number
  albums: string[]
  added: string[]
  sample: string[]
  robots: { id: string; name: string; online: boolean; playing: Played | null; own: string | null; noise: string | null; stopsIn: number | null }[]
}

const { settings, save } = useSettings()
const music = ref<Settings['music'] | null>(null)
watch(settings, (s) => s && !music.value && (music.value = clone(s.music)), { immediate: true })
const changed = computed(() => settings.value && music.value && JSON.stringify(settings.value.music) !== JSON.stringify(music.value))
async function saveMusic() {
  if (!music.value) return false
  const ok = await save('music', music.value)
  if (ok) await load()
  return Boolean(ok)
}

const info = ref<MusicInfo | null>(null)
async function load() {
  info.value = (await api<MusicInfo>('/api/music')) ?? info.value
}
usePoll(load, 8000)
// While Spotify's player is being set up, or has just started a song, things change by the second.
usePoll(() => info.value?.speaker.on && info.value.speaker.state !== 'problem' && load(), 2500)

// Spotify only sends people back to an https address, or to 127.0.0.1. With the portal's secure
// address on, they land back in the portal and it finishes by itself; without it they land on
// "this computer", where nothing answers, and have to paste where they ended up.
const { origin: secureOrigin, here, canOpen, opening, open: openSecure } = useSecureAddress()
const onLoopback = computed(() => here.value.host === '127.0.0.1')
const byItself = computed(() => Boolean(secureOrigin.value) || onLoopback.value)
const redirectUri = computed(() => (secureOrigin.value ? `${secureOrigin.value}/music` : import.meta.client ? `http://127.0.0.1:${location.port || '80'}/music` : ''))
const pasted = ref('')
const connecting = ref(false)
const waiting = ref(false)
async function connect() {
  if (changed.value && !(await saveMusic())) return
  connecting.value = true
  const r = await api<{ url: string }>('/api/music/spotify/connect', { method: 'POST', body: { redirectUri: redirectUri.value } })
  connecting.value = false
  if (!r) return
  waiting.value = true
  window.open(r.url, '_blank', 'noopener')
}
async function finish(code = pasted.value) {
  if (!code.trim()) return
  connecting.value = true
  const r = await api<{ name: string }>('/api/music/spotify/connect', { method: 'POST', body: { code } })
  connecting.value = false
  if (!r) return
  useToast().good(`Connected to Spotify as ${r.name}.`)
  pasted.value = ''
  waiting.value = false
  await load()
}
async function disconnect() {
  await api('/api/music/spotify', { method: 'DELETE' })
  await load()
}
// Coming back from Spotify, on the secure address or on 127.0.0.1: the code is in the address.
onMounted(async () => {
  const q = useRoute().query
  if (typeof q.error === 'string') {
    useToast().show('Spotify wasn\'t connected. Press Connect to try again.')
    await navigateTo('/music', { replace: true })
  } else if (typeof q.code === 'string') {
    await finish(location.href)
    await navigateTo('/music', { replace: true })
  }
})
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    useToast().good('Copied.')
  } catch {
    useToast().show(text)
  }
}

// Try it
const query = ref('')
const busy = ref(false)
async function act(action: 'play' | 'stop' | 'next', q = '') {
  busy.value = true
  const r = await api<{ playing?: Played | null; stopped?: boolean }>('/api/music/play', { method: 'POST', body: { action, query: q, robotId: robotId.value || undefined } })
  busy.value = false
  if (r?.playing) useToast().good(r.playing.where === 'me' ? `Playing ${r.playing.title} on the robot.` : `Playing ${r.playing.title} on ${r.playing.where}.`)
  else if (r && action === 'stop') useToast().show(r.stopped ? 'Stopped.' : 'Nothing was playing.')
  await load()
}

const station = reactive({ name: '', url: '' })
function addStation() {
  if (!music.value || !station.name.trim() || !/^https?:\/\//.test(station.url.trim())) return
  music.value.stations.push({ name: station.name.trim(), url: station.url.trim() })
  Object.assign(station, { name: '', url: '' })
}

const alarmChoices = computed(() => [
  { value: '', label: 'Just ring, as usual' },
  ...(info.value?.spotify.connected ? [{ value: 'liked', label: 'Spotify: my liked songs' }, ...info.value.spotify.playlists.map((p) => ({ value: `playlist:${p}`, label: `Spotify playlist: ${p}` }))] : []),
  ...(music.value?.stations ?? []).map((s) => ({ value: `radio:${s.name}`, label: `Radio: ${s.name}` })),
  ...(info.value?.tracks ? [{ value: 'folder', label: 'My own music, shuffled' }] : []),
])
const { robotId } = useCurrentRobot()
/** What Spotify plays on the robot itself: with its cover, and the way to it in Spotify. */
const song = computed(() => (playingNow.value?.own === 'speaker' ? info.value?.speaker.song ?? null : null))
const songLink = computed(() => {
  const m = song.value?.uri.match(/^spotify:(track|episode):([A-Za-z0-9]+)$/)
  return m ? `https://open.spotify.com/${m[1]}/${m[2]}` : null
})
const playingNow = computed(() => info.value?.robots.find((r) => r.id === robotId.value && r.playing) ?? info.value?.robots.find((r) => r.playing))
</script>

<template>
  <div>
    <PageHeader eyebrow="Connections" title="Music" subtitle="Ask your robot to play something. Spotify plays on your own speakers or on the robot's; radio stations and your own files play on the robot's little speaker.">
      <SaveBar :changed="changed" :save="saveMusic" :undo="() => settings && (music = clone(settings.music))" />
    </PageHeader>

    <div v-if="music && info" class="grid gap-6 lg:grid-cols-2">
      <!-- Now playing / try it -->
      <Card class="gap-4 px-6 lg:col-span-2">
        <div class="flex flex-wrap items-center gap-4">
          <img v-if="song?.cover" :src="song.cover" alt="" referrerpolicy="no-referrer" class="size-14 rounded-md object-cover">
          <span v-else class="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Music class="size-6" /></span>
          <div class="min-w-0 flex-1">
            <p class="text-xs font-bold tracking-wide text-muted-foreground uppercase">{{ playingNow ? 'Now playing' : 'Nothing playing' }}</p>
            <p class="truncate text-lg font-extrabold">{{ playingNow?.playing?.title ?? 'Say “play music”, or try it here.' }}</p>
            <p v-if="playingNow?.playing" class="text-sm text-muted-foreground">{{ playingNow.playing.where === 'me' ? `On ${playingNow.name}'s own speaker` : `On ${playingNow.playing.where}` }}<template v-if="songLink"> · <a :href="songLink" target="_blank" rel="noopener" class="font-semibold text-primary">Open in Spotify</a></template></p>
          </div>
          <div class="flex gap-2">
            <Button variant="outline" :disabled="busy" aria-label="Next" @click="act('next')"><SkipForward /></Button>
            <Button variant="outline" :disabled="busy" aria-label="Stop" @click="act('stop')"><Square /></Button>
          </div>
        </div>
        <form class="flex gap-2" @submit.prevent="act('play', query)">
          <Input v-model="query" placeholder="What to play: “my liked songs”, a playlist, an artist, a station… or leave empty" class="h-11" aria-label="What to play" />
          <Button type="submit" size="lg" class="h-11" :disabled="busy"><LoaderCircle v-if="busy" class="animate-spin" /><Play v-else /> Play</Button>
        </form>
        <p class="text-xs text-muted-foreground">
          By voice: “play music”, “play my liked songs”, “play <em>a playlist, artist or song</em>”, “play the radio”, “next song”, “what's playing?”, “turn the music down”, “stop the music”. A tap on the robot's head stops its own speaker.
        </p>
      </Card>

      <div class="space-y-6">
        <SpotifySpeakerCard :speaker="info.speaker" :robots="info.robots" :current="robotId" @changed="load" />

        <!-- Spotify -->
        <Card class="gap-5 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 items-center justify-center rounded-2xl bg-[#1db954]/15 text-[#1db954]"><Music class="size-5" /></span>
            <div class="flex-1">
              <h2 class="text-lg font-extrabold">Spotify by voice</h2>
              <p class="text-sm text-muted-foreground">{{ info.spotify.connected ? `Connected as ${info.spotify.name ?? 'your account'}.` : 'Needs Spotify Premium and five minutes of setting up, once.' }}</p>
            </div>
            <Button v-if="info.spotify.connected" variant="outline" size="sm" @click="disconnect"><Unplug /> Disconnect</Button>
          </div>

          <template v-if="!info.spotify.connected">
            <ol class="list-decimal space-y-3 pl-5 text-sm">
              <li>
                Go to <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener" class="font-semibold text-primary">developer.spotify.com/dashboard</a>, sign in and press <strong>Create app</strong>. Any name will do. Tick <strong>Web API</strong>.
              </li>
              <li>
                Under <strong>Redirect URIs</strong>, add exactly this and save:
                <div class="mt-2 flex gap-2">
                  <Input :model-value="redirectUri" readonly class="flex-1 font-mono text-xs" aria-label="Redirect URI" @focus="($event.target as HTMLInputElement).select()" />
                  <Button variant="outline" @click="copy(redirectUri)"><Copy /> Copy</Button>
                </div>
                <div v-if="canOpen && !onLoopback" class="mt-2 rounded-xl bg-muted/50 px-3 py-2.5 text-xs text-pretty">
                  <p class="text-muted-foreground">With the portal's secure address on, Spotify brings you straight back here. Without it, you copy an address over by hand in the last step.</p>
                  <Button type="button" variant="secondary" size="sm" class="mt-2" :disabled="opening" @click="openSecure"><LoaderCircle v-if="opening" class="animate-spin" /> Switch it on</Button>
                </div>
              </li>
              <li>
                Copy the app's <strong>Client ID</strong> into here:
                <Input v-model="music.spotifyClientId" class="mt-2 font-mono text-xs" placeholder="32 letters and numbers" aria-label="Spotify Client ID" autocomplete="off" />
              </li>
              <li>
                <Button :disabled="!music.spotifyClientId.trim() || connecting" @click="connect"><LoaderCircle v-if="connecting" class="animate-spin" /> Connect to Spotify</Button>
                <p class="mt-1 text-xs text-muted-foreground">Spotify opens in a new tab and asks whether this may control your music.</p>
              </li>
              <li v-if="waiting && byItself">
                Agree in the new tab. It brings you back to the portal and finishes by itself, and this page follows.
                <span v-if="!here.https && !onLoopback" class="mt-1 block text-xs text-muted-foreground">The first time, your browser warns about that address, because this server made its own certificate. Choose <b>Advanced</b>, then <b>Continue</b>.</span>
              </li>
              <li v-else-if="waiting">
                After you agree, the tab goes to an address starting with <code>127.0.0.1</code> and probably says it can't be reached. That is fine: copy that whole address from the address bar and paste it here.
                <form class="mt-2 flex gap-2" @submit.prevent="finish()">
                  <Input v-model="pasted" class="flex-1 font-mono text-xs" placeholder="http://127.0.0.1…/music?code=…" aria-label="The address Spotify sent you to" />
                  <Button type="submit" :disabled="!pasted.trim() || connecting">Finish</Button>
                </form>
              </li>
            </ol>
            <p class="text-xs text-muted-foreground">Spotify only lets an outside app steer Premium accounts, and only start music on a device where Spotify is already open (a phone, a computer, a smart speaker). To hear it from the robot itself, see “Spotify on the robot's speaker” on this page.</p>
          </template>

          <template v-else>
            <Field label="Play on" hint="Spotify has to be open on it. Left on automatic, it uses whichever one is playing, else the first it finds." for="spotify-device">
              <Select id="spotify-device" v-model="music.spotifyDevice">
                <option value="">Automatic</option>
                <option v-for="d in info.spotify.devices" :key="d.name" :value="d.name">{{ d.name }} ({{ d.type.toLowerCase() }}){{ d.active ? ' · on now' : '' }}</option>
                <option v-if="music.spotifyDevice && !info.spotify.devices.some((d) => d.name === music!.spotifyDevice)" :value="music.spotifyDevice">{{ music.spotifyDevice }} (not on right now)</option>
              </Select>
            </Field>
            <div v-if="info.spotify.playlists.length">
              <p class="mb-2 text-sm font-bold">Your playlists <span class="font-normal text-muted-foreground">(say “play” and the name)</span></p>
              <div class="flex flex-wrap gap-1.5">
                <Button v-for="p in info.spotify.playlists.slice(0, 24)" :key="p" variant="outline" size="sm" class="rounded-full" :disabled="busy" @click="act('play', p)">{{ p }}</Button>
              </div>
            </div>
            <p v-if="!info.spotify.devices.length" class="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">No Spotify player is on right now. Open Spotify on a phone, computer or speaker and it shows up here.</p>
          </template>
        </Card>
      </div>

      <!-- On the robot -->
      <Card class="gap-5 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Radio class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Radio and your own files</h2>
            <p class="text-sm text-muted-foreground">On the robot's own speaker. It is a tiny one: think kitchen radio, not hi-fi.</p>
          </div>
        </div>
        <p v-if="!info.ffmpeg" class="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
          The server needs <strong>ffmpeg</strong> for this. On the server, run <code>apt install -y ffmpeg</code> (the installer does it for you from 0.8 on), then reload this page.
        </p>
        <div>
          <p class="mb-2 text-sm font-bold">Radio stations <span class="font-normal text-muted-foreground">(say “play” and the name, or “play the radio”)</span></p>
          <ul class="space-y-1.5">
            <li v-for="(s, i) in music.stations" :key="i" class="flex items-center gap-2 rounded-xl border bg-background/40 px-3 py-2 text-sm">
              <span class="min-w-0 flex-1"><span class="font-semibold">{{ s.name }}</span> <span class="block truncate text-xs text-muted-foreground">{{ s.url }}</span></span>
              <Button variant="ghost" size="sm" :disabled="busy || changed" :aria-label="`Play ${s.name}`" @click="act('play', s.name)"><Play /></Button>
              <Button variant="ghost" size="sm" :aria-label="`Remove ${s.name}`" @click="music.stations.splice(i, 1)"><Trash2 /></Button>
            </li>
          </ul>
          <StationSearch class="mt-2" :have="music.stations.map((s) => s.url)" :full="music.stations.length >= 30" @add="(s) => music!.stations.push(s)" />
          <details class="mt-3 text-sm">
            <summary class="cursor-pointer text-xs font-semibold text-muted-foreground">Not in the list? Type its address</summary>
          <form class="mt-2 grid gap-2 sm:grid-cols-[1fr_2fr_auto]" @submit.prevent="addStation">
            <Input v-model="station.name" maxlength="40" placeholder="Name" aria-label="Station name" />
            <Input v-model="station.url" placeholder="Stream address (https://…mp3 or …aac)" aria-label="Stream address" />
            <Button type="submit" variant="secondary" :disabled="!station.name.trim() || !/^https?:\/\//.test(station.url.trim())"><Plus /> Add</Button>
          </form>
          </details>
        </div>
        <div>
          <p class="mb-2 text-sm font-bold"><FolderOpen class="mr-1 inline size-4" />Your own music</p>
          <p class="mb-2 text-sm text-muted-foreground">{{ info.tracks ? `${info.tracks} song${info.tracks === 1 ? '' : 's'} found.` : 'No songs yet.' }}</p>
          <SongDrop :added="info.added" @changed="load" />
          <details class="mt-3 text-sm">
            <summary class="cursor-pointer text-xs font-semibold text-muted-foreground">Use another folder on the server</summary>
            <p class="mt-2 text-xs text-muted-foreground">For music that is on the server already. Folders inside it work as albums. Songs you add above go here too.</p>
            <Input v-model="music.folder" class="mt-2 font-mono text-xs" :placeholder="info.folder" aria-label="Music folder" />
          </details>
          <div v-if="info.albums.length" class="mt-2 flex flex-wrap gap-1.5">
            <Button v-for="a in info.albums.slice(0, 16)" :key="a" variant="outline" size="sm" class="rounded-full" :disabled="busy" @click="act('play', a.split('/').pop())">{{ a }}</Button>
          </div>
        </div>
      </Card>

      <SleepSoundsCard class="lg:col-span-2" :robot-id="playingNow?.id ?? robotId ?? ''" :noise="playingNow?.noise ?? null" :playing="Boolean(playingNow)" :stops-in="playingNow?.stopsIn ?? null" @changed="load" />

      <!-- Preferences -->
      <Card class="gap-5 px-6 lg:col-span-2">
        <div class="grid gap-6 sm:grid-cols-3">
          <Field label="Plain “play music” starts" for="music-source">
            <Select id="music-source" v-model="music.source">
              <option value="auto">Whatever is set up (Spotify first)</option>
              <option value="spotify">Spotify: my liked songs</option>
              <option value="folder">My own music, shuffled</option>
              <option value="radio">A radio station</option>
            </Select>
          </Field>
          <Field label="Alarms wake me with" hint="The robot says good morning first, then the music starts. “Stop”, or a tap on its head, ends it." for="music-alarm">
            <Select id="music-alarm" v-model="music.alarm">
              <option v-for="c in alarmChoices" :key="c.value" :value="c.value">{{ c.label }}</option>
              <option v-if="music.alarm && !alarmChoices.some((c) => c.value === music!.alarm)" :value="music.alarm">{{ music.alarm }}</option>
            </Select>
          </Field>
          <Field :label="music.alarmVolume ? `Spotify alarm volume: ${music.alarmVolume}%` : 'Spotify alarm volume: as it is'">
            <input v-model.number="music.alarmVolume" type="range" min="0" max="100" step="5" class="w-full" aria-label="Alarm volume" />
          </Field>
        </div>
        <p class="text-xs text-muted-foreground">
          Apple Music, YouTube Music and Amazon Music have no way for an outside app to start playback, so they can't be connected. Anything that can play a stream address works as a radio station, though.
        </p>
      </Card>
    </div>
  </div>
</template>
