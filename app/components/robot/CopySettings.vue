<script setup lang="ts">
import { Copy, LoaderCircle } from '@lucide/vue'
import type { NavItem } from '~/lib/nav'

/** "Copy to another robot", on every page with a robot's settings: what the page sets, for the robots ticked here. */
const props = defineProps<{ page: NavItem }>()
const { robots, robot, name } = useCurrentRobot()
const { load } = useSettings()
const others = computed(() => (robots.value ?? []).filter((r) => r.id !== robot.value?.id))
const open = ref(false)
const to = ref<string[]>([])
const busy = ref(false)
async function start() {
  // What is still unsaved would not go along: it asks about that first.
  if (!(await mayLeave())) return
  to.value = others.value.length === 1 ? [others.value[0]!.id] : []
  open.value = true
}
const toggle = (id: string) => (to.value = to.value.includes(id) ? to.value.filter((x) => x !== id) : [...to.value, id])
async function copy() {
  if (!robot.value) return
  busy.value = true
  const ok = await api(`/api/robots/${robot.value.id}/copy-settings`, { method: 'POST', body: { to: to.value, ...props.page.copies } })
  busy.value = false
  if (!ok) return
  await load()
  open.value = false
  useToast().good(`${props.page.label} copied to ${others.value.filter((r) => to.value.includes(r.id)).map((r) => r.name).join(' and ')}.`)
}
</script>

<template>
  <template v-if="robot && others.length">
    <Button variant="ghost" size="sm" class="rounded-full text-muted-foreground" @click="start"><Copy /> {{ others.length === 1 ? `Copy to ${others[0]!.name}` : 'Copy to…' }}</Button>
    <Dialog v-model:open="open">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Copy {{ page.label }} from {{ name }}</DialogTitle>
          <DialogDescription>What is set on this page for {{ name }} replaces what the other robot has. After that each one goes its own way again.</DialogDescription>
        </DialogHeader>
        <div class="space-y-1.5">
          <label v-for="r in others" :key="r.id" class="flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2" :class="to.includes(r.id) ? 'border-primary bg-primary/10' : 'hover:border-primary/50'">
            <input type="checkbox" class="size-4 accent-[var(--primary)]" :checked="to.includes(r.id)" @change="toggle(r.id)" />
            <RobotAvatar :robot="r" :size="32" />
            <span class="text-sm font-bold">{{ r.name }}</span>
          </label>
        </div>
        <DialogFooter class="gap-2">
          <Button variant="ghost" @click="open = false">Cancel</Button>
          <Button :disabled="busy || !to.length" @click="copy"><LoaderCircle v-if="busy" class="animate-spin" /><Copy v-else /> Copy</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </template>
</template>
