<script setup lang="ts">
/**
 * A setting: its name, a line on what it does, and the control. The name is tied to the control
 * inside (the first input, select, switch or slider), so a click on the name reaches the control
 * and a screen reader reads the name and the hint with it.
 */
const props = defineProps<{ label: string; hint?: string; inline?: boolean; for?: string; /** On a robot's page: the same for every robot. */ shared?: boolean }>()
const uid = useId()
const root = ref<HTMLElement>()
const target = ref(props.for)
function tie() {
  const control = root.value?.querySelector<HTMLElement>('[data-field-control] :is(input:not([type="hidden"]), select, textarea, button[role="switch"], [role="radiogroup"], [role="slider"])')
  if (!control) return
  if (control.getAttribute('role') === 'radiogroup') {
    if (!control.hasAttribute('aria-label') && !control.hasAttribute('aria-labelledby')) control.setAttribute('aria-labelledby', `${uid}-label`)
    return
  }
  if (!control.id) control.id = props.for ?? `${uid}-control`
  target.value = control.id
  if (props.hint && !control.hasAttribute('aria-describedby')) control.setAttribute('aria-describedby', `${uid}-hint`)
}
onMounted(tie)
onUpdated(tie)
</script>

<template>
  <div ref="root" :class="inline ? 'flex items-center justify-between gap-6' : 'space-y-2'">
    <div :class="inline && 'min-w-0'">
      <label :id="`${uid}-label`" :for="target" class="text-sm font-semibold">{{ label }}</label>
      <SharedMark v-if="shared" class="ml-2 align-middle" />
      <p v-if="hint" :id="`${uid}-hint`" class="mt-0.5 text-xs text-pretty text-muted-foreground">{{ hint }}</p>
    </div>
    <div data-field-control :class="inline && 'shrink-0'"><slot /></div>
  </div>
</template>
