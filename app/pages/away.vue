<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleDashed, Copy, House, LoaderCircle, Lock, LockOpen, Plane, PlugZap, ShieldCheck, Wifi } from '@lucide/vue'
import { clone } from '~/lib/utils'
import { ago } from '~/lib/time'
import { awayAddress } from '~~/shared/settings'
import type { Settings } from '~~/shared/settings'

interface Step { key: string; label: string; ok: boolean | null; detail: string }
interface AwayInfo {
  door: { port: number; open: boolean; problem: string | null; fingerprint: string }
  addresses: string[]
  test: { url: string; at: string; ok: boolean; steps: Step[] } | null
  robots: { id: string; name: string; online: boolean; firmware: string | null; able: boolean; link: string | null; secure: boolean | null; tlsMs: number | null; ssid: string | null; networks: string[] }[]
}

const { settings, save } = useSettings()
const away = ref<Settings['away'] | null>(null)
watch(settings, (s) => s && !away.value && (away.value = clone(s.away)), { immediate: true })
const changed = computed(() => Boolean(settings.value && away.value && JSON.stringify(settings.value.away) !== JSON.stringify(away.value)))

const info = ref<AwayInfo | null>(null)
async function refresh() {
  info.value = (await $fetch<AwayInfo>('/api/away').catch(() => null)) ?? info.value
}
usePoll(refresh, 3000)

// The address as it will be saved, or null while what is typed isn't one yet.
const tidy = computed(() => awayAddress(away.value?.url ?? ''))
const typed = computed(() => Boolean(away.value?.url.trim()))
async function saveAll() {
  if (!away.value) return false
  if (typed.value && !tidy.value) {
    useToast().bad('An away address looks like https://name.example.ts.net')
    return false
  }
  // An address with nothing typed can't be switched on.
  const next = { ...away.value, url: tidy.value ?? '', enabled: away.value.enabled && Boolean(tidy.value) }
  const saved = await save('away', next)
  if (saved) away.value = clone(saved.away)
  return Boolean(saved)
}

const testing = ref(false)
async function test() {
  if (!tidy.value) return
  testing.value = true
  const result = await api<AwayInfo['test']>('/api/away/test', { method: 'POST', body: { url: tidy.value } })
  testing.value = false
  if (result && info.value) info.value.test = result
  await refresh()
}
// A test of another address than the one in the box says nothing about this one.
const shownTest = computed(() => (info.value?.test && info.value.test.url === tidy.value ? info.value.test : null))

const trying = ref<string | null>(null)
async function tryIt(id: string, to: 'away' | 'home') {
  trying.value = id
  if (await api('/api/away/try', { method: 'POST', body: { robotId: id, to } })) useToast().good(to === 'away' ? 'Asked. Watch it switch to "Away" here within about ten seconds; it goes back by itself after five minutes.' : 'Asked. It goes back to the home connection.')
  setTimeout(() => (trying.value = null), 4000)
}

const how = (r: AwayInfo['robots'][number]) => {
  if (!r.online) return { text: 'Switched off', tone: 'off' as const, icon: CircleDashed }
  if (r.link === 'away') return { text: 'Away, encrypted', tone: 'away' as const, icon: Plane }
  if (r.secure) return { text: 'At home, encrypted', tone: 'good' as const, icon: Lock }
  return { text: 'At home', tone: 'home' as const, icon: House }
}
const tones = { off: 'bg-muted text-muted-foreground', away: 'bg-primary/15 text-primary', good: 'bg-good/15 text-good', home: 'bg-muted text-foreground' }

// The command for the Tailscale machine, with this server's own address in it.
const address = computed(() => info.value?.addresses[0] ?? '192.168.1.50')
const command = computed(() => `tailscale funnel --bg https+insecure://${address.value}:${info.value?.door.port ?? 8098}`)
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    useToast().good('Copied.')
  } catch {
    useToast().bad('The browser would not copy it. Select the text and copy it by hand.')
  }
}
const old = computed(() => info.value?.robots.filter((r) => !r.able) ?? [])
</script>

<template>
  <div v-if="away">
    <PageHeader title="Away from home" subtitle="Take a robot to the office, a friend's place or a talk. When it can't find home on the Wi-Fi it is on, it reaches your server through an encrypted address on the internet, and goes back to the home connection by itself when it is home again.">
      <SaveBar :changed="changed" :save="saveAll" :undo="() => settings && (away = clone(settings.away))" />
    </PageHeader>

    <!-- Right now -->
    <Card class="mb-6 gap-4 px-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-lg font-extrabold">Right now</h2>
        <p v-if="info && !info.door.open" class="flex items-center gap-2 text-sm font-semibold text-warn-text"><CircleAlert class="size-4" /> {{ info.door.problem ?? 'The robots\' door is not open.' }}</p>
      </div>
      <PageLoading v-if="!info" />
      <EmptyState v-else-if="!info.robots.length" title="No robots yet" text="Pair a robot first. It learns the away address the next time it checks in at home." />
      <ul v-else class="divide-y">
        <li v-for="r in info.robots" :key="r.id" class="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
          <NuxtLink :to="`/robots/${r.id}`" class="min-w-0 flex-1 font-bold hover:text-primary">{{ r.name }}</NuxtLink>
          <span v-if="r.online && r.ssid" class="flex items-center gap-1 text-xs text-muted-foreground"><Wifi class="size-3.5" /> {{ r.ssid }}</span>
          <span v-if="r.online && r.secure && r.tlsMs" class="text-xs text-muted-foreground" title="How long its last encrypted connection took to set up">{{ (r.tlsMs / 1000).toFixed(1) }} s to connect</span>
          <span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold" :class="tones[how(r).tone]"><component :is="how(r).icon" class="size-3.5" /> {{ how(r).text }}</span>
          <template v-if="r.able && r.online">
            <Button v-if="r.link === 'away'" size="sm" variant="secondary" :disabled="trying === r.id" @click="tryIt(r.id, 'home')"><House /> Back to home</Button>
            <Button v-else size="sm" variant="secondary" :disabled="trying === r.id || !(settings?.away.enabled && settings.away.url)" :title="settings?.away.enabled && settings.away.url ? 'It uses the away address for five minutes, from where it is now' : 'Save an away address and switch it on first'" @click="tryIt(r.id, 'away')"><PlugZap /> Try it now</Button>
          </template>
          <NuxtLink v-else-if="!r.able" :to="`/robots/${r.id}?tab=wifi`" class="text-xs font-semibold text-primary">Needs firmware 0.12: update it →</NuxtLink>
        </li>
      </ul>
      <p v-if="info?.robots.length" class="text-xs text-muted-foreground">"Try it now" sends a robot out through the internet and back in through the away address for five minutes, while it sits on your desk at home. It is the whole trip, tested before you leave.</p>
    </Card>

    <div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div class="space-y-6">
        <!-- The address -->
        <Card class="gap-5 px-6">
          <div class="flex items-center justify-between gap-4">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Plane class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">The away address</h2>
                <p class="text-sm text-muted-foreground">An https address that leads to this server's robot door, and to nothing else.</p>
              </div>
            </div>
            <Switch v-model="away.enabled" aria-label="Use the away address" :disabled="!typed" />
          </div>
          <Field label="Address" hint="From Tailscale Funnel it looks like https://name.your-tailnet.ts.net. The steps on this page get you one.">
            <div class="flex gap-2">
              <Input v-model="away.url" class="font-mono text-sm" placeholder="https://pico-bot.your-tailnet.ts.net" autocapitalize="off" autocomplete="off" spellcheck="false" />
              <Button variant="secondary" :disabled="!tidy || testing" @click="test"><LoaderCircle v-if="testing" class="animate-spin" /><ShieldCheck v-else /> Test</Button>
            </div>
            <p v-if="typed && !tidy" class="mt-2 text-xs font-semibold text-warn-text">That isn't an address yet: it starts with https:// and has no path after the name.</p>
          </Field>

          <div v-if="shownTest" class="rounded-2xl border p-4">
            <p class="mb-3 flex items-center gap-2 text-sm font-bold">
              <component :is="shownTest.ok ? CircleCheck : CircleAlert" class="size-5" :class="shownTest.ok ? 'text-good' : 'text-warn-text'" />
              {{ shownTest.ok ? 'It works, and only robots get in.' : 'Not ready yet.' }}
              <span class="font-normal text-muted-foreground">Tested {{ ago(shownTest.at) }}</span>
            </p>
            <ul class="space-y-2.5">
              <li v-for="s in shownTest.steps" :key="s.key" class="flex gap-2.5 text-sm">
                <component :is="s.ok === null ? CircleDashed : s.ok ? CircleCheck : CircleAlert" class="mt-0.5 size-4 shrink-0" :class="s.ok === null ? 'text-muted-foreground' : s.ok ? 'text-good' : 'text-warn-text'" />
                <div>
                  <p class="font-semibold" :class="s.ok === null && 'text-muted-foreground'">{{ s.label }}</p>
                  <p v-if="s.detail" class="text-pretty text-muted-foreground">{{ s.detail }}</p>
                </div>
              </li>
            </ul>
          </div>
          <p v-else-if="tidy" class="text-sm text-muted-foreground">Press Test: this server calls the address the way a robot would, and then the way a stranger would, to see that nothing but the robots' door answers.</p>

          <Field inline label="Listen for the wake word while away" hint="The wake word needs the microphone sent to your server all the time: about 115 MB of data an hour. On a phone hotspot with little data, switch this off and use the talk button.">
            <Switch v-model="away.wake" />
          </Field>
        </Card>

        <!-- At home -->
        <Card class="gap-5 px-6">
          <div class="flex items-center justify-between gap-4">
            <div class="flex items-center gap-3">
              <span class="flex size-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"><component :is="away.homeTls ? Lock : LockOpen" class="size-5" /></span>
              <div>
                <h2 class="text-lg font-extrabold">Encrypt at home too</h2>
                <p class="text-sm text-muted-foreground">Robots use the encrypted door on your own network as well.</p>
              </div>
            </div>
            <Switch v-model="away.homeTls" aria-label="Encrypt at home too" />
          </div>
          <div class="space-y-2 text-sm text-pretty text-muted-foreground">
            <p><span class="font-semibold text-foreground">Away, a robot is always encrypted.</span> This switch is about your own network, where it has talked plain HTTP until now. Your Wi-Fi password already scrambles everything in the air, so this adds protection against other devices on your own network listening in.</p>
            <p><span class="font-semibold text-foreground">Off is a fine choice for most homes.</span> Switched on, pressing the talk button takes a second or two longer before it listens, because the robot's small chip has to set up the encryption each time. The wake word is not slowed down. Nothing needs installing: this server made its own certificate, each robot is handed it here at home, and accepts no other.</p>
            <p>Robots on firmware before 0.12 keep using the plain connection either way, and a robot that can't get through the encrypted door goes back to plain and says so in Diagnostics, so none is ever locked out.</p>
          </div>
        </Card>
      </div>

      <!-- The guide -->
      <Card class="h-fit gap-4 px-6">
        <h2 class="text-lg font-extrabold">Set it up with Tailscale Funnel</h2>
        <p class="text-sm text-pretty text-muted-foreground">Funnel is a free part of Tailscale that gives one port of one machine a public https address. A robot can't run Tailscale itself, so this is how it gets in. Twingate has nothing like it for a device that can't run its app.</p>
        <ol class="space-y-4 text-sm">
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">1</span>
            <div class="min-w-0 space-y-2">
              <p class="font-semibold">Update this server and your robots to 0.12</p>
              <p class="text-muted-foreground">Robots: the Update button on each robot's page.<template v-if="old.length"> Still to do: {{ old.map((r) => r.name).join(', ') }}.</template></p>
            </div>
          </li>
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">2</span>
            <div class="min-w-0 space-y-2">
              <p class="font-semibold">On the machine that runs Tailscale</p>
              <p class="text-muted-foreground">It doesn't have to be this server: a separate machine or container (a Proxmox container of its own, say) is fine, as long as it can reach this server on your network. Open its console and run:</p>
              <div class="flex items-start gap-2 rounded-xl bg-muted p-3">
                <code class="min-w-0 flex-1 font-mono text-xs break-all">{{ command }}</code>
                <button type="button" class="shrink-0 text-muted-foreground hover:text-foreground" aria-label="Copy the command" @click="copy(command)"><Copy class="size-4" /></button>
              </div>
              <p class="text-muted-foreground">The first time, Tailscale answers with a link. Open it and approve: that switches on Funnel and https certificates for your tailnet. Then run the command again.</p>
              <p v-if="info && info.addresses.length > 1" class="text-muted-foreground">This server has more than one address ({{ info.addresses.join(', ') }}): use the one the Tailscale machine can reach.</p>
              <p class="text-muted-foreground"><span class="font-semibold text-foreground">Port {{ info?.door.port ?? 8098 }}, not 8095.</span> That is the robots' door. The portal's own port must never be given to Funnel, and it refuses if it is.</p>
            </div>
          </li>
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">3</span>
            <div class="min-w-0 space-y-2">
              <p class="font-semibold">Paste the address it prints</p>
              <p class="text-muted-foreground">"Available on the internet: https://…ts.net". Put it in the box here, switch it on, Save, then Test. A brand-new name can take a few minutes before it answers.</p>
            </div>
          </li>
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">4</span>
            <div class="min-w-0 space-y-2">
              <p class="font-semibold">Teach the robot your phone's hotspot</p>
              <p class="text-muted-foreground">On the robot's page, under Wi-Fi &amp; update, add the hotspot's name and password while it is still at home. Set the hotspot to 2.4 GHz (on an iPhone: "Maximise Compatibility"); the robot can't see 5 GHz.</p>
              <p class="text-muted-foreground">Office or hotel Wi-Fi with a sign-in page or a username won't work for it. A hotspot always does.</p>
            </div>
          </li>
          <li class="flex gap-3">
            <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-extrabold text-primary">5</span>
            <div class="min-w-0 space-y-2">
              <p class="font-semibold">Try it before you go</p>
              <p class="text-muted-foreground">Press "Try it now" above and talk to it. For the full rehearsal, switch your phone's hotspot on, take your phone off the home Wi-Fi and restart the robot near it with the home Wi-Fi out of the picture (or just walk it down the road).</p>
            </div>
          </li>
        </ol>
        <div class="space-y-2 rounded-2xl border p-4 text-sm text-muted-foreground">
          <p class="font-semibold text-foreground">Good to know</p>
          <p>Away, it takes about fifteen seconds longer to wake up, and answers come a little later than at home.</p>
          <p>The portal is not on the away address. Open it from outside the way you do now, with Tailscale or Twingate on your laptop or phone.</p>
          <p>To close the door to the internet: <code class="rounded bg-muted px-1 font-mono text-xs">tailscale funnel reset</code> on the Tailscale machine, and switch the address off here.</p>
        </div>
      </Card>
    </div>
  </div>
  <PageLoading v-else />
</template>
