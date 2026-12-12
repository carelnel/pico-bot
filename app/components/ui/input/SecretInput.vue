<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { ref } from 'vue'
import { Eye, EyeOff } from '@lucide/vue'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ class?: HTMLAttributes['class'] }>()
const model = defineModel<string>()
const shown = ref(false)
</script>

<!--
  An API key or service password that Nexus stores for itself, not a login to this site. Password managers offer to save
  anything typed into an <input type="password">, so this is a text input whose characters are drawn as dots instead.
  With no password field on the page they have nothing to save, and the data-*ignore attributes tell Bitwarden,
  1Password and LastPass not to fill or watch the field either.
-->
<template>
  <div :class="cn('relative', props.class)">
    <input
      v-bind="$attrs"
      v-model="model"
      type="text"
      data-slot="input"
      autocomplete="off"
      autocapitalize="off"
      autocorrect="off"
      spellcheck="false"
      data-bwignore="true"
      data-1p-ignore="true"
      data-lpignore="true"
      data-form-type="other"
      :class="
        cn(
          'flex h-9 w-full min-w-0 rounded-md border border-input bg-transparent py-1 pr-9 pl-3 text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-input/30',
          'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive',
          !shown && 'secret-masked',
        )
      "
    />
    <button
      type="button"
      class="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
      :aria-label="shown ? 'Hide' : 'Show'"
      :aria-pressed="shown"
      tabindex="-1"
      @click="shown = !shown"
    >
      <EyeOff v-if="shown" class="size-4" />
      <Eye v-else class="size-4" />
    </button>
  </div>
</template>

<style scoped>
/* Dots without type="password". Only applied when there is text, so the placeholder stays readable. */
.secret-masked:not(:placeholder-shown) {
  -webkit-text-security: disc;
}
</style>
