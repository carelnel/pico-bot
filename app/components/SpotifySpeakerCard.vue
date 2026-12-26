<script setup lang="ts">
// Spotify on the robot's own speaker: Spotify's player for home-made devices (Soloist) runs on the
// server, the robot is in the Spotify app's list of devices, and the sound comes out of it.
import { ExternalLink, LoaderCircle, Smartphone, Speaker } from '@lucide/vue'

export interface SpeakerInfo {
  state: 'off' | 'packages' | 'key' | 'fetching' | 'starting' | 'waiting' | 'ready' | 'problem'
  on: boolean
  robotId: string | null
  name: string | null
  problem: string | null
  hasKey: boolean
  packages: boolean
  version: string | null
  playing: boolean
  song: { uri: string; title: string; artist: string | null; cover: string | null } | null
}
const props = defineProps<{ speaker: SpeakerInfo; robots: { id: string; name: string }[]; current: string | null }>()
const emit = defineEmits<{ changed: [] }>()

const key = ref('')
const robotId = ref('')
watch(() => [props.speaker.robotId, props.current, props.robots.length], () => {
  if (!props.robots.some((r) => r.id === robotId.value)) robotId.value = props.speaker.robotId ?? props.robots.find((r) => r.id === props.current)?.id ?? props.robots[0]?.id ?? ''
}, { immediate: true })
const name = computed(() => props.speaker.name ?? props.robots.find((r) => r.id === robotId.value)?.name ?? 'your robot')

const busy = ref(false)
const newKey = ref(false)
async function send(action: 'on' | 'off' | 'forget') {
  busy.value = true
  const r = await api('/api/music/speaker', { method: 'POST', body: { action, robotId: robotId.value, key: key.value.trim() || undefined } })
  busy.value = false
  if (r) {
    key.value = ''
    newKey.value = false
  }
  emit('changed')
}
async function forget() {
  if (await confirmIt({ title: 'Remove Spotify from the robot\'s speaker?', text: 'This throws away your key, the sign-in and Spotify\'s player on the server. You can set it up again later with a new key.', yes: 'Remove', danger: true })) await send('forget')
}
/** Another robot: only once it is on; before that it is chosen with the button. */
const move = () => props.speaker.on && send('on')

const line = computed(() => {
  switch (props.speaker.state) {
    case 'off': return 'Off.'
    case 'fetching': return 'Fetching Spotify\'s player. This takes a minute.'
    case 'starting': return 'Starting…'
    case 'waiting': return `One step left: pick ${name.value} in the Spotify app.`
    case 'ready': return props.speaker.playing ? 'Playing.' : `Ready. Pick ${name.value} in the Spotify app.`
    case 'key': return 'Needs a key from Spotify.'
    case 'packages': return 'The server is missing something.'
    default: return 'Something is wrong.'
  }
})
const asksKey = computed(() => !props.speaker.hasKey || newKey.value)
</script>

<template>
  <Card class="gap-5 px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-[#1db954]/15 text-[#1db954]"><Speaker class="size-5" /></span>
      <div class="min-w-0 flex-1">
        <h2 class="text-lg font-extrabold">Spotify on the robot's speaker</h2>
        <p class="text-sm text-muted-foreground" role="status">{{ speaker.on || busy ? line : 'Your robot in the Spotify app, like any other speaker. Needs Spotify Premium.' }}</p>
      </div>
      <LoaderCircle v-if="busy || (speaker.on && ['fetching', 'starting'].includes(speaker.state))" class="size-5 shrink-0 animate-spin text-muted-foreground" />
      <Button v-if="speaker.on" variant="outline" size="sm" :disabled="busy" @click="send('off')">Switch off</Button>
    </div>

    <p v-if="!speaker.packages" class="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
      The server needs <strong>PulseAudio</strong> for this. Run <code>update --force</code> on the server once, which installs it, then reload this page.
    </p>
    <p v-if="speaker.on && speaker.problem" class="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">{{ speaker.problem }}</p>

    <p v-if="!robots.length" class="text-sm text-muted-foreground">Pair a robot first.</p>
    <Field v-else-if="robots.length > 1" label="Which robot" hint="Spotify plays in one place at a time, so this is for one robot." for="speaker-robot">
      <Select id="speaker-robot" v-model="robotId" :disabled="busy" @change="move">
        <option v-for="r in robots" :key="r.id" :value="r.id">{{ r.name }}</option>
      </Select>
    </Field>

    <ol v-if="robots.length && (!speaker.on || asksKey)" class="list-decimal space-y-3 pl-5 text-sm">
      <template v-if="asksKey">
        <li>
          Open <a href="https://developer.spotify.com/dashboard/soloist" target="_blank" rel="noopener" class="font-semibold text-primary">Spotify's key page <ExternalLink class="inline size-3" /></a>, sign in with your own account, agree to the terms and make a key.
        </li>
        <li>
          Paste the key here. It goes to Spotify's player on your server and isn't shown again.
          <Input v-model="key" type="password" class="mt-2 font-mono text-xs" placeholder="Your Soloist key" aria-label="Your Soloist key" autocomplete="off" />
        </li>
      </template>
      <li :class="!asksKey && 'list-none'">
        <Button :disabled="busy || !speaker.packages || (asksKey && !key.trim())" @click="send('on')"><LoaderCircle v-if="busy" class="animate-spin" /> {{ speaker.on ? 'Save the key' : 'Switch on' }}</Button>
        <p v-if="asksKey" class="mt-1 text-xs text-muted-foreground">Your server then downloads Soloist, Spotify's own player for home-made devices, from Spotify, and keeps it up to date. It needs Debian 13 or Ubuntu 24.04; Debian 12 is too old for it.</p>
      </li>
    </ol>

    <div v-if="speaker.on && speaker.state === 'waiting'" class="flex gap-3 rounded-xl bg-muted/50 px-4 py-3 text-sm">
      <Smartphone class="mt-0.5 size-5 shrink-0 text-primary" />
      <p>On a phone on the same Wi-Fi as the server, open Spotify, start a song, tap the <strong>devices</strong> icon at the bottom and pick <strong>{{ name }}</strong>. That signs it in, once.</p>
    </div>

    <p class="text-xs text-pretty text-muted-foreground">
      It is the robot's little speaker, so think kitchen radio, not hi-fi. The volume in the Spotify app works too. When you talk to the robot the song waits, and goes on afterwards.
      <template v-if="speaker.hasKey"> <button type="button" class="font-semibold text-primary" :disabled="busy" @click="newKey = !newKey">{{ newKey ? 'Keep the key I have' : 'Use another key' }}</button> · <button type="button" class="font-semibold text-primary" :disabled="busy" @click="forget">Remove it all</button></template>
    </p>
  </Card>
</template>
