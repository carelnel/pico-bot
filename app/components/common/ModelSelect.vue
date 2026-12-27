<script setup lang="ts">
import type { ModelList } from '~~/shared/models'

/** Every model the account (or your own AI server) has right now, asked from it. A name can still be typed. */
const props = defineProps<{ provider: 'anthropic' | 'openai' | 'local'; /** The address of your own AI. */ own?: string; /** Changes when a key was saved: ask again. */ keySaved?: boolean }>()
const model = defineModel<string>({ required: true })
const list = ref<ModelList | null>(null)
const typing = ref(false)
const busy = ref(false)
let asked = 0
async function load() {
  const me = ++asked
  busy.value = true
  const r = await $fetch<ModelList>('/api/ai/models', { query: { provider: props.provider, ...(props.own ? { own: props.own } : {}) } }).catch(() => null)
  if (me !== asked) return
  busy.value = false
  list.value = r
}
let timer: ReturnType<typeof setTimeout> | undefined
watch(() => [props.provider, props.own, props.keySaved], () => {
  clearTimeout(timer)
  // An address being typed is left alone until it is whole.
  timer = setTimeout(load, 700)
})
onMounted(load)
onBeforeUnmount(() => clearTimeout(timer))
const known = computed(() => Boolean(list.value?.models.some((m) => m.id === model.value)))
</script>

<template>
  <div class="space-y-1.5">
    <Input v-if="typing || !list?.models.length" v-model="model" :placeholder="own ? 'The name of a model on it' : 'The name of a model'" aria-label="Model name" />
    <Select v-else v-model="model" aria-label="Model">
      <option v-if="!known" :value="model">{{ model || 'Pick a model' }}{{ model && list.live ? ' (not in the list)' : '' }}</option>
      <option v-for="m in list.models" :key="m.id" :value="m.id">{{ m.label }}</option>
    </Select>
    <p class="text-xs text-muted-foreground">
      <template v-if="busy && !list">Asking what it has…</template>
      <template v-else-if="list?.live">{{ own ? 'Everything that server has.' : `Every model your account can use here, straight from ${provider === 'openai' ? 'OpenAI' : 'Claude'}.` }}</template>
      <template v-else-if="list">{{ list.problem }}</template>
      <button v-if="list?.models.length" type="button" class="ml-1 font-semibold text-primary hover:underline" @click="typing = !typing">{{ typing ? 'Pick from the list' : 'Type a name' }}</button>
    </p>
  </div>
</template>
