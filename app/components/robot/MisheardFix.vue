<script setup lang="ts">
import { Check, LoaderCircle } from '@lucide/vue'
import { mishearing } from '~~/shared/hearing'

/** "That's not what I said": put the sentence right, and the words that were wrong join the list on the Brain page. */
const props = defineProps<{ heard: string }>()
const emit = defineEmits<{ done: [] }>()
const { settings, save } = useSettings()
const said = ref(props.heard)
const fix = computed(() => mishearing(props.heard, said.value))
const list = computed(() => settings.value?.chat.corrections ?? [])
const full = computed(() => list.value.length >= 80 && !list.value.some((c) => c.heard.toLowerCase() === fix.value?.heard.toLowerCase()))
const saving = ref(false)
async function keep() {
  const f = fix.value
  if (!f || full.value) return
  saving.value = true
  const rest = list.value.filter((c) => c.heard.trim().toLowerCase() !== f.heard.toLowerCase())
  const ok = await save('chat', { corrections: [...rest, f] }, true)
  saving.value = false
  if (!ok) return
  useToast().good(`Got it. “${f.heard}” now means “${f.meant}”. The list is on the Brain (AI) page.`)
  emit('done')
}
</script>

<template>
  <form class="ml-auto w-full max-w-[80%] space-y-2 rounded-2xl border px-4 py-3 text-sm" @submit.prevent="keep">
    <label class="block space-y-1.5"><span class="font-bold">What did you say?</span><Input v-model="said" maxlength="400" autofocus /></label>
    <p class="text-xs text-pretty text-muted-foreground" aria-live="polite">
      <template v-if="full">The list of misheard words is full. Remove one on the Brain (AI) page first.</template>
      <template v-else-if="fix">From now on every robot takes “{{ fix.heard }}” as “{{ fix.meant }}”, in any sentence.</template>
      <template v-else-if="said.trim() === heard.trim()">Change the words it got wrong.</template>
      <template v-else>That is too different to learn from. Change only the words it got wrong.</template>
    </p>
    <div class="flex justify-end gap-2">
      <Button type="button" size="sm" variant="ghost" @click="emit('done')">Cancel</Button>
      <Button type="submit" size="sm" :disabled="!fix || full || saving"><LoaderCircle v-if="saving" class="animate-spin" /><Check v-else /> Remember this</Button>
    </div>
  </form>
</template>
