<script setup lang="ts">
import { ExternalLink, House, KeyRound, LoaderCircle, Pencil, RefreshCw, Search, Send, ShieldAlert, Sparkles, ToggleRight, TriangleAlert, Unplug } from '@lucide/vue'
import type { HomeKind } from '~~/shared/home'
import { homeKinds } from '~~/shared/home'
import { ago } from '~/lib/time'

interface Device { id: string; name: string; aliases: string[]; kind: HomeKind; room: string | null; careful: boolean; dims: boolean; on: boolean }
interface Overview {
  connected: boolean
  url: string
  name: string
  version: string
  at: string | null
  trouble: { message: string; since: string } | null
  devices: Device[]
  sensors: number
  rooms: string[]
}

const { settings, robotId, save, load } = useSettings()
const home = ref<Overview | null>(null)
async function refresh() {
  home.value = (await $fetch<Overview>('/api/home').catch(() => null)) ?? home.value
}
usePoll(refresh, 30_000)

// --- connecting --------------------------------------------------------------------------------------

const form = reactive({ url: '', token: '' })
const changing = ref(false)
const busy = ref<'connect' | 'refresh' | ''>('')
const problem = ref('')
/** The page in Home Assistant where a token is made, once an address was typed. */
const tokenPage = computed(() => {
  const t = form.url.trim()
  const full = /^https?:\/\//i.test(t) ? t : `http://${t}`
  if (!t || !URL.canParse(full)) return ''
  const u = new URL(full)
  if (u.protocol === 'http:' && !u.port) u.port = '8123'
  return /^https?:$/.test(u.protocol) ? `${u.origin}/profile/security` : ''
})
async function connect() {
  busy.value = 'connect'
  problem.value = ''
  try {
    home.value = await $fetch<Overview>('/api/home/connect', { method: 'POST', body: { url: form.url, token: form.token } })
    form.token = ''
    changing.value = false
    useToast().good(`Connected. ${home.value.devices.length} devices found.`)
    void load()
  } catch (error) {
    // (Beside the form, and it stays there: this is where something has to be typed again.)
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}
function change() {
  form.url = home.value?.url ?? ''
  problem.value = ''
  changing.value = true
}
async function lookNow() {
  busy.value = 'refresh'
  const r = await api<Overview>('/api/home/refresh', { method: 'POST' })
  if (r) {
    home.value = r
    useToast().good('Up to date.')
  } else await refresh()
  busy.value = ''
}
async function disconnect() {
  if (!(await confirmIt({ title: 'Disconnect Home Assistant?', text: 'The address and the token are forgotten here. In Home Assistant you can also delete the token, in your profile.', yes: 'Disconnect', danger: true }))) return
  const r = await api<Overview>('/api/home', { method: 'DELETE' })
  if (!r) return
  home.value = r
  form.url = ''
  void load()
}

// --- what it may use ----------------------------------------------------------------------------------

const find = ref('')
const by = ref<'room' | 'kind'>('room')
const kindOf = (k: HomeKind) => homeKinds.find((x) => x.key === k)!.label
const groups = computed(() => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean)
  const list = (home.value?.devices ?? []).filter((d) => {
    const text = `${d.name} ${d.aliases.join(' ')} ${d.room ?? ''} ${kindOf(d.kind)}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const map = new Map<string, Device[]>()
  const order = by.value === 'room' ? [...(home.value?.rooms ?? []), NO_ROOM] : homeKinds.map((k) => k.label as string)
  for (const o of order) map.set(o, [])
  for (const d of list) map.get(by.value === 'room' ? d.room ?? NO_ROOM : kindOf(d.kind))?.push(d)
  return [...map].filter(([, devices]) => devices.length).map(([name, devices]) => ({ name, devices: devices.sort((a, b) => a.name.localeCompare(b.name)) }))
})
const NO_ROOM = 'No room yet'
/** A house without rooms is one long list: that one takes the whole width, and opens on demand. */
const LONG = 12
const opened = ref<string[]>([])
const shown = (g: { name: string; devices: Device[] }) => (find.value.trim() || opened.value.includes(g.name) ? g.devices : g.devices.slice(0, LONG))
const count = computed(() => home.value?.devices.filter((d) => d.on).length ?? 0)

async function allow(devices: Device[], on: boolean) {
  if (!home.value) return
  const careful = devices.filter((d) => d.careful && on && !d.on)
  if (careful.length && !(await confirmIt({
    title: careful.length === 1 ? `Let your robots work the ${inside(careful[0]!.name)}?` : `Let your robots work these ${careful.length} too?`,
    text: 'Anybody within earshot of a robot can then ask for it, also through an open window. A robot doesn\'t know who is talking.',
    yes: 'Allow it',
  }))) return
  // Only what differs from how it starts out is kept.
  const chosen = new Map(Object.entries(settings.value?.home.devices ?? {}))
  for (const d of devices) {
    if (on === !d.careful) chosen.delete(d.id)
    else chosen.set(d.id, on)
  }
  for (const d of devices) d.on = on
  if (!(await save('home', { devices: Object.fromEntries(chosen) }, true))) await refresh()
}

// --- trying -------------------------------------------------------------------------------------------

const phrase = ref('')
const trying = ref(false)
const tried = ref<{ command: string | null; title?: string; say: string | null; note?: string } | null>(null)
async function tryIt(text = phrase.value) {
  phrase.value = text
  if (!text.trim()) return
  trying.value = true
  tried.value = (await api<NonNullable<typeof tried.value>>('/api/commands/try', { method: 'POST', body: { text, ...(robotId.value ? { robot: robotId.value } : {}) } })) ?? null
  trying.value = false
}
/** "Kitchen Counter" in the middle of a sentence; an AC and a TV stay as they are. */
const inside = (name: string) => name.replace(/\p{Lu}\p{Ll}+/gu, (w) => w.toLowerCase())
const isIt = (name: string, how: string) => `${/[^s]s$/.test(name) ? 'Are' : 'Is'} the ${inside(name)} ${how}?`
/** Sentences about this very house. */
const examples = computed(() => {
  const list = home.value?.devices.filter((d) => d.on) ?? []
  const out: string[] = []
  const light = list.filter((d) => d.kind === 'light')
  const room = home.value?.rooms.find((r) => light.filter((d) => d.room === r).length > 1) ?? home.value?.rooms.find((r) => light.some((d) => d.room === r))
  if (room) out.push(`Turn on the ${inside(room)} lights`)
  if (light[0]) out.push(`Turn off the ${inside(light[0].name)}`)
  const dims = light.findLast((d) => d.dims)
  if (dims) out.push(`Dim the ${inside(dims.name)} to 30 percent`)
  const other = list.find((d) => d.kind === 'switch' || d.kind === 'fan')
  if (other) out.push(isIt(other.name, 'on'))
  const cover = home.value?.devices.find((d) => d.kind === 'cover')
  if (cover) out.push(isIt(cover.name, 'open'))
  return [...new Set(out), 'Turn off all the lights']
})
</script>

<template>
  <div v-if="home && settings">
    <PageHeader title="Smart home" subtitle="Say &quot;turn on the kitchen lights&quot; and your robot does it, through Home Assistant. It knows your devices, what they are and which room they are in." />

    <div class="grid items-start gap-6 lg:grid-cols-2">
      <!-- Connecting -->
      <Card v-if="!home.connected || changing" class="gap-5 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><House class="size-5" /></span>
          <div>
            <h2 class="text-lg font-extrabold">Connect Home Assistant</h2>
            <p class="text-sm text-muted-foreground">You do this once. Your devices and rooms are then found by themselves.</p>
          </div>
        </div>
        <form class="space-y-5" @submit.prevent="connect">
          <Field label="Its address" hint="The one you open Home Assistant at. Its number works best." for="home-url">
            <Input id="home-url" v-model="form.url" placeholder="http://192.168.1.50:8123" maxlength="300" autocapitalize="off" autocomplete="off" spellcheck="false" inputmode="url" />
          </Field>
          <Field label="Access token" :hint="home.connected && form.url.trim() === home.url ? 'One is saved. Paste a new one to replace it.' : 'A long password that Home Assistant makes for you. It is kept on this server.'" for="home-token">
            <SecretInput id="home-token" v-model="form.token" maxlength="2000" :placeholder="home.connected ? '•••••••• (saved)' : ''" />
          </Field>
          <p v-if="problem" role="alert" class="flex gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"><TriangleAlert class="mt-0.5 size-4 shrink-0" /> {{ problem }}</p>
          <div class="flex flex-wrap justify-end gap-2">
            <Button v-if="changing" type="button" variant="ghost" @click="changing = false">Cancel</Button>
            <Button type="submit" :disabled="busy === 'connect' || !form.url.trim() || (!form.token.trim() && !home.connected)"><LoaderCircle v-if="busy === 'connect'" class="animate-spin" /><House v-else /> Connect</Button>
          </div>
        </form>
      </Card>
      <Card v-if="!home.connected || changing" class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><KeyRound class="size-5 text-primary" /> Making an access token</h2>
        <ol class="list-decimal space-y-2 pl-5 text-sm">
          <li>Open Home Assistant and click your name at the bottom left.</li>
          <li>Open the <b>Security</b> tab. <a v-if="tokenPage" :href="tokenPage" target="_blank" rel="noopener noreferrer" class="font-semibold text-primary">Open it now <ExternalLink class="inline size-3.5" /></a></li>
          <li>Scroll down to <b>Long-lived access tokens</b> and click <b>Create token</b>. Call it "Pico-Bot".</li>
          <li>Copy the token at once, because it is shown only this one time, and paste it here.</li>
        </ol>
        <p class="text-sm text-muted-foreground">The token can do what the person who made it can do. If you would rather keep that small, make a separate user for the robot in Home Assistant, not an administrator, and make the token there.</p>
      </Card>

      <!-- Connected -->
      <template v-if="home.connected && !changing">
        <Card class="gap-4 px-6">
          <div class="flex items-center gap-3">
            <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><House class="size-5" /></span>
            <div class="min-w-0">
              <h2 class="text-lg font-extrabold">Home Assistant</h2>
              <p class="truncate text-sm text-muted-foreground">{{ home.name ? `${home.name}, ` : '' }}{{ home.url }}</p>
            </div>
          </div>
          <p v-if="home.trouble" role="alert" class="flex gap-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"><TriangleAlert class="mt-0.5 size-4 shrink-0" /> <span>{{ home.trouble.message }} It tries again by itself. ({{ ago(home.trouble.since) }})</span></p>
          <dl class="grid grid-cols-3 gap-2 text-center">
            <div class="rounded-2xl bg-muted/50 px-2 py-3"><dd class="text-2xl font-extrabold">{{ home.devices.length }}</dd><dt class="text-xs text-muted-foreground">devices to switch</dt></div>
            <div class="rounded-2xl bg-muted/50 px-2 py-3"><dd class="text-2xl font-extrabold">{{ home.sensors }}</dd><dt class="text-xs text-muted-foreground">sensors to ask about</dt></div>
            <div class="rounded-2xl bg-muted/50 px-2 py-3"><dd class="text-2xl font-extrabold">{{ home.rooms.length }}</dd><dt class="text-xs text-muted-foreground">rooms</dt></div>
          </dl>
          <p class="text-sm text-muted-foreground">The list was renewed {{ ago(home.at) }}. That happens every ten minutes, and when you name something new.</p>
          <div class="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" :disabled="busy === 'refresh'" @click="lookNow"><RefreshCw :class="busy === 'refresh' && 'animate-spin'" /> Look for new devices</Button>
            <Button variant="outline" size="sm" @click="change"><Pencil /> Change address or token</Button>
            <Button variant="ghost" size="sm" @click="disconnect"><Unplug /> Disconnect</Button>
          </div>
        </Card>

        <Card class="gap-4 px-6">
          <div>
            <h2 class="flex items-center gap-2 text-lg font-extrabold"><Send class="size-5 text-primary" /> Try a sentence</h2>
            <p class="text-sm text-muted-foreground">See what it would do. Nothing is switched from here.</p>
          </div>
          <form class="flex gap-2" @submit.prevent="tryIt()">
            <Input v-model="phrase" placeholder="Turn on the kitchen lights" aria-label="A sentence to try" maxlength="300" />
            <Button type="submit" :disabled="trying || !phrase.trim()" aria-label="Try"><LoaderCircle v-if="trying" class="animate-spin" /><Send v-else /></Button>
          </form>
          <div v-if="tried" role="status" class="rounded-2xl bg-muted/60 px-4 py-3 text-sm">
            <template v-if="tried.command">
              <p class="font-bold"><Sparkles class="mr-1 inline size-4 text-primary" />{{ tried.title }}</p>
              <p v-if="tried.say" class="mt-1">“{{ tried.say }}”</p>
            </template>
            <p v-else class="text-muted-foreground">{{ tried.note }}</p>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button v-for="e in examples" :key="e" type="button" class="rounded-full border bg-background/60 px-2.5 py-1 text-left text-sm font-semibold transition hover:border-primary hover:text-primary" @click="tryIt(e)">“{{ e }}”</button>
          </div>
        </Card>

        <!-- What it may use -->
        <Card class="gap-4 px-6 lg:col-span-2">
          <div class="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 class="flex items-center gap-2 text-lg font-extrabold"><ToggleRight class="size-5 text-primary" /> What it may use</h2>
              <p class="text-sm text-muted-foreground">{{ count }} of {{ home.devices.length }} are on. What is off is never switched, but you can still ask whether it is on or open.</p>
            </div>
            <Segmented v-model="by" :options="[{ value: 'room', label: 'By room' }, { value: 'kind', label: 'By kind' }]" size="sm" />
          </div>
          <p class="flex gap-2 rounded-2xl bg-warn/10 px-4 py-3 text-sm"><ShieldAlert class="mt-0.5 size-4 shrink-0 text-warn-text" /> <span>Locks, garage doors, gates, water valves and alarms start switched off. They are marked with a shield.</span></p>
          <div class="relative max-w-md">
            <Search class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input v-model="find" type="search" class="pl-9" placeholder="Find a device or a room" aria-label="Find a device" />
          </div>
          <p v-if="!groups.length" class="rounded-2xl border border-dashed px-5 py-6 text-sm text-muted-foreground">{{ find ? `Nothing is called “${find}”.` : 'Home Assistant has no lights, plugs or other devices yet.' }}</p>
          <div class="columns-1 gap-4 md:columns-2 xl:columns-3">
            <section v-for="g in groups" :key="g.name" class="mb-4 break-inside-avoid rounded-2xl border bg-background/40 px-4 py-3" :class="g.devices.length > LONG && 'mt-4 [column-span:all]'">
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-extrabold">{{ g.name }}</h3>
                <button v-if="g.devices.some((d) => d.on || !d.careful)" type="button" class="py-1 text-xs font-bold text-primary" :aria-label="`${g.devices.some((d) => d.on) ? 'Switch off' : 'Switch on'}: everything under ${g.name}`" @click="allow(g.devices.some((d) => d.on) ? g.devices : g.devices.filter((d) => !d.careful), !g.devices.some((d) => d.on))">{{ g.devices.some((d) => d.on) ? 'All off' : 'All on' }}</button>
              </div>
              <p v-if="g.name === NO_ROOM" class="text-xs text-muted-foreground">Give these a room (an "area") in Home Assistant, and "the lights in the kitchen" includes them.</p>
              <ul :class="g.devices.length > LONG ? 'gap-8 md:columns-2 xl:columns-3' : 'divide-y'">
                <li v-for="d in shown(g)" :key="d.id" class="flex break-inside-avoid items-center justify-between gap-3 py-2.5">
                  <div class="min-w-0">
                    <p class="text-sm font-semibold break-words"><ShieldAlert v-if="d.careful" class="mr-1 inline size-3.5 text-warn-text" aria-label="Keeps your home safe" />{{ d.name }}</p>
                    <p class="text-xs break-words text-muted-foreground">{{ by === 'room' ? kindOf(d.kind) : d.room ?? NO_ROOM }}<template v-if="d.aliases.length">, also “{{ d.aliases.join('”, “') }}”</template></p>
                  </div>
                  <Switch :model-value="d.on" :aria-label="`May use ${d.name}`" @update:model-value="(on: boolean) => allow([d], on)" />
                </li>
              </ul>
              <button v-if="shown(g).length < g.devices.length" type="button" class="py-1 text-sm font-bold text-primary" @click="opened.push(g.name)">Show all {{ g.devices.length }}</button>
            </section>
          </div>
        </Card>
      </template>

      <Card class="gap-4 px-6">
        <h2 class="text-lg font-extrabold">How it picks the right one</h2>
        <ul class="list-disc space-y-2 pl-5 text-sm">
          <li>“Turn on the <b>kitchen light</b>” is about every light in the kitchen, unless one is called exactly “Kitchen light”.</li>
          <li>“Turn on the <b>kitchen counter light</b>” is about that one alone.</li>
          <li>“Turn on the <b>lights</b>” is about the room the robot stands in. Its room is set on its own page.</li>
          <li>If two fit, it asks you which one.</li>
          <li>Afterwards “and the hallway”, “a bit brighter” or “turn them off again” work too.</li>
        </ul>
        <p class="text-sm text-muted-foreground">Names and rooms come from Home Assistant. If it doesn't understand what you call something, add that name there: open the device's settings, then Voice assistants, then Aliases.</p>
      </Card>

      <Card class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Sparkles class="size-5 text-primary" /> With the AI</h2>
        <p class="text-sm text-muted-foreground">Everything on this page works without the AI. With it, your robot also understands “it's too dark in the kitchen”.</p>
        <Field label="The AI knows your devices" hint="The names and rooms of what it may use are sent along with your conversations. The token never is." inline>
          <Switch :model-value="settings.home.ai" aria-label="The AI knows your devices" @update:model-value="(ai: boolean) => save('home', { ai }, true)" />
        </Field>
        <p class="text-sm text-muted-foreground">Locks, garage doors, gates and alarms only ever listen to your own plain words, never to the AI.</p>
        <p class="text-sm">Want it the other way round, with Home Assistant making your robot speak? <NuxtLink to="/integrations#other-systems" class="font-semibold text-primary">Other systems</NuxtLink></p>
      </Card>
    </div>
  </div>
  <PageLoading v-else />
</template>
