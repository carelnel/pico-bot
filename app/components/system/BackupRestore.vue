<script setup lang="ts">
import { LoaderCircle, LockKeyhole, Upload } from '@lucide/vue'
import type { BackupLook, BackupPart } from '~~/shared/backup'
import { backupParts } from '~~/shared/backup'

/** Putting a backup back, whole or in part: what is in it, a tick for each part, and its password when it is locked. */
export interface BackupSource { title: string; body: { file: string } | { copy: string } | { data: unknown } }
const source = defineModel<BackupSource | null>({ required: true })
const emit = defineEmits<{ restored: [] }>()
const open = computed({ get: () => Boolean(source.value), set: (o) => !o && (source.value = null) })

const look = ref<BackupLook | null>(null)
const locked = ref(false)
const password = ref('')
const wrong = ref('')
const busy = ref(false)
const picked = ref<BackupPart[]>([])
const aboutPart = (key: BackupPart) => backupParts.find((p) => p.key === key)!
const all = computed(() => Boolean(look.value) && picked.value.length === look.value!.parts.length)

async function see() {
  if (!source.value) return
  busy.value = true
  wrong.value = ''
  try {
    look.value = await $fetch<BackupLook>('/api/backup/look', { method: 'POST', body: { ...source.value.body, password: password.value } })
    picked.value = look.value.parts.map((p) => p.key)
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode === 423) {
      if (locked.value) wrong.value = errorText(error)
      locked.value = true
    } else wrong.value = errorText(error)
  }
  busy.value = false
}
watch(source, (s) => {
  look.value = null
  locked.value = false
  password.value = ''
  wrong.value = ''
  if (s) see()
}, { immediate: true })

const toggle = (key: BackupPart, on: boolean) => (picked.value = on ? [...picked.value, key] : picked.value.filter((k) => k !== key))
async function restore() {
  if (!source.value) return
  busy.value = true
  const r = await api('/api/backup/restore', { method: 'POST', body: { ...source.value.body, password: password.value, parts: picked.value } })
  busy.value = false
  if (!r) return
  useToast().good(all.value ? 'Backup put back.' : 'Put back what you chose.')
  source.value = null
  await useSettings().load()
  emit('restored')
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent v-if="source">
      <DialogHeader>
        <DialogTitle>Put back {{ source.title }}</DialogTitle>
        <DialogDescription v-if="look">Made {{ new Date(look.madeAt).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' }) }} by version {{ look.version }}. What you choose replaces what is there now; the rest stays as it is.</DialogDescription>
        <DialogDescription v-else>{{ locked ? 'This one is locked with a password.' : 'Looking what is in it…' }}</DialogDescription>
      </DialogHeader>
      <form v-if="!look && locked" class="space-y-3" @submit.prevent="see">
        <Field label="The password it was locked with"><Input v-model="password" type="password" autocomplete="off" /></Field>
        <p v-if="wrong" class="text-sm font-semibold text-destructive" role="alert">{{ wrong }}</p>
        <Button type="submit" class="rounded-xl" :disabled="busy || !password"><LoaderCircle v-if="busy" class="animate-spin" /><LockKeyhole v-else /> Open it</Button>
      </form>
      <p v-else-if="wrong" class="text-sm font-semibold text-destructive" role="alert">{{ wrong }}</p>
      <template v-else-if="look">
        <div class="space-y-1.5">
          <label v-for="p in look.parts" :key="p.key" class="flex items-start gap-3 rounded-xl bg-background/40 px-4 py-2.5">
            <input type="checkbox" class="mt-0.5 size-5 shrink-0 accent-primary" :checked="picked.includes(p.key)" @change="toggle(p.key, ($event.target as HTMLInputElement).checked)" />
            <span class="min-w-0 flex-1"><span class="block text-sm font-bold">{{ aboutPart(p.key).label }}</span><span v-if="aboutPart(p.key).about" class="block text-xs text-muted-foreground">{{ aboutPart(p.key).about }}</span></span>
            <span v-if="!['settings', 'rest'].includes(p.key)" class="text-sm text-muted-foreground tabular-nums">{{ p.count || 'none' }}</span>
          </label>
        </div>
        <button type="button" class="self-start text-sm font-semibold text-primary" @click="picked = all ? [] : look.parts.map((p) => p.key)">{{ all ? 'Choose none' : 'Choose everything' }}</button>
        <DialogFooter class="gap-2">
          <Button variant="ghost" @click="source = null">Cancel</Button>
          <Button variant="destructive" :disabled="busy || !picked.length" @click="restore"><LoaderCircle v-if="busy" class="animate-spin" /><Upload v-else /> {{ all ? 'Put everything back' : `Put back ${picked.length} part${picked.length === 1 ? '' : 's'}` }}</Button>
        </DialogFooter>
      </template>
      <LoaderCircle v-else class="mx-auto my-6 size-6 animate-spin text-primary" />
    </DialogContent>
  </Dialog>
</template>
