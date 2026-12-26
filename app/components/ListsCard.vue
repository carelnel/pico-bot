<script setup lang="ts">
// The lists on the Today page: shopping, to-do, and any others with a name of your own.
import { Check, ListChecks, Pencil, Plus, ShoppingBasket, Trash2 } from '@lucide/vue'

const { today, refresh } = useToday()

const list = ref('shopping')
const names = computed(() => today.value?.listNames ?? [])
const shown = computed(() => names.value.find((l) => l.id === list.value) ?? names.value[0])
const items = computed(() => (shown.value && today.value?.lists[shown.value.id]) || [])
const title = (name: string) => (name === 'to-do' ? 'To do' : name.replace(/^./, (c) => c.toUpperCase()))
const waiting = (id: string) => (today.value?.lists[id] ?? []).filter((i) => !i.done).length
const example = computed(() => (shown.value?.id === 'shopping' ? 'Milk, eggs and bread' : shown.value?.id === 'todo' ? 'Renew the car licence' : 'Something for this list'))

const newItem = ref('')
async function addItem() {
  if (!newItem.value.trim() || !shown.value) return
  const r = await api(`/api/lists/${shown.value.id}`, { method: 'POST', body: { text: newItem.value } })
  if (r) newItem.value = ''
  refresh()
}
async function tick(id: number, done: boolean) {
  await api(`/api/lists/items/${id}`, { method: 'PATCH', body: { done } })
  refresh()
}
async function clearDone() {
  await api(`/api/lists/${shown.value!.id}?done=1`, { method: 'DELETE' })
  refresh()
}

// Making a list, or giving one another name.
const naming = ref<'new' | 'rename' | null>(null)
const name = ref('')
function startNaming(what: 'new' | 'rename') {
  naming.value = naming.value === what ? null : what
  name.value = what === 'rename' ? shown.value!.name : ''
}
async function saveName() {
  if (!name.value.trim()) return
  const r = naming.value === 'new'
    ? await api<{ id: string }>('/api/lists', { method: 'POST', body: { name: name.value } })
    : await api<{ id: string }>(`/api/lists/${shown.value!.id}`, { method: 'PATCH', body: { name: name.value } })
  if (!r) return
  naming.value = null
  await refresh()
  list.value = r.id
}
async function removeList() {
  const gone = shown.value!
  const count = items.value.length
  if (count && !(await confirmIt({ title: `Delete the ${gone.name} list?`, text: `${count === 1 ? 'The one thing' : `All ${count} things`} on it will go too.`, yes: 'Delete it', danger: true }))) return
  await api(`/api/lists/${gone.id}?list=1`, { method: 'DELETE' })
  list.value = 'shopping'
  refresh()
}
</script>

<template>
  <Card class="gap-4 px-6">
    <div class="flex items-center gap-3">
      <span class="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-primary/15 text-primary"><component :is="shown?.id === 'shopping' ? ShoppingBasket : ListChecks" class="size-5" /></span>
      <div class="min-w-0 flex-1">
        <h2 class="text-lg font-extrabold">Lists</h2>
        <p class="text-sm text-muted-foreground">“Add milk to the shopping list.” “Make a packing list.”</p>
      </div>
    </div>
    <div class="flex flex-wrap gap-2" role="group" aria-label="Which list">
      <Button v-for="l in names" :key="l.id" :variant="l.id === shown?.id ? 'default' : 'outline'" size="sm" class="max-w-full rounded-full" :aria-pressed="l.id === shown?.id" @click="list = l.id">
        <span class="truncate">{{ title(l.name) }}</span><span class="tabular-nums opacity-80">{{ waiting(l.id) }}</span>
      </Button>
      <Button variant="ghost" size="sm" class="rounded-full" :aria-expanded="naming === 'new'" @click="startNaming('new')"><Plus /> New list</Button>
    </div>
    <form v-if="naming" class="flex flex-wrap gap-2" @submit.prevent="saveName" @keydown.esc="naming = null">
      <Input v-model="name" maxlength="30" :placeholder="naming === 'new' ? 'Packing, gifts, the butcher…' : ''" :aria-label="naming === 'new' ? 'Name of the new list' : 'New name for this list'" class="min-w-40 flex-1" autofocus />
      <Button type="submit" :disabled="!name.trim()">{{ naming === 'new' ? 'Make it' : 'Rename' }}</Button>
      <Button type="button" variant="ghost" @click="naming = null">Cancel</Button>
    </form>
    <ul v-if="items.length" class="max-h-72 space-y-1.5 overflow-y-auto">
      <li v-for="i in items" :key="i.id" class="flex items-center gap-3 rounded-xl border bg-background/40 px-3 py-2">
        <button
          type="button"
          class="relative flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors after:absolute after:-inset-2.5"
          :class="i.done ? 'border-primary bg-primary text-primary-foreground' : 'border-input hover:border-primary'"
          role="checkbox"
          :aria-checked="i.done"
          :aria-label="i.text"
          @click="tick(i.id, !i.done)"
        >
          <Check v-if="i.done" class="size-3.5" />
        </button>
        <span class="min-w-0 flex-1 truncate text-sm font-medium" :class="i.done && 'text-muted-foreground line-through'">{{ i.text }}</span>
      </li>
    </ul>
    <p v-else class="rounded-xl border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">This list is empty.</p>
    <form class="flex gap-2" @submit.prevent="addItem">
      <Input v-model="newItem" :placeholder="example" aria-label="New list item" class="flex-1" />
      <Button type="submit" variant="outline" :disabled="!newItem.trim()"><Plus /> Add</Button>
    </form>
    <div v-if="items.some((i) => i.done) || shown?.own" class="-mt-1 flex flex-wrap gap-1">
      <Button v-if="items.some((i) => i.done)" variant="ghost" size="sm" @click="clearDone">Clear ticked</Button>
      <template v-if="shown?.own">
        <Button variant="ghost" size="sm" :aria-expanded="naming === 'rename'" @click="startNaming('rename')"><Pencil /> Rename</Button>
        <Button variant="ghost" size="sm" @click="removeList"><Trash2 /> Delete list</Button>
      </template>
    </div>
  </Card>
</template>
