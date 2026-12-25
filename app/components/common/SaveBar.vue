<script setup lang="ts">
import { LoaderCircle, Save, Undo2 } from '@lucide/vue'

/**
 * Unsaved changes, the same on every page: a small bar that floats up from the bottom wherever you
 * are on the page, with Save and Undo. Ctrl S (⌘S) saves too. Leaving, or picking another robot,
 * with changes unsaved asks first, so an evening of tuning is never lost to a stray click.
 */
const props = defineProps<{
  changed: unknown
  /** Saves; anything falsy coming back means it did not work (the page already said why). */
  save: () => unknown
  /** Puts the page back to what is saved. Leave out and there is no Undo button. */
  undo?: () => void
  /** What is unsaved, when "changes" is too vague: "3 commands". */
  what?: string
}>()
const dirty = computed(() => Boolean(props.changed))
const saving = ref(false)
async function run(): Promise<boolean> {
  if (saving.value) return false
  saving.value = true
  let ok = false
  try {
    ok = (await props.save()) !== false
  } finally {
    saving.value = false
  }
  return ok
}

function onKey(e: KeyboardEvent) {
  if ((e.key === 's' || e.key === 'S') && (e.metaKey || e.ctrlKey)) {
    e.preventDefault()
    if (dirty.value) run()
  }
}
function onUnload(e: BeforeUnloadEvent) {
  if (dirty.value) e.preventDefault()
}
onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('beforeunload', onUnload)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('beforeunload', onUnload)
})

// Going to another page with changes unsaved: ask once, then do what was chosen.
const asking = ref(false)
let answer: ((go: boolean) => void) | undefined
async function askFirst(): Promise<boolean> {
  if (!dirty.value) return true
  asking.value = true
  const go = await new Promise<boolean>((resolve) => (answer = resolve))
  asking.value = false
  return go
}
onBeforeRouteLeave(askFirst)
// Picking another robot swaps the page too.
useLeaveGuard(askFirst)
async function saveAndGo() {
  const ok = await run()
  // Give the page a beat to see its own save, so it no longer counts as changed.
  await nextTick()
  answer?.(ok && !dirty.value ? true : ok)
}
watch(asking, (open) => !open && answer?.(false))
</script>

<template>
  <Transition name="savebar">
    <div v-if="dirty" class="print:hidden pointer-events-none fixed inset-x-0 bottom-[4.75rem] z-40 flex justify-center px-4 pb-[env(safe-area-inset-bottom)] lg:bottom-6 lg:pl-64" role="region" aria-label="Unsaved changes">
      <div class="pointer-events-auto flex items-center gap-2 rounded-2xl border border-primary/40 bg-popover py-2 pr-2 pl-4 shadow-2xl shadow-black/30">
        <span class="size-2 shrink-0 animate-pulse rounded-full bg-primary" />
        <span class="mr-1 text-sm font-semibold">{{ what ? `Unsaved: ${what}` : 'Unsaved changes' }}</span>
        <Button v-if="undo" variant="ghost" size="sm" :disabled="saving" @click="undo"><Undo2 /> Undo</Button>
        <Button size="sm" class="rounded-xl" :disabled="saving" @click="run"><LoaderCircle v-if="saving" class="animate-spin" /><Save v-else /> Save</Button>
      </div>
    </div>
  </Transition>
  <Dialog v-model:open="asking">
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Save your changes first?</DialogTitle>
        <DialogDescription>You changed something on this page and haven't saved it yet.</DialogDescription>
      </DialogHeader>
      <DialogFooter class="gap-2">
        <Button variant="ghost" @click="answer?.(false)">Stay here</Button>
        <Button variant="outline" @click="answer?.(true)">Leave without saving</Button>
        <Button :disabled="saving" @click="saveAndGo"><LoaderCircle v-if="saving" class="animate-spin" /><Save v-else /> Save and go</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style scoped>
.savebar-enter-active,
.savebar-leave-active {
  transition: all 0.25s ease;
}
.savebar-enter-from,
.savebar-leave-to {
  opacity: 0;
  transform: translateY(16px);
}
</style>
