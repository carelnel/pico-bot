<script setup lang="ts">
import { Check, Copy, LoaderCircle, QrCode, Share2, Trash2, UserPlus, Users } from '@lucide/vue'
import qrcode from 'qrcode-generator'
import type { GuestLink } from '~~/shared/guests'
import { guestSpans } from '~~/shared/guests'
import { ago } from '~/lib/time'

/** Links for people who may use Remote and nothing else. They need the portal to have a password. */
const props = defineProps<{ passwordSet: boolean }>()
type Link = GuestLink & { token: string }
const links = ref<Link[] | null>(null)
const load = async () => (links.value = (await $fetch<Link[]>('/api/guests').catch(() => null)) ?? links.value)
onMounted(load)
watch(() => props.passwordSet, load)

const { robots } = useRobots()
const adding = ref(false)
const busy = ref(false)
const form = reactive({ name: '', robots: [] as string[], day: false, own: false, days: 7 as number })
function add() {
  Object.assign(form, { name: '', robots: [], day: false, own: false, days: 7 })
  adding.value = true
}
async function make() {
  busy.value = true
  const r = await api<Link>('/api/guests', { method: 'POST', body: form })
  busy.value = false
  if (!r) return
  adding.value = false
  shown.value = r
  load()
}
async function remove(g: Link) {
  if (!(await confirmIt({ title: `Take back the link of ${g.name}?`, text: 'It stops working at once, also where it is open now.', yes: 'Take it back', danger: true }))) return
  if (await api(`/api/guests/${g.id}`, { method: 'DELETE' })) load()
}

// The secret sits behind the #, so it is never sent along with a page request and ends up in no log.
const address = (g: Link) => `${location.origin}/guest#${g.token}`
const shown = ref<Link | null>(null)
const showing = computed({ get: () => Boolean(shown.value), set: (o) => !o && (shown.value = null) })
const qr = computed(() => {
  if (!shown.value) return null
  const code = qrcode(0, 'M')
  code.addData(address(shown.value))
  code.make()
  const n = code.getModuleCount()
  let path = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`
  return { n, path }
})
const copied = ref(false)
const input = ref<HTMLInputElement>()
async function copy() {
  if (!shown.value) return
  // Browsers only hand out the clipboard on https. Without it, the old way still works.
  try {
    await navigator.clipboard.writeText(address(shown.value))
  } catch {
    input.value?.select()
    document.execCommand('copy')
  }
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}
const canShare = computed(() => import.meta.client && 'share' in navigator)
const share = () => navigator.share({ title: 'Remote for our robot', url: address(shown.value!) }).catch(() => {})

const until = (g: GuestLink) => (g.until ? `${Date.parse(g.until) < Date.now() ? 'ran out' : 'until'} ${new Date(g.until).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : 'until you take it back')
const which = (g: GuestLink) => (g.robots.length ? g.robots.map((id) => robots.value?.find((r) => r.id === id)?.name ?? 'a robot that is gone').join(', ') : 'every robot')
const extras = (g: GuestLink) => [g.day && 'may ask about your day', g.own && 'may use your own commands'].filter(Boolean).join(', ')
</script>

<template>
  <Card class="gap-4 px-6">
    <h2 class="flex items-center gap-2 text-lg font-extrabold"><Users class="size-5 text-primary" /> Guest links</h2>
    <p class="text-sm text-muted-foreground">For a housemate or a colleague: a link that opens Remote and nothing else. No settings, no history, and it keeps your calendar, reminders, lists and memories to itself.</p>
    <p v-if="!passwordSet" class="rounded-2xl bg-muted/60 px-4 py-3 text-sm">Set a portal password first. Without one, anybody on your network can open everything anyway.</p>
    <template v-else>
      <ul v-if="links?.length" class="space-y-2">
        <li v-for="g in links" :key="g.id" class="flex flex-wrap items-center gap-3 rounded-2xl bg-background/40 px-4 py-3">
          <div class="min-w-40 flex-1">
            <p class="font-bold">{{ g.name }}</p>
            <p class="text-xs text-muted-foreground">{{ which(g) }}, {{ until(g) }}<template v-if="extras(g)">; {{ extras(g) }}</template>. {{ g.lastUsed ? `Last used ${ago(g.lastUsed)}.` : 'Not opened yet.' }}</p>
          </div>
          <Button size="sm" variant="outline" class="rounded-xl" @click="shown = g"><QrCode /> Show the link</Button>
          <Button size="sm" variant="ghost" class="rounded-xl" :aria-label="`Take back the link of ${g.name}`" @click="remove(g)"><Trash2 /></Button>
        </li>
      </ul>
      <Button v-if="!adding" class="self-start rounded-xl" @click="add"><UserPlus /> Make a guest link</Button>
      <form v-else class="space-y-4 rounded-2xl border px-4 py-4" @submit.prevent="make">
        <Field label="Who is it for?"><Input v-model="form.name" placeholder="Housemate" maxlength="40" /></Field>
        <Field label="How long does it work?"><Segmented v-model="form.days" size="sm" :options="guestSpans.map((s) => ({ value: s.days as number, label: s.label }))" /></Field>
        <fieldset v-if="robots && robots.length > 1" class="space-y-1.5">
          <legend class="text-sm font-semibold">Which robots?</legend>
          <label v-for="r in robots" :key="r.id" class="flex items-center gap-3 py-1 text-sm"><input v-model="form.robots" type="checkbox" :value="r.id" class="size-5 accent-primary" /> {{ r.name }}</label>
          <p class="text-xs text-muted-foreground">Tick none for all of them.</p>
        </fieldset>
        <label class="flex items-start gap-3"><Switch v-model="form.day" aria-label="May ask about your day" /><span><span class="block text-sm font-bold">May ask about your day</span><span class="block text-xs text-muted-foreground">Your calendar, reminders, lists and what it remembers, by asking the robot. For somebody you share those with.</span></span></label>
        <label class="flex items-start gap-3"><Switch v-model="form.own" aria-label="May use your own commands" /><span><span class="block text-sm font-bold">May use your own commands</span><span class="block text-xs text-muted-foreground">The ones you taught it, and the lights and devices on the Smart home page. Locks, garage doors and alarms never.</span></span></label>
        <div class="flex flex-wrap gap-2">
          <Button type="submit" class="rounded-xl" :disabled="busy || !form.name.trim()"><LoaderCircle v-if="busy" class="animate-spin" /> Make the link</Button>
          <Button type="button" variant="ghost" class="rounded-xl" @click="adding = false">Cancel</Button>
        </div>
      </form>
    </template>

    <Dialog v-model:open="showing">
      <DialogContent v-if="shown && qr" class="max-w-md">
        <DialogHeader>
          <DialogTitle>Link for {{ shown.name }}</DialogTitle>
          <DialogDescription>Let them scan this, or send them the link. Whoever has it can use it, so take it back when you no longer need it.</DialogDescription>
        </DialogHeader>
        <svg :viewBox="`-3 -3 ${qr.n + 6} ${qr.n + 6}`" class="mx-auto w-56 rounded-2xl bg-white" role="img" aria-label="QR code of the link" shape-rendering="crispEdges"><path :d="qr.path" fill="#000" /></svg>
        <input ref="input" readonly :value="address(shown)" aria-label="The link" class="w-full rounded-xl border bg-background/50 px-3 py-2 font-mono text-xs" @focus="($event.target as HTMLInputElement).select()" />
        <div class="flex flex-wrap gap-2">
          <Button class="flex-1 rounded-xl" @click="copy"><Check v-if="copied" /><Copy v-else /> {{ copied ? 'Copied' : 'Copy the link' }}</Button>
          <Button v-if="canShare" variant="outline" class="flex-1 rounded-xl" @click="share"><Share2 /> Send it</Button>
        </div>
        <p class="text-xs text-muted-foreground">It works where this address works: normally only on your own network.</p>
      </DialogContent>
    </Dialog>
  </Card>
</template>
