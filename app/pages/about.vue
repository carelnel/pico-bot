<script setup lang="ts">
import { LoaderCircle, Sparkles, BarChart3, CircleAlert, CircleCheck, CircleMinus, CircleX, Download, Eraser, ExternalLink, Gift, KeyRound, RefreshCw, Server, Stethoscope, TerminalSquare, Upload } from '@lucide/vue'
import { releases } from '~~/shared/whatsnew'
import { NuxtLink } from '#components'
import type { BackupSource } from '~/components/system/BackupRestore.vue'
import type { Auth } from '~/composables/useAuth'

const olderShown = ref(false)

const tabs = [
  { key: 'health', label: 'Health' },
  { key: 'updates', label: 'Updates' },
  { key: 'backup', label: 'Backup & history' },
  { key: 'access', label: 'Password & guests' },
]
const tab = usePageTabs(tabs)

const version = useRuntimeConfig().public.version
const health = ref<{ ok: boolean; version: string; speech: boolean } | null>(null)
onMounted(async () => (health.value = await $fetch<typeof health.value>('/api/health').catch(() => null)))
const commands = [
  ['update', 'Install the newest release (keeps your robots and settings, backs them up first)'],
  ['pico-bot rollback', 'Go back to the version before the last update'],
  ['pico-bot status', 'Installed and newest version, and whether everything is running'],
  ['pico-bot logs', 'Follow what the portal and speech service are doing'],
  ['pico-bot sim', 'Start a pretend robot, to try pairing and commands without hardware'],
  ['pico-bot password-reset', 'Forget the portal\'s password, if you set one and lost it'],
]

// Check-up
interface Check { key: string; label: string; state: 'good' | 'warn' | 'bad' | 'off'; detail: string; to?: string }
const checks = ref<Check[] | null>(null)
const checking = ref(false)
async function checkUp() {
  checking.value = true
  checks.value = (await api<{ checks: Check[] }>('/api/checkup'))?.checks ?? null
  checking.value = false
}
onMounted(checkUp)
const stateIcon = { good: CircleCheck, warn: CircleAlert, bad: CircleX, off: CircleMinus }
const stateTone = { good: 'text-good', warn: 'text-warn-text', bad: 'text-destructive', off: 'text-muted-foreground' }

// Looking after itself: updates, backups, what it tells you about.
const { settings, save } = useSettings()
const { updates, refresh: refreshUpdates } = useUpdates()
onMounted(refreshUpdates)
async function setSystem(patch: Record<string, unknown>) {
  await save('system', patch, true)
  refreshUpdates()
}
const looking = ref(false)
const looked = ref('')
async function lookForRelease() {
  looking.value = true
  const r = await api<{ version: string }>('/api/system/release', { method: 'POST' })
  await refreshUpdates()
  looking.value = false
  if (r) looked.value = updates.value?.release ? '' : `You have the newest version (${version}).`
}
const serverUpdate = ref<{ asked: boolean; log: string } | null>(null)
const updatingServer = ref(false)
async function updateServer() {
  if (!(await confirmIt({ title: 'Update the server now?', text: 'It downloads the newest version, backs up your data and restarts. The portal is away for a minute or two.', yes: 'Update' }))) return
  if (!(await api('/api/system/update', { method: 'POST' }))) return
  updatingServer.value = true
  // The page keeps asking until the server is back with another version.
  const timer = setInterval(async () => {
    serverUpdate.value = (await $fetch<{ asked: boolean; log: string }>('/api/system/update').catch(() => null)) ?? serverUpdate.value
    const h = await $fetch<{ version: string }>('/api/health').catch(() => null)
    if (h && h.version !== version) { clearInterval(timer); location.reload() }
  }, 4000)
  setTimeout(() => { clearInterval(timer); updatingServer.value = false }, 10 * 60_000)
}
interface BackupFile { name: string; bytes: number; madeAt: string }
const backups = ref<BackupFile[]>([])
const loadBackups = async () => (backups.value = (await $fetch<BackupFile[]>('/api/backup/list').catch(() => null)) ?? [])
onMounted(loadBackups)
async function backupNow() {
  if (await api('/api/backup/now', { method: 'POST' })) { useToast().good('Backed up.'); loadBackups() }
}
const hoursOfDay = Array.from({ length: 24 }, (_, h) => h)

// Putting a backup back, whole or in part: from a file, from this server, or from the place copies go to.
const picker = ref<HTMLInputElement | null>(null)
const restoring = ref<BackupSource | null>(null)
async function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try {
    restoring.value = { title: `“${file.name}”`, body: { data: JSON.parse(await file.text()) } }
  } catch {
    useToast().bad('That file is not a Pico-Bot backup.')
  }
}
const backupDay = (madeAt: string) => new Date(madeAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

// Password
const auth = ref<Auth | null>(null)
const current = ref('')
const next = ref('')
const loadAuth = async () => (auth.value = (await api<typeof auth.value>('/api/auth')) ?? null)
onMounted(loadAuth)
async function setPassword(remove = false) {
  const r = await api<{ passwordSet: boolean }>('/api/auth/password', { method: 'PUT', body: { current: current.value, next: remove ? '' : next.value } })
  if (!r) return
  current.value = ''
  next.value = ''
  useAuth().value = null
  useToast().good(r.passwordSet ? 'Password set. Other browsers will be asked for it.' : 'Password removed.')
  await loadAuth()
}
async function signOut() {
  await api('/api/auth/logout', { method: 'POST' })
  useAuth().value = null
  await navigateTo('/login')
}

// Fun numbers
interface Stats { days: number; conversations: number; conversationsWeek: number; words: number; timers: number; alarms: number; reminders: number; pats: number; songs: number; faces: number; listItems: number; chattiestHourUtc: number | null; asked: { heard: string; n: number }[] }
const stats = ref<Stats | null>(null)
onMounted(async () => (stats.value = (await $fetch<Stats>('/api/stats').catch(() => null))))
const chattiest = computed(() => {
  if (stats.value?.chattiestHourUtc === null || stats.value?.chattiestHourUtc === undefined) return null
  const d = new Date()
  d.setUTCHours(stats.value.chattiestHourUtc, 0, 0, 0)
  return d.toLocaleTimeString([], { hour: 'numeric', timeZone: useSettings().settings.value?.clock.timeZone || undefined })
})
const numbers = computed(() => {
  const s = stats.value
  if (!s) return []
  return [
    [s.days, s.days === 1 ? 'day together' : 'days together'],
    [s.conversations, 'things you said to it'],
    [s.words, 'words it said back'],
    [s.timers, 'timers'],
    [s.alarms + s.reminders, 'alarms and reminders'],
    [s.pats, 'pats on the head'],
    [s.songs, 'songs and stations played'],
    [s.listItems, 'things on your lists'],
  ] as [number, string][]
})

// History
async function clearHistory(what: 'conversations' | 'all') {
  if (!(await confirmIt(what === 'all' ? { title: 'Clear all history?', text: 'Conversations, the list of commands and old alerts are removed. Reminders, lists and notes stay.', yes: 'Clear it all', danger: true } : { title: 'Clear every conversation?', text: 'The AI also forgets what you were just talking about.', yes: 'Clear them', danger: true }))) return
  const r = await api<{ removed: number }>(`/api/history?what=${what}`, { method: 'DELETE' })
  if (r) useToast().good(`Cleared ${r.removed} ${r.removed === 1 ? 'entry' : 'entries'}.`)
}
</script>

<template>
  <div>
    <PageHeader title="System" :subtitle="`Pico-Bot ${version}. Updates, a check-up of everything, backups and the portal password.`" plain />
    <PageTabs v-model="tab" :tabs="tabs" />
    <div class="grid gap-6 lg:grid-cols-2">
      <Card v-show="tab === 'health'" data-tab="health" class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Server class="size-5 text-primary" /> Services</h2>
        <div class="flex items-center gap-3 rounded-xl bg-background/40 px-4 py-3">
          <CircleCheck class="size-5 text-good" />
          <div><p class="font-bold">Portal and robot API</p><p class="text-xs text-muted-foreground">Version {{ health?.version ?? version }}</p></div>
        </div>
        <div class="flex items-center gap-3 rounded-xl bg-background/40 px-4 py-3">
          <component :is="health?.speech ? CircleCheck : CircleAlert" class="size-5" :class="health?.speech ? 'text-good' : 'text-warn-text'" />
          <div><p class="font-bold">Speech (Whisper + Piper)</p><p class="text-xs text-muted-foreground">{{ health === null ? 'checking…' : health.speech ? 'Running' : 'Not answering: see the Voice page' }}</p></div>
        </div>
        <p class="text-xs text-muted-foreground">Robots find this server on UDP port 41234 and talk to it over HTTP on the portal's port.</p>
      </Card>
      <Card v-if="settings" v-show="tab === 'updates'" data-tab="updates" class="gap-4 px-6 lg:col-span-2">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Sparkles class="size-5 text-primary" /> Staying up to date</h2>
        <div class="grid gap-5 lg:grid-cols-2">
          <div class="space-y-3">
            <p class="text-sm font-bold">This server</p>
            <div v-if="updates?.release" class="rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3">
              <p class="font-bold">Version {{ updates.release.version }} is out</p>
              <p class="text-sm text-muted-foreground">You have {{ version }}. <a :href="updates.release.url" target="_blank" rel="noopener" class="font-semibold text-primary">What changed</a></p>
              <div v-if="updatingServer" class="mt-3">
                <p class="flex items-center gap-2 text-sm font-semibold"><LoaderCircle class="size-4 animate-spin" /> Updating. This page reloads when the server is back.</p>
                <pre v-if="serverUpdate?.log" class="mt-2 max-h-40 overflow-auto rounded-lg bg-[#0d1117] p-2 font-mono text-[11px] whitespace-pre-wrap text-[#c9d1d9]">{{ serverUpdate.log.split('\n').slice(-12).join('\n') }}</pre>
              </div>
              <Button v-else-if="updates.canSelfUpdate" class="mt-3" size="sm" @click="updateServer"><Download /> Update the server now</Button>
              <p v-else class="mt-2 text-sm text-muted-foreground">On the server, as root, run <code class="rounded bg-[#0d1117] px-1.5 py-0.5 font-mono text-[#7ee787]">pico-bot update</code>. From that version on, this becomes a button here.</p>
            </div>
            <p v-else class="flex items-center gap-2 rounded-2xl bg-background/40 px-4 py-3 text-sm"><CircleCheck class="size-5 text-good" /> {{ looked || `Version ${version}. No newer one is known.` }}</p>
            <div class="flex flex-wrap items-center gap-3">
              <Button variant="outline" size="sm" :disabled="looking" @click="lookForRelease"><RefreshCw :class="looking ? 'animate-spin' : ''" /> Look for a newer version</Button>
              <label class="flex items-center gap-2 text-sm"><Switch aria-label="Look for a newer version once a day" :model-value="settings.system.checkReleases" @update:model-value="(v: boolean) => setSystem({ checkReleases: v })" /> Look once a day</label>
            </div>
            <p class="text-xs text-muted-foreground">Looking asks GitHub for the newest release; nothing about you is sent.</p>
          </div>
          <div class="space-y-3">
            <p class="text-sm font-bold">Your robots</p>
            <div v-for="r in updates?.robots ?? []" :key="r.id" class="flex items-center gap-2 rounded-2xl bg-background/40 px-4 py-2.5 text-sm">
              <component :is="r.state === 'current' || r.state === 'sim' ? CircleCheck : CircleAlert" class="size-5" :class="r.state === 'current' || r.state === 'sim' ? 'text-good' : 'text-warn-text'" />
              <span class="flex-1"><b>{{ r.name }}</b> runs {{ r.firmware ?? 'an unknown version' }}{{ r.state === 'wifi' ? `; ${updates!.firmware} is ready` : r.state === 'cable' ? `; ${updates!.firmware} needs a cable once` : '' }}</span>
              <NuxtLink v-if="r.state === 'wifi' || r.state === 'cable'" :to="`/robots/${r.id}`" class="font-semibold text-primary">Update</NuxtLink>
            </div>
            <p v-if="!updates?.robots.length" class="text-sm text-muted-foreground">No robots paired yet.</p>
            <div class="flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3">
              <Switch aria-label="Robots update themselves" :model-value="settings.system.autoUpdate" @update:model-value="(v: boolean) => setSystem({ autoUpdate: v })" />
              <div class="min-w-40 flex-1"><p class="text-sm font-bold">Robots update themselves</p><p class="text-xs text-muted-foreground">At night, when a newer version is on this server and nobody is using the robot.</p></div>
              <Select :model-value="settings.system.updateHour" class="w-28" aria-label="Hour of the night to update" :disabled="!settings.system.autoUpdate" @update:model-value="(v: unknown) => setSystem({ updateHour: Number(v) })"><option v-for="h in hoursOfDay" :key="h" :value="h">{{ String(h).padStart(2, '0') }}:00</option></Select>
            </div>
          </div>
        </div>
        <div class="grid gap-3 border-t pt-4 sm:grid-cols-3">
          <label v-for="[key, label, hint] in [['weeklyRecap', 'Weekly recap', 'On Monday morning: last week in a sentence.'], ['cheerBadges', 'Cheer for badges', 'A little dance when a badge is earned.'], ['tellProblems', 'Own up to crashes', 'It says so once, when it had to restart after a crash.']] as const" :key="key" class="flex items-start gap-3 rounded-2xl bg-background/40 px-4 py-3">
            <Switch :aria-label="label" :model-value="settings.system[key]" @update:model-value="(v: boolean) => setSystem({ [key]: v })" />
            <span><span class="block text-sm font-bold">{{ label }}</span><span class="text-xs text-muted-foreground">{{ hint }}</span></span>
          </label>
        </div>
      </Card>

      <Card v-show="tab === 'updates'" data-tab="updates" class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><RefreshCw class="size-5 text-primary" /> On the server itself</h2>
        <p class="text-sm text-muted-foreground">On the server (your Proxmox container), as root:</p>
        <div class="space-y-2">
          <div v-for="[cmd, what] in commands" :key="cmd" class="rounded-xl bg-[#0d1117] px-4 py-2.5">
            <code class="flex items-center gap-2 font-mono text-sm text-[#7ee787]"><TerminalSquare class="size-4" />{{ cmd }}</code>
            <p class="mt-0.5 text-xs text-[#8b949e]">{{ what }}</p>
          </div>
        </div>
        <a href="https://github.com/carelnel/pico-bot/releases" target="_blank" rel="noopener" class="flex items-center gap-2 text-sm font-semibold text-primary"><ExternalLink class="size-4" /> Releases on GitHub</a>
      </Card>

      <Card v-show="tab === 'health'" data-tab="health" class="gap-4 px-6">
        <div class="flex items-center justify-between gap-3">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Stethoscope class="size-5 text-primary" /> Check-up</h2>
          <Button variant="outline" size="sm" :disabled="checking" @click="checkUp"><RefreshCw :class="checking && 'animate-spin'" /> Check again</Button>
        </div>
        <p v-if="!checks" class="text-sm text-muted-foreground">Checking…</p>
        <div v-else class="space-y-1.5">
          <component :is="c.to ? NuxtLink : 'div'" v-for="c in checks" :key="c.key" :to="c.to" class="flex items-start gap-3 rounded-xl bg-background/40 px-4 py-2.5" :class="c.to && 'transition hover:bg-muted/60'">
            <component :is="stateIcon[c.state]" class="mt-0.5 size-5 shrink-0" :class="stateTone[c.state]" />
            <div class="min-w-0"><p class="font-bold">{{ c.label }}</p><p class="text-xs text-muted-foreground">{{ c.detail }}</p></div>
          </component>
        </div>
      </Card>

      <Card v-show="tab === 'backup'" data-tab="backup" class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Download class="size-5 text-primary" /> Backup</h2>
        <p class="text-sm text-muted-foreground">
          One file with your settings, your robots (so they stay paired), reminders, lists, notes, calendar and the personalities you wrote.
          It holds your AI key, so keep it somewhere safe. History and your Spotify sign-in are left out. You can put back all of it, or one part.
        </p>
        <div class="flex flex-wrap gap-2">
          <Button as-child class="rounded-xl"><a href="/api/backup" download><Download /> Download a backup</a></Button>
          <Button variant="outline" class="rounded-xl" @click="picker?.click()"><Upload /> Restore from a file</Button>
          <input ref="picker" type="file" accept="application/json,.json" class="hidden" @change="pickFile" />
        </div>
        <div v-if="settings" class="rounded-2xl border px-4 py-3">
          <div class="flex flex-wrap items-center gap-3">
            <Switch aria-label="A backup every day" :model-value="settings.system.autoBackup" @update:model-value="(v: boolean) => setSystem({ autoBackup: v })" />
            <div class="min-w-40 flex-1"><p class="text-sm font-bold">A backup every day</p><p class="text-xs text-muted-foreground">Kept on the server, in its data folder under <code class="font-mono">backups</code>. The newest {{ settings.system.keepBackups }} stay.</p></div>
            <Button variant="ghost" size="sm" @click="backupNow">Back up now</Button>
          </div>
          <ul v-if="backups.length" class="mt-3 max-h-40 space-y-1 overflow-auto text-sm">
            <li v-for="b in backups" :key="b.name" class="flex items-center justify-between gap-2 rounded-lg bg-background/40 px-3 py-1.5">
              <span>{{ backupDay(b.madeAt) }} <span class="text-xs text-muted-foreground">{{ Math.round(b.bytes / 1024) }} KB</span></span>
              <span class="flex shrink-0 gap-4">
                <button type="button" class="py-1 font-semibold text-primary" @click="restoring = { title: `the backup of ${backupDay(b.madeAt)}`, body: { file: b.name } }">Put back…</button>
                <a :href="`/api/backup/file?name=${b.name}`" download class="py-1 font-semibold text-primary">Download</a>
              </span>
            </li>
          </ul>
        </div>
        <h3 class="flex items-center gap-2 pt-2 font-extrabold"><Eraser class="size-4 text-primary" /> History</h3>
        <p class="text-sm text-muted-foreground">Conversations are kept so you can look back, and so the AI remembers what you were just talking about.</p>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" @click="clearHistory('conversations')">Clear conversations</Button>
          <Button variant="outline" size="sm" @click="clearHistory('all')">Clear all history</Button>
        </div>
      </Card>

      <BackupElsewhere v-show="tab === 'backup'" id="backups-somewhere-else" data-tab="backup" @restore="(c) => (restoring = { title: `the copy of ${c.from}`, body: { copy: c.name } })" @changed="() => (loadBackups(), checkUp())" />

      <Card v-show="tab === 'access'" data-tab="access" class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><KeyRound class="size-5 text-primary" /> Portal password</h2>
        <p class="text-sm text-muted-foreground">
          <template v-if="auth?.passwordSet">A password is set: each browser is asked for it once. Robots are never asked.</template>
          <template v-else>None is set, so anyone on your home network can open this portal. That is fine at home; set one if you share the network.</template>
        </p>
        <form class="space-y-3" @submit.prevent="setPassword()">
          <Field v-if="auth?.passwordSet" label="Current password" for="pw-current"><Input id="pw-current" v-model="current" type="password" autocomplete="current-password" /></Field>
          <Field :label="auth?.passwordSet ? 'New password' : 'Password'" hint="At least six characters." for="pw-next"><Input id="pw-next" v-model="next" type="password" autocomplete="new-password" /></Field>
          <div class="flex flex-wrap gap-2">
            <Button type="submit" class="rounded-xl" :disabled="next.length < 6 || (auth?.passwordSet && !current)">{{ auth?.passwordSet ? 'Change it' : 'Set a password' }}</Button>
            <Button v-if="auth?.passwordSet" type="button" variant="outline" class="rounded-xl" :disabled="!current" @click="setPassword(true)">Remove it</Button>
            <Button v-if="auth?.passwordSet" type="button" variant="ghost" class="rounded-xl" @click="signOut">Sign out</Button>
          </div>
        </form>
        <div v-if="auth?.notifyKey" class="rounded-xl bg-muted/60 px-4 py-3 text-sm">
          <p class="font-bold">For other systems and calendar apps</p>
          <p class="mt-1 text-muted-foreground">They can't sign in, so add this key to the address: <code class="font-mono break-all text-foreground">/api/notify?key={{ auth.notifyKey }}</code> and <code class="font-mono break-all text-foreground">/api/calendar/feed.ics?key={{ auth.notifyKey }}</code></p>
        </div>
      </Card>

      <GuestAccess v-show="tab === 'access'" id="guest-links" data-tab="access" :password-set="Boolean(auth?.passwordSet)" />

      <Card v-show="tab === 'health'" data-tab="health" class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><BarChart3 class="size-5 text-primary" /> In numbers <NuxtLink to="/stats" class="ml-auto text-sm font-semibold text-primary">Charts and badges</NuxtLink></h2>
        <p v-if="!stats" class="text-sm text-muted-foreground">Counting…</p>
        <template v-else>
          <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div v-for="[n, label] in numbers" :key="label" class="rounded-2xl bg-background/40 px-3 py-3 text-center">
              <p class="text-2xl font-extrabold text-primary tabular-nums">{{ n.toLocaleString() }}</p>
              <p class="text-xs text-muted-foreground">{{ label }}</p>
            </div>
          </div>
          <p v-if="chattiest" class="text-sm text-muted-foreground">You talk to it most around <strong class="text-foreground">{{ chattiest }}</strong>, and {{ stats.conversationsWeek }} time{{ stats.conversationsWeek === 1 ? '' : 's' }} in the last week.</p>
          <p v-if="stats.asked.length" class="text-sm text-muted-foreground">Asked most: <span v-for="(a, i) in stats.asked" :key="a.heard"><strong class="text-foreground">“{{ a.heard }}”</strong> ({{ a.n }}){{ i < stats.asked.length - 1 ? ', ' : '' }}</span></p>
        </template>
      </Card>

      <Card v-show="tab === 'updates'" data-tab="updates" class="gap-4 px-6 lg:col-span-2">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Gift class="size-5 text-primary" /> What's new</h2>
        <div class="grid gap-5 md:grid-cols-3">
          <div v-for="r in olderShown ? releases : releases.slice(0, 3)" :key="r.version" class="space-y-2">
            <p class="text-xs font-bold tracking-wide text-primary uppercase">{{ r.version }}</p>
            <p class="font-extrabold">{{ r.title }}</p>
            <ul class="space-y-1.5 text-sm text-muted-foreground">
              <li v-for="i in r.items" :key="i.what">{{ i.what }} <NuxtLink v-if="i.to" :to="i.to" class="font-semibold whitespace-nowrap text-primary">Open</NuxtLink></li>
            </ul>
            <p v-if="r.note" class="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{{ r.note }}</p>
          </div>
        </div>
        <!-- The whole history is a long read on a phone: the last three versions, and the rest when asked for. -->
        <Button v-if="releases.length > 3" variant="outline" size="sm" class="self-start rounded-full" :aria-expanded="olderShown" @click="olderShown = !olderShown">{{ olderShown ? 'Show only the latest' : `Show ${releases.length - 3} earlier versions` }}</Button>
      </Card>
    </div>
    <BackupRestore v-model="restoring" @restored="checkUp" />
  </div>
</template>
