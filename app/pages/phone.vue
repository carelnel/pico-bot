<script setup lang="ts">
import { BellRing, CircleAlert, Copy, ExternalLink, Send, Smartphone, SlidersHorizontal, Trash2 } from '@lucide/vue'
import { alertKinds } from '~~/shared/settings'
import type { AlertKind, Settings } from '~~/shared/settings'
import { ago } from '~/lib/time'
import { clone } from '~/lib/utils'

interface PhoneInfo {
  publicKey: string
  /** Whether a presence sensor sees someone; null when no robot has one. */
  home: boolean | null
  devices: { id: string; name: string; addedAt: string; lastAt: string | null; problem: string | null; endpoint: string }[]
  ntfy: { on: boolean; server: string; topic: string; hasToken: boolean; address: string; lastAt: string | null; problem: string | null }
}

const { settings, save } = useSettings()
const phone = ref<Settings['phone'] | null>(null)
watch(settings, (s) => s && !phone.value && (phone.value = clone(s.phone)), { immediate: true })
const changed = computed(() => Boolean(settings.value && phone.value && JSON.stringify(settings.value.phone) !== JSON.stringify(phone.value)))
async function saveAll() {
  return Boolean(phone.value && (await save('phone', phone.value)))
}
function pick(kind: AlertKind, on: boolean) {
  // In the order of the list, so that switching one off and on again is no change.
  phone.value!.kinds = alertKinds.map((k) => k.key).filter((k) => (k === kind ? on : phone.value!.kinds.includes(k)))
}

const info = ref<PhoneInfo | null>(null)
async function refresh() {
  info.value = (await $fetch<PhoneInfo>('/api/phone').catch(() => null)) ?? info.value
}
usePoll(refresh, 10_000)

// --- this browser -------------------------------------------------------------------------------------

const iphone = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const onHomeScreen = matchMedia('(display-mode: standalone)').matches
const able = window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const permission = ref(able ? Notification.permission : 'default')
const endpoint = ref<string | null>(null)
const mine = computed(() => info.value?.devices.find((d) => d.endpoint === endpoint.value))
const why = computed(() => {
  if (!window.isSecureContext) return 'insecure'
  if (iphone && !onHomeScreen) return 'homescreen'
  if (!able) return 'unable'
  return permission.value === 'denied' ? 'denied' : null
})
onMounted(async () => {
  if (!able) return
  const worker = await navigator.serviceWorker.getRegistration('/').catch(() => undefined)
  endpoint.value = (await worker?.pushManager.getSubscription())?.endpoint ?? null
})

function deviceName(): string {
  const ua = navigator.userAgent
  const what = /iPhone/.test(ua) ? 'iPhone' : iphone ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /Windows/.test(ua) ? 'Windows computer' : /Mac OS/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : 'Linux computer'
  const browser = /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Chrome|CriOS/.test(ua) ? 'Chrome' : 'Safari'
  return `${what}, ${browser}`
}
const bytes = (text: string) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => Boolean(a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]))

const busy = ref('')
async function switchOn() {
  if (!info.value) return
  busy.value = 'on'
  try {
    permission.value = await Notification.requestPermission()
    if (permission.value !== 'granted') return
    const worker = await navigator.serviceWorker.register('/phone-worker.js', { scope: '/' })
    await navigator.serviceWorker.ready
    const key = bytes(info.value.publicKey)
    // One made for another key (a server that was set up afresh) can't be used any more.
    let sub = await worker.pushManager.getSubscription()
    if (sub && !same(sub.options.applicationServerKey, key)) {
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    const { keys } = sub.toJSON()
    if (await api('/api/phone/devices', { method: 'POST', body: { name: deviceName(), endpoint: sub.endpoint, keys } })) {
      endpoint.value = sub.endpoint
      useToast().good('On. Send a test to see one arrive.')
    }
  } catch {
    useToast().bad('This browser would not switch notifications on. The ntfy app below works on any phone.')
  } finally {
    busy.value = ''
    await refresh()
  }
}
async function remove(id: string, name: string) {
  if (mine.value?.id === id) {
    const worker = await navigator.serviceWorker.getRegistration('/').catch(() => undefined)
    await (await worker?.pushManager.getSubscription())?.unsubscribe().catch(() => null)
    endpoint.value = null
  } else if (!(await confirmIt({ title: `Stop sending to ${name}?`, text: 'You can switch it on again from that phone or computer.', yes: 'Stop sending', danger: true }))) return
  await api(`/api/phone/devices/${id}`, { method: 'DELETE' })
  await refresh()
}
async function test(to: string) {
  busy.value = to
  if (await api('/api/phone/test', { method: 'POST', body: { to } })) useToast().good('Sent. It should be there in a moment.')
  busy.value = ''
  await refresh()
}

// --- the ntfy app ---------------------------------------------------------------------------------------

const more = ref<{ server: string; token: string; address: string } | null>(null)
watch(info, (i) => {
  if (i && !more.value) more.value = { server: i.ntfy.server, token: '', address: i.ntfy.address }
})
async function setNtfy(body: Record<string, unknown>) {
  const r = await api<PhoneInfo>('/api/phone/ntfy', { method: 'PUT', body })
  if (!r) return false
  info.value = r
  more.value = { server: r.ntfy.server, token: '', address: r.ntfy.address }
  return true
}
/** Switched on for the first time: the buttons go to the address the portal is open at now. */
const toggleNtfy = (on: boolean) => setNtfy({ on, ...(on && !info.value?.ntfy.address ? { address: location.origin } : {}) })
async function saveMore() {
  const { server, token, address } = more.value!
  if (await setNtfy({ server, address, ...(token ? { token } : {}) })) useToast().good('Saved.')
}
async function freshTopic() {
  if (await confirmIt({ title: 'Make a new secret topic?', text: 'The old one stops working at once. Subscribe to the new one in the ntfy app.', yes: 'Make a new one' })) await setNtfy({ newTopic: true })
}
const appLink = computed(() => {
  const n = info.value!.ntfy
  const server = new URL(n.server)
  return `ntfy://${server.host}/${n.topic}?display=${encodeURIComponent('My robot')}${server.protocol === 'http:' ? '&secure=false' : ''}`
})
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    useToast().good('Copied.')
  } catch {
    useToast().bad('The browser would not copy it. Select the text and copy it by hand.')
  }
}
/** For the Tailscale command: this portal's address in the home network. */
const httpAddress = location.origin.startsWith('http://') ? location.origin : 'http://192.168.1.50:8095'
const anyone = computed(() => Boolean(info.value && (info.value.devices.length || info.value.ntfy.on)))
</script>

<template>
  <div v-if="phone && info">
    <PageHeader title="Phone alerts" subtitle="When you are out, your robot's reminders, alarms and meetings come to your phone. It works while the robot is switched off, too.">
      <SaveBar :changed="changed" :save="saveAll" :undo="() => settings && (phone = clone(settings.phone))" />
    </PageHeader>

    <div class="grid items-start gap-6 xl:grid-cols-2">
      <!-- This browser -->
      <Card class="gap-4 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Smartphone class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-extrabold">This phone or computer</h2>
            <p class="text-sm text-muted-foreground">Notifications straight from your server. Nobody on the way can read them.</p>
          </div>
        </div>

        <div v-if="mine" class="rounded-xl border border-good/40 bg-good/10 px-4 py-3 text-sm font-medium">Notifications are on here.</div>
        <template v-else-if="!why">
          <Button class="self-start" :disabled="busy === 'on'" @click="switchOn"><BellRing /> Switch on here</Button>
          <p class="text-xs text-muted-foreground">Do this on every phone or computer that should get them. Your browser will ask if it may show notifications.</p>
        </template>
        <div v-else class="space-y-2 rounded-xl border bg-background/40 px-4 py-3 text-sm">
          <template v-if="why === 'insecure'">
            <p class="font-bold">This needs a secure (https) address.</p>
            <p class="text-muted-foreground">You have the portal open at a plain http address, and browsers don't allow notifications there. The ntfy app works right away. If you use Tailscale, this command on that machine gives the portal a secure address that only your own devices can open:</p>
            <div class="flex items-center gap-2">
              <code class="min-w-0 flex-1 rounded-lg bg-muted px-3 py-2 text-xs break-all">tailscale serve --bg --https=8443 {{ httpAddress }}</code>
              <Button variant="ghost" size="icon-sm" aria-label="Copy the command" @click="copy(`tailscale serve --bg --https=8443 ${httpAddress}`)"><Copy /></Button>
            </div>
          </template>
          <template v-else-if="why === 'homescreen'">
            <p class="font-bold">On an iPhone or iPad, put the portal on your home screen first.</p>
            <p class="text-muted-foreground">In Safari, tap the share button and choose “Add to Home Screen”. Open Pico-Bot from there, come back to this page and switch it on.</p>
          </template>
          <template v-else-if="why === 'denied'">
            <p class="font-bold">Notifications are blocked for this site.</p>
            <p class="text-muted-foreground">Allow them in the browser's settings for this address, then open this page again.</p>
          </template>
          <p v-else class="text-muted-foreground">This browser can't get notifications from a website. Try another browser, or use the ntfy app.</p>
        </div>

        <ul v-if="info.devices.length" class="divide-y">
          <li v-for="d in info.devices" :key="d.id" class="flex flex-wrap items-center gap-2 py-3 first:pt-0 last:pb-0">
            <div class="min-w-40 flex-1">
              <p class="text-sm font-bold">{{ d.name }} <Badge v-if="d.id === mine?.id">This one</Badge></p>
              <p v-if="d.problem" class="flex items-center gap-1 text-xs font-medium text-warn-text"><CircleAlert class="size-3.5 shrink-0" /> The last one didn't arrive: {{ d.problem }}.</p>
              <p v-else class="text-xs text-muted-foreground">{{ d.lastAt ? `Last one ${ago(d.lastAt)}` : 'Nothing sent yet' }}</p>
            </div>
            <Button variant="outline" size="sm" :disabled="busy === d.id" @click="test(d.id)"><Send /> Send a test</Button>
            <Button variant="ghost" size="icon-sm" :aria-label="`Stop sending to ${d.name}`" @click="remove(d.id, d.name)"><Trash2 /></Button>
          </li>
        </ul>
      </Card>

      <!-- ntfy -->
      <Card class="gap-4 px-6">
        <div class="flex items-center gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><BellRing class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-extrabold">The ntfy app</h2>
            <p class="text-sm text-muted-foreground">A free app that shows messages. Works on any phone, without an https address.</p>
          </div>
          <Switch :model-value="info.ntfy.on" aria-label="Send through the ntfy app" @update:model-value="toggleNtfy" />
        </div>
        <template v-if="info.ntfy.on">
          <ol class="list-decimal space-y-3 pl-5 text-sm">
            <li>
              Install ntfy on your phone:
              <a href="https://play.google.com/store/apps/details?id=io.heckel.ntfy" target="_blank" rel="noopener" class="font-semibold text-primary hover:underline">Android</a> or
              <a href="https://apps.apple.com/us/app/ntfy/id1625396347" target="_blank" rel="noopener" class="font-semibold text-primary hover:underline">iPhone</a>.
            </li>
            <li class="space-y-2">
              <span>On an Android phone with this page open, tap the button. Otherwise press + in the app and type this topic:</span>
              <div class="flex items-center gap-2">
                <code class="min-w-0 flex-1 rounded-lg bg-muted px-3 py-2 text-xs break-all">{{ info.ntfy.topic }}</code>
                <Button variant="ghost" size="icon-sm" aria-label="Copy the topic" @click="copy(info.ntfy.topic)"><Copy /></Button>
              </div>
              <Button as="a" :href="appLink" variant="outline" size="sm"><ExternalLink /> Open in the ntfy app</Button>
            </li>
            <li class="space-y-2"><p>See if one arrives:</p><Button variant="outline" size="sm" :disabled="busy === 'ntfy'" @click="test('ntfy')"><Send /> Send a test</Button></li>
          </ol>
          <p v-if="info.ntfy.problem" class="flex items-center gap-1 text-xs font-medium text-warn-text"><CircleAlert class="size-3.5 shrink-0" /> The last one didn't arrive: {{ info.ntfy.problem }}.</p>
          <p v-else-if="info.ntfy.lastAt" class="text-xs text-muted-foreground">Last one {{ ago(info.ntfy.lastAt) }}.</p>
          <p class="text-xs text-muted-foreground">The words pass through {{ info.ntfy.server.replace(/^https?:\/\//, '') }}, which could read them. Anyone who knows the topic can too, so keep it to yourself.</p>
          <details v-if="more" class="rounded-xl border bg-background/40 px-4 py-3 text-sm">
            <summary class="cursor-pointer font-bold">More settings</summary>
            <form class="mt-4 space-y-4" @submit.prevent="saveMore">
              <Field label="This portal's address, as your phone reaches it" hint="For the “Again in 10 minutes” button. At home the usual address works; when you are out it needs one that does too, such as Tailscale's."><Input v-model="more.address" type="url" placeholder="http://192.168.1.50:8095" /></Field>
              <Field label="ntfy server" hint="Only if you run one of your own."><Input v-model="more.server" type="url" /></Field>
              <Field label="Access token" :hint="info.ntfy.hasToken ? 'One is saved. Type another to replace it.' : 'Only if that server asks for one.'"><Input v-model="more.token" type="password" autocomplete="off" /></Field>
              <div class="flex flex-wrap gap-2">
                <Button type="submit" size="sm">Save these</Button>
                <Button type="button" variant="ghost" size="sm" @click="freshTopic">New secret topic</Button>
              </div>
            </form>
          </details>
        </template>
      </Card>

      <!-- What and when -->
      <Card class="gap-5 px-6 xl:col-span-2">
        <div class="flex items-center gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><SlidersHorizontal class="size-5" /></span>
          <div class="min-w-0 flex-1">
            <h2 class="text-lg font-extrabold">What and when</h2>
            <p class="text-sm text-muted-foreground">{{ anyone ? 'For all your phones together.' : 'These count once a phone is switched on above.' }}</p>
          </div>
        </div>
        <div>
          <Segmented v-model="phone.when" :options="[{ value: 'out', label: 'When I\'m out' }, { value: 'always', label: 'Always' }]" aria-label="When to send" />
          <p class="mt-2 text-xs text-muted-foreground">
            <template v-if="phone.when === 'always'">Your phone gets them as well as your robot, also when you are sitting next to it.</template>
            <template v-else-if="info.home === null">Out means that no presence sensor sees anyone. No robot that is on has such a sensor, so for now everything below is sent.</template>
            <template v-else>Out means that no presence sensor sees anyone. {{ info.home ? 'Someone is there now, so nothing would be sent.' : 'Nobody is there now, so it would be sent.' }}</template>
          </p>
        </div>
        <div class="grid gap-x-10 gap-y-4 md:grid-cols-2">
          <Field v-for="k in alertKinds" :key="k.key" :label="k.label" :hint="k.blurb" inline>
            <Switch :model-value="phone.kinds.includes(k.key)" :aria-label="`${k.label} on your phone`" @update:model-value="pick(k.key, $event)" />
          </Field>
        </div>
        <p class="text-xs text-muted-foreground">Do not disturb and mute are about the robot. For quiet on your phone, use the phone's own do not disturb.</p>
      </Card>
    </div>
  </div>
  <PageLoading v-else />
</template>
