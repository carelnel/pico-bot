<script setup lang="ts">
import { ChevronRight, CircleAlert, CircleCheck, CloudUpload, Folder, FolderUp, HardDrive, LoaderCircle, LockKeyhole, Search } from '@lucide/vue'
import type { CloudService, CopiesState, CopyFile, PlaceKind } from '~~/shared/backup'
import { cloudAddress, cloudServices, placeKinds, serviceOf } from '~~/shared/backup'
import { ago } from '~/lib/time'

/** Copies of the daily backup on a network drive, in a cloud folder or on another disk, and back from there. */
const emit = defineEmits<{ restore: [copy: { name: string; from: string }]; changed: [] }>()
const state = ref<CopiesState | null>(null)
const files = ref<CopyFile[] | null>(null)
const editing = ref(false)
const busy = ref('')

async function load() {
  state.value = (await $fetch<CopiesState>('/api/backup/copies').catch(() => null)) ?? state.value
}
onMounted(load)

// --- the form ---
const form = reactive({ kind: 'smb' as PlaceKind, address: '', share: '', folder: '', user: '', password: '', lock: '' })
const service = ref<CloudService>('nextcloud')
const cloud = computed(() => cloudServices.find((s) => s.key === service.value)!)
/** Whether copies are to be locked. The password itself is only asked for when it is new. */
const lockIt = ref(false)
const kindOf = (key: PlaceKind) => placeKinds.find((k) => k.key === key)!
const typed = computed(() => ({
  kind: form.kind, share: form.kind === 'smb' ? form.share : '', folder: form.folder, user: form.kind === 'folder' ? '' : form.user, password: form.kind === 'folder' ? '' : form.password,
  address: form.kind === 'webdav' ? cloudAddress(service.value, form.address, form.user) : form.address.trim(),
  // Left out: whatever it was locked with stays.
  ...(lockIt.value ? (form.lock ? { lock: form.lock } : {}) : { lock: '' }),
}))
const keepsLock = computed(() => Boolean(state.value?.place?.locked))
const ready = computed(() => Boolean(typed.value.address) && (form.kind !== 'smb' || Boolean(form.share)) && (!lockIt.value || form.lock.length >= 6 || (keepsLock.value && !form.lock)))

function edit() {
  const p = state.value?.place
  Object.assign(form, p ? { kind: p.kind, address: p.address, share: p.share, folder: p.folder, user: p.user } : { kind: 'smb', address: '', share: '', folder: 'Pico-Bot', user: '' }, { password: '', lock: '' })
  if (p?.kind === 'webdav') {
    service.value = serviceOf(p.address)
    if (service.value === 'nextcloud') form.address = p.address.replace(/\/remote\.php\/.*$/, '')
  }
  lockIt.value = p ? p.locked : false
  shares.value = null
  folders.value = null
  editing.value = true
  if (form.kind === 'folder') findFolders()
}
function choose(kind: PlaceKind) {
  if (form.kind === kind) return
  Object.assign(form, { kind, address: '', share: '', password: '' })
  shares.value = null
  folders.value = null
  if (kind === 'folder') findFolders()
}

// --- looking around there, so nothing has to be typed that the server can find ---
const shares = ref<string[] | null>(null)
const folders = ref<string[] | null>(null)
/** The folder whose folders are shown. */
const inside = ref('')
const ask = (what: 'shares' | 'folders', at = '') => api<string[]>('/api/backup/copies/offers', { method: 'POST', body: { ...typed.value, what, inside: at } })
async function findShares() {
  busy.value = 'shares'
  const r = await ask('shares')
  busy.value = ''
  if (!r) return
  shares.value = r
  if (!r.includes(form.share)) form.share = r.length === 1 ? r[0]! : ''
}
async function findFolders(at = '') {
  busy.value = 'folders'
  const r = await ask('folders', at)
  busy.value = ''
  if (!r) return
  inside.value = at
  folders.value = r
}
const join = (name: string) => [inside.value, name].filter(Boolean).join('/')
const up = computed(() => inside.value.split('/').slice(0, -1).join('/'))
function enter(path: string) {
  form.folder = path
  findFolders(path)
}

async function save() {
  busy.value = 'save'
  const r = await api<CopiesState>('/api/backup/copies', { method: 'PUT', body: typed.value })
  busy.value = ''
  if (!r) return
  state.value = r
  editing.value = false
  files.value = null
  useToast().good('A backup has arrived there. From now on that happens every day.')
  await useSettings().load()
  emit('changed')
}
async function copyNow() {
  busy.value = 'now'
  const r = await api<CopiesState>('/api/backup/copies/now', { method: 'POST' })
  busy.value = ''
  if (!r) return
  state.value = r
  files.value = null
  if (r.error) useToast().bad(r.error)
  else useToast().good('Copied.')
  emit('changed')
}
async function stop() {
  if (!(await confirmIt({ title: 'Stop copying backups there?', text: 'The copies that are there stay there. The daily backup on the server itself goes on.', yes: 'Stop copying' }))) return
  const r = await api<CopiesState>('/api/backup/copies', { method: 'DELETE' })
  if (r) state.value = r
  files.value = null
}
async function show() {
  busy.value = 'list'
  files.value = (await api<CopyFile[]>('/api/backup/copies/list')) ?? null
  busy.value = ''
}
const dayOf = (name: string) => new Date(`${/\d{4}-\d{2}-\d{2}/.exec(name)![0]}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const where = computed(() => {
  const p = state.value?.place
  if (!p) return ''
  const machine = p.kind === 'smb' ? `${p.share} on ${p.address.replace(/^[\\/]+/, '')}` : p.kind === 'webdav' ? p.address.replace(/^https?:\/\//, '').split('/')[0]! : p.address
  return p.folder ? `${machine}, folder ${p.folder}` : machine
})
</script>

<template>
  <Card v-if="state" class="gap-4 px-6">
    <h2 class="flex items-center gap-2 text-lg font-extrabold"><CloudUpload class="size-5 text-primary" /> Backups somewhere else</h2>

    <template v-if="state.place && !editing">
      <div class="flex items-start gap-3 rounded-2xl bg-background/40 px-4 py-3">
        <component :is="state.error ? CircleAlert : CircleCheck" class="mt-0.5 size-5 shrink-0" :class="state.error ? 'text-warn-text' : 'text-good'" />
        <div class="min-w-0">
          <p class="font-bold break-words">{{ where }}</p>
          <p v-if="state.error" class="text-sm">The last copy didn't get there. {{ state.error }} It tries again every hour.</p>
          <p class="text-sm text-muted-foreground">{{ state.lastAt ? `Last copy ${ago(state.lastAt)}.` : 'No copy has arrived yet.' }} {{ state.place.locked ? 'Copies are locked with your password.' : 'Copies are not locked.' }}</p>
          <p v-if="state.note" class="mt-1 text-sm text-warn-text">{{ state.note }}</p>
        </div>
      </div>
      <div class="flex flex-wrap gap-2">
        <Button class="rounded-xl" :disabled="busy === 'now'" @click="copyNow"><LoaderCircle v-if="busy === 'now'" class="animate-spin" /><CloudUpload v-else /> Copy now</Button>
        <Button variant="outline" class="rounded-xl" :disabled="busy === 'list'" @click="show"><LoaderCircle v-if="busy === 'list'" class="animate-spin" /> See the copies</Button>
        <Button variant="ghost" class="rounded-xl" @click="edit">Change</Button>
        <Button variant="ghost" class="rounded-xl" @click="stop">Stop</Button>
      </div>
      <p v-if="files && !files.length" class="text-sm text-muted-foreground">There are no copies there now.</p>
      <ul v-else-if="files" class="max-h-56 space-y-1 overflow-auto text-sm">
        <li v-for="f in files" :key="f.name" class="flex items-center justify-between gap-2 rounded-lg bg-background/40 px-3 py-1.5">
          <span>{{ dayOf(f.name) }} <span class="text-xs text-muted-foreground">{{ Math.max(1, Math.round(f.bytes / 1024)) }} KB</span></span>
          <button type="button" class="py-1 font-semibold text-primary" @click="emit('restore', { name: f.name, from: dayOf(f.name) })">Put back…</button>
        </li>
      </ul>
    </template>

    <template v-else-if="!editing">
      <p class="text-sm text-muted-foreground">The daily backups are on the same server as everything else, so they are gone if its disk breaks. Let it put a copy of each on a network drive, in a cloud folder or on another disk.</p>
      <Button class="self-start rounded-xl" @click="edit"><CloudUpload /> Choose a place</Button>
    </template>

    <form v-else class="space-y-4" @submit.prevent="save">
      <div class="grid gap-2" role="radiogroup" aria-label="Where to">
        <button v-for="k in placeKinds" :key="k.key" type="button" role="radio" :aria-checked="form.kind === k.key" class="flex items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors" :class="form.kind === k.key ? 'border-primary bg-primary/10' : 'bg-background/40 hover:border-primary/50'" @click="choose(k.key)">
          <component :is="k.key === 'webdav' ? CloudUpload : k.key === 'smb' ? HardDrive : Folder" class="mt-0.5 size-5 shrink-0 text-primary" />
          <span><span class="block text-sm font-bold">{{ k.label }}</span><span class="block text-xs text-muted-foreground">{{ kindOf(k.key).about }}</span></span>
        </button>
      </div>

      <template v-if="form.kind === 'smb'">
        <Field label="The machine" hint="Its name or IP address on your network."><Input v-model="form.address" placeholder="192.168.1.20 or nas.local" autocapitalize="none" spellcheck="false" /></Field>
        <div class="grid gap-3 sm:grid-cols-2">
          <Field label="User name"><Input v-model="form.user" autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
          <Field label="Password"><Input v-model="form.password" type="password" autocomplete="off" :placeholder="state.place?.passwordSet ? 'As it was' : ''" /></Field>
        </div>
        <Button type="button" variant="outline" class="rounded-xl" :disabled="!form.address.trim() || busy === 'shares'" @click="findShares"><LoaderCircle v-if="busy === 'shares'" class="animate-spin" /><Search v-else /> Look what it shares</Button>
        <p v-if="shares && !shares.length" class="text-sm text-muted-foreground">It answers, but shares no folders with this user.</p>
        <Field v-else-if="shares" label="Shared folder"><Select v-model="form.share"><option value="" disabled>Choose one</option><option v-for="s in shares" :key="s" :value="s">{{ s }}</option></Select></Field>
        <p v-else-if="form.share" class="text-sm">Shared folder: <strong>{{ form.share }}</strong></p>
      </template>

      <template v-else-if="form.kind === 'webdav'">
        <Field label="Which cloud"><Select v-model="service"><option v-for="s in cloudServices" :key="s.key" :value="s.key">{{ s.label }}</option></Select></Field>
        <Field v-if="cloud.ask" :label="cloud.ask"><Input v-model="form.address" :placeholder="cloud.placeholder" inputmode="url" autocapitalize="none" spellcheck="false" /></Field>
        <div class="grid gap-3 sm:grid-cols-2">
          <Field label="User name"><Input v-model="form.user" autocomplete="off" autocapitalize="none" spellcheck="false" /></Field>
          <Field :label="service === 'other' ? 'Password' : 'App password'"><Input v-model="form.password" type="password" autocomplete="off" :placeholder="state.place?.passwordSet ? 'As it was' : ''" /></Field>
        </div>
        <p class="text-xs text-muted-foreground">{{ cloud.help }}</p>
      </template>

      <template v-else>
        <Field v-if="folders?.length" label="Drives the server has"><Select v-model="form.address"><option value="" disabled>Choose one</option><option v-for="f in folders" :key="f" :value="f">{{ f }}</option></Select></Field>
        <template v-else>
          <p v-if="folders" class="text-sm text-muted-foreground">No drive is connected under /mnt or /media right now. On Proxmox, add one to the container as a mount point first. If yours is there, type its path.</p>
          <Field label="Folder on the server"><Input v-model="form.address" placeholder="/mnt/backups" autocapitalize="none" spellcheck="false" /></Field>
        </template>
      </template>

      <div v-if="form.kind !== 'smb' || form.share" class="space-y-2">
        <Field label="Folder in there" hint="Made when it doesn't exist yet. Leave it empty to put them right at the top."><Input v-model="form.folder" placeholder="Pico-Bot" /></Field>
        <template v-if="form.kind !== 'folder'">
          <button v-if="!folders" type="button" class="inline-flex items-center gap-1.5 text-sm font-semibold text-primary disabled:opacity-50" :disabled="busy === 'folders' || !typed.address" @click="findFolders()"><LoaderCircle v-if="busy === 'folders'" class="size-4 animate-spin" /><Folder v-else class="size-4" /> Pick one that is there</button>
          <ul v-else class="max-h-48 overflow-auto rounded-xl border text-sm">
            <li v-if="inside"><button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-accent" @click="enter(up)"><FolderUp class="size-4 text-primary" /> Up one folder</button></li>
            <li v-for="f in folders" :key="f"><button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-accent" @click="enter(join(f))"><Folder class="size-4 shrink-0 text-primary" /><span class="flex-1 truncate">{{ f }}</span><ChevronRight class="size-4 text-muted-foreground" /></button></li>
            <li v-if="!folders.length" class="px-3 py-2 text-muted-foreground">No folders in here.</li>
          </ul>
        </template>
      </div>

      <div class="space-y-3 rounded-2xl border px-4 py-3">
        <label class="flex items-start gap-3">
          <Switch v-model="lockIt" aria-label="Lock the copies with a password" />
          <span><span class="flex items-center gap-1.5 text-sm font-bold"><LockKeyhole class="size-4" /> Lock the copies with a password</span><span class="block text-xs text-muted-foreground">A backup holds your AI key, so a good idea for a cloud. This server remembers the password; you need it to restore on a new one. Without it a locked copy can't be opened by anybody.</span></span>
        </label>
        <Field v-if="lockIt" :label="keepsLock ? 'New password' : 'Password'" :hint="keepsLock ? 'Leave it empty to keep the one you have.' : 'At least six characters. Write it down somewhere else.'"><Input v-model="form.lock" type="password" autocomplete="new-password" /></Field>
      </div>

      <div class="flex flex-wrap gap-2">
        <Button type="submit" class="rounded-xl" :disabled="!ready || busy === 'save'"><LoaderCircle v-if="busy === 'save'" class="animate-spin" /><CloudUpload v-else /> {{ busy === 'save' ? 'Sending one there…' : 'Try it and save' }}</Button>
        <Button type="button" variant="ghost" class="rounded-xl" @click="editing = false">Cancel</Button>
      </div>
    </form>
  </Card>
</template>
