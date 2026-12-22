<script setup lang="ts">
import { BarChart3, CircleAlert, CircleCheck, CircleMinus, CircleX, Download, Eraser, ExternalLink, Gift, KeyRound, RefreshCw, Server, Stethoscope, TerminalSquare, Upload } from '@lucide/vue'
import { releases } from '~~/shared/whatsnew'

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
const stateTone = { good: 'text-good', warn: 'text-warn', bad: 'text-destructive', off: 'text-muted-foreground' }

// Backup
const restoring = ref(false)
const picker = ref<HTMLInputElement | null>(null)
async function restore(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  if (!confirm(`Put back "${file.name}"? Your settings, robots, reminders, lists and notes are replaced by what is in the file.`)) return
  restoring.value = true
  try {
    const r = await api<{ rows: number }>('/api/backup', { method: 'POST', body: JSON.parse(await file.text()) })
    if (r) {
      useToast().good('Backup restored.')
      await useSettings().load()
      await checkUp()
    }
  } catch {
    useToast().bad('That file is not a Pico-Bot backup.')
  }
  restoring.value = false
  if (picker.value) picker.value.value = ''
}

// Password
const auth = ref<{ passwordSet: boolean; signedIn: boolean; notifyKey: string | null } | null>(null)
const current = ref('')
const next = ref('')
const loadAuth = async () => (auth.value = (await api<typeof auth.value>('/api/auth')) ?? null)
onMounted(loadAuth)
async function setPassword(remove = false) {
  const r = await api<{ passwordSet: boolean }>('/api/auth/password', { method: 'PUT', body: { current: current.value, next: remove ? '' : next.value } })
  if (!r) return
  current.value = ''
  next.value = ''
  useState('auth').value = null
  useToast().good(r.passwordSet ? 'Password set. Other browsers will be asked for it.' : 'Password removed.')
  await loadAuth()
}
async function signOut() {
  await api('/api/auth/logout', { method: 'POST' })
  useState('auth').value = null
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
  if (!confirm(what === 'all' ? 'Clear all history: conversations, the list of commands, and old alerts? Reminders, lists and notes stay.' : 'Clear every conversation? The AI also forgets what you were just talking about.')) return
  const r = await api<{ removed: number }>(`/api/history?what=${what}`, { method: 'DELETE' })
  if (r) useToast().good(`Cleared ${r.removed} ${r.removed === 1 ? 'entry' : 'entries'}.`)
}
</script>

<template>
  <div>
    <PageHeader eyebrow="System" title="About this server" :subtitle="`Pico-Bot ${version}`" />
    <div class="grid gap-6 lg:grid-cols-2">
      <Card class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Server class="size-5 text-primary" /> Services</h2>
        <div class="flex items-center gap-3 rounded-xl bg-background/40 px-4 py-3">
          <CircleCheck class="size-5 text-good" />
          <div><p class="font-bold">Portal and robot API</p><p class="text-xs text-muted-foreground">Version {{ health?.version ?? version }}</p></div>
        </div>
        <div class="flex items-center gap-3 rounded-xl bg-background/40 px-4 py-3">
          <component :is="health?.speech ? CircleCheck : CircleAlert" class="size-5" :class="health?.speech ? 'text-good' : 'text-warn'" />
          <div><p class="font-bold">Speech (Whisper + Piper)</p><p class="text-xs text-muted-foreground">{{ health === null ? 'checking…' : health.speech ? 'Running' : 'Not answering: see the Voice page' }}</p></div>
        </div>
        <p class="text-xs text-muted-foreground">Robots find this server on UDP port 41234 and talk to it over HTTP on the portal's port.</p>
      </Card>
      <Card class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><RefreshCw class="size-5 text-primary" /> Updating</h2>
        <p class="text-sm text-muted-foreground">On the server (your Proxmox container), as root:</p>
        <div class="space-y-2">
          <div v-for="[cmd, what] in commands" :key="cmd" class="rounded-xl bg-[#0d1117] px-4 py-2.5">
            <code class="flex items-center gap-2 font-mono text-sm text-[#7ee787]"><TerminalSquare class="size-4" />{{ cmd }}</code>
            <p class="mt-0.5 text-xs text-[#8b949e]">{{ what }}</p>
          </div>
        </div>
        <a href="https://github.com/carelnel/pico-bot/releases" target="_blank" rel="noopener" class="flex items-center gap-2 text-sm font-semibold text-primary"><ExternalLink class="size-4" /> Releases on GitHub</a>
      </Card>

      <Card class="gap-4 px-6">
        <div class="flex items-center justify-between gap-3">
          <h2 class="flex items-center gap-2 text-lg font-extrabold"><Stethoscope class="size-5 text-primary" /> Check-up</h2>
          <Button variant="outline" size="sm" :disabled="checking" @click="checkUp"><RefreshCw :class="checking && 'animate-spin'" /> Check again</Button>
        </div>
        <p v-if="!checks" class="text-sm text-muted-foreground">Checking…</p>
        <div v-else class="space-y-1.5">
          <component :is="c.to ? resolveComponent('NuxtLink') : 'div'" v-for="c in checks" :key="c.key" :to="c.to" class="flex items-start gap-3 rounded-xl bg-background/40 px-4 py-2.5" :class="c.to && 'transition hover:bg-muted/60'">
            <component :is="stateIcon[c.state]" class="mt-0.5 size-5 shrink-0" :class="stateTone[c.state]" />
            <div class="min-w-0"><p class="font-bold">{{ c.label }}</p><p class="text-xs text-muted-foreground">{{ c.detail }}</p></div>
          </component>
        </div>
      </Card>

      <Card class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Download class="size-5 text-primary" /> Backup</h2>
        <p class="text-sm text-muted-foreground">
          One file with your settings, your robots (so they stay paired), reminders, lists, notes, calendar and the personalities you wrote.
          It holds your AI key, so keep it somewhere safe. History and your Spotify sign-in are left out.
        </p>
        <div class="flex flex-wrap gap-2">
          <Button as-child class="rounded-xl"><a href="/api/backup" download><Download /> Download a backup</a></Button>
          <Button variant="outline" class="rounded-xl" :disabled="restoring" @click="picker?.click()"><Upload /> Restore from a file</Button>
          <input ref="picker" type="file" accept="application/json,.json" class="hidden" @change="restore" />
        </div>
        <h3 class="flex items-center gap-2 pt-2 font-extrabold"><Eraser class="size-4 text-primary" /> History</h3>
        <p class="text-sm text-muted-foreground">Conversations are kept so you can look back, and so the AI remembers what you were just talking about.</p>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" @click="clearHistory('conversations')">Clear conversations</Button>
          <Button variant="outline" size="sm" @click="clearHistory('all')">Clear all history</Button>
        </div>
      </Card>

      <Card class="gap-4 px-6">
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

      <Card class="gap-4 px-6">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><BarChart3 class="size-5 text-primary" /> In numbers</h2>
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

      <Card class="gap-4 px-6 lg:col-span-2">
        <h2 class="flex items-center gap-2 text-lg font-extrabold"><Gift class="size-5 text-primary" /> What's new</h2>
        <div class="grid gap-5 md:grid-cols-3">
          <div v-for="r in releases" :key="r.version" class="space-y-2">
            <p class="text-xs font-bold tracking-wide text-primary uppercase">{{ r.version }}</p>
            <p class="font-extrabold">{{ r.title }}</p>
            <ul class="space-y-1.5 text-sm text-muted-foreground">
              <li v-for="i in r.items" :key="i.what">{{ i.what }} <NuxtLink v-if="i.to" :to="i.to" class="font-semibold whitespace-nowrap text-primary">Open</NuxtLink></li>
            </ul>
            <p v-if="r.note" class="rounded-xl bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{{ r.note }}</p>
          </div>
        </div>
      </Card>
    </div>
  </div>
</template>
