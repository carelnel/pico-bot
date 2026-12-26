<script setup lang="ts">
// The pictures a robot can put on its face: add one, show it, take it away.
import { Eye, Image, Pencil, Trash2 } from '@lucide/vue'
import type { PictureInfo } from '~~/shared/picture'
import type { Command } from '~~/shared/protocol'
import { usePictures } from '~/lib/pictures'

const props = defineProps<{ robotId: string | null }>()
const { pictures, refresh } = usePictures()
const { robots, refresh: look } = useRobots()
// Whether a picture is on its face now decides if there is one to take away.
usePoll(look, 3000)
const robot = computed(() => robots.value?.find((r) => r.id === props.robotId) ?? null)
const able = computed(() => Boolean(robot.value?.capabilities?.panels))
const on = computed(() => (robot.value?.online && robot.value.state.expression === 'picture' ? robot.value.state.picture : null))

const picked = ref('')
const one = computed(() => pictures.value?.find((p) => p.id === picked.value) ?? pictures.value?.[0] ?? null)
const seconds = ref(0)
const lengths = [{ value: 0, label: 'Until I take it away' }, { value: 30, label: '30 seconds' }, { value: 300, label: '5 minutes' }]
const sending = ref(false)
async function send(command: Command, done: string) {
  if (!robot.value) return
  sending.value = true
  const ok = await api(`/api/robots/${robot.value.id}/commands`, { method: 'POST', body: command })
  sending.value = false
  if (ok) useToast().good(done)
}
const show = (p: PictureInfo) => send({ type: 'picture', on: true, picture: p.id, name: p.name, ...(seconds.value ? { seconds: seconds.value } : {}) }, `${p.name} is on its way to ${robot.value?.name}'s face.`)

async function added(p: PictureInfo) {
  await refresh()
  picked.value = p.id
}
const naming = ref<string | null>(null)
async function rename() {
  if (!one.value || !naming.value?.trim()) return
  if (await api(`/api/pictures/${one.value.id}`, { method: 'PATCH', body: { name: naming.value.trim() } })) {
    naming.value = null
    await refresh()
  }
}
async function remove(p: PictureInfo) {
  if (!(await confirmIt({ title: `Delete ${p.name}?`, text: 'It goes from the library of every robot.', yes: 'Delete', danger: true }))) return
  if (await api(`/api/pictures/${p.id}`, { method: 'DELETE' })) await refresh()
}
watch(one, () => (naming.value = null))
</script>

<template>
  <Card class="gap-5 px-6">
    <div class="flex flex-wrap items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><Image class="size-5" /></span>
      <div class="min-w-40 flex-1">
        <h2 class="text-lg font-extrabold">A picture on its face <SharedMark /></h2>
        <p class="text-sm text-muted-foreground">Your company's logo for a demo, or a photo. It fills the round screen.</p>
      </div>
      <PictureAdd v-if="pictures?.length" @added="added" />
    </div>
    <div v-if="pictures && !pictures.length" class="flex flex-col items-center gap-3 rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
      <p>No pictures yet. Choose one from this device: you can move and zoom it to fit.</p>
      <PictureAdd @added="added" />
    </div>
    <template v-else-if="one">
      <div class="flex flex-wrap gap-3" role="radiogroup" aria-label="Your pictures">
        <button v-for="p in pictures" :key="p.id" type="button" role="radio" :aria-checked="one.id === p.id" class="flex w-20 flex-col items-center gap-1 text-center" @click="picked = p.id">
          <span class="block size-20 overflow-hidden rounded-full border-2" :class="one.id === p.id && 'border-primary ring-2 ring-primary/30'"><PictureFace :id="p.id" :label="p.name" /></span>
          <span class="w-full truncate text-xs font-semibold">{{ p.name }}</span>
        </button>
      </div>
      <div class="space-y-3 rounded-2xl border bg-background/40 p-4">
        <form v-if="naming !== null" class="flex flex-wrap gap-2" @submit.prevent="rename">
          <Input v-model="naming" maxlength="40" class="min-w-40 flex-1" aria-label="Name of the picture" />
          <Button type="submit" size="sm">Save the name</Button>
          <Button type="button" size="sm" variant="ghost" @click="naming = null">Cancel</Button>
        </form>
        <div v-else class="flex flex-wrap items-center gap-2">
          <p class="min-w-40 flex-1 font-extrabold">{{ one.name }}</p>
          <Button size="sm" variant="ghost" @click="naming = one.name"><Pencil /> Rename</Button>
          <Button size="sm" variant="ghost" @click="remove(one)"><Trash2 /> Delete</Button>
        </div>
        <template v-if="able">
          <Segmented v-model="seconds" size="sm" :options="lengths" aria-label="How long it shows the picture" />
          <div class="flex flex-wrap gap-2">
            <Button :disabled="sending" @click="show(one)"><Eye /> Show it on {{ robot?.name }}</Button>
            <Button v-if="on" variant="secondary" :disabled="sending" @click="send({ type: 'picture', on: false }, 'Its eyes are back.')">Take it away</Button>
          </div>
          <p class="text-xs text-muted-foreground">Or say "show {{ /\b(logo|picture|photo|image)\b/i.test(one.name) ? `the ${one.name.toLowerCase()}` : `the picture of ${one.name.toLowerCase()}` }}". A touch on its head brings the eyes back. For your show, choose it on <NuxtLink to="/demo" class="font-semibold text-primary hover:underline">Demo mode</NuxtLink>.</p>
        </template>
        <p v-else-if="robot" class="text-sm text-muted-foreground">{{ robot.name }} needs a newer version of its own software before it can show pictures. The update card on its page has it.</p>
      </div>
    </template>
  </Card>
</template>
